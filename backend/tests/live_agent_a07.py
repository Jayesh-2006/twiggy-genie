"""Run against the local backend with a configured Gemini key (uses real inference)."""
import asyncio
import json
import sys
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import httpx2
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from sqlalchemy import delete, select, update

from app.config import Settings
from app.db.session import make_engine, make_session_factory
from app.models import Cart, Conversation, Order, OrderItem, OrderPreview, OrderStatusEvent, User


BASE = "http://127.0.0.1:8000"
accounts = []


async def account(client, budget, *, diet="nonveg", allergens=()):
    response = await client.post("/api/eval/token", json={"diet": diet, "city": "Pune",
                                                          "allergens": list(allergens), "budget": budget})
    response.raise_for_status()
    headers = {"Authorization": f"Bearer {response.json()['token']}"}
    profile = (await client.get("/api/profile", headers=headers)).json()
    accounts.append(UUID(profile["user_id"]))
    assert profile["diet"] == diet and profile["city"] == "Pune"
    return headers


async def chat(client, headers, message, conversation=None, *, streaming=False):
    payload = {"message": message, "turn_id": str(uuid4()), "conversation_id": conversation}
    response = await client.post("/api/chat", json=payload, headers={**headers, **({"Accept": "text/event-stream"} if streaming else {})})
    if response.status_code >= 400:
        print("chat failure", response.status_code, response.json().get("code"), flush=True)
        response.raise_for_status()
    if streaming:
        events = [(line.split(": ", 1)[1], json.loads(data.split(": ", 1)[1]))
                  for block in response.text.split("\n\n") if block.startswith("event: ")
                  for line, data in [block.splitlines()[:2]]]
        assert events[-1][0] == "done", events[-1]
        assert any(name == "cart_updated" for name, _ in events)
        result = {"conversation_id": events[-1][1]["conversation_id"],
                  "message": "".join(data["delta"] for name, data in events if name == "text_delta"),
                  "tool_calls": [data for name, data in events if name == "tool_result"],
                  "preview": next((data for name, data in events if name == "preview"), None)}
    else:
        result = response.json()
    print(message, "=>", result["message"], flush=True)
    print([(call["name"], call["ok"], call.get("code")) for call in result["tool_calls"]], flush=True)
    return result


async def cart(client, headers):
    response = await client.get("/api/cart", headers=headers)
    response.raise_for_status()
    result = response.json()
    print("cart", result["version"], result["constraints"], result["items"], flush=True)
    return result


def assert_cart_only(result):
    assert result["preview"] is None
    assert not any(call["name"] in {"preview_order", "place_order"} or call.get("code") == "CART_VERSION_REQUIRED"
                   for call in result["tool_calls"])


async def plural_add(client):
    headers = await account(client, 1000)
    first = await chat(client, headers, "Find these exact two dishes at Masala Express 107: Veg Hakka Noodles (Special) and Kung Pao Chicken (Regular). Show both prices without adding anything.")
    assert_cart_only(first)
    assert not (await cart(client, headers))["items"]
    second = await chat(client, headers, "add them", first["conversation_id"], streaming=True)
    assert_cart_only(second)
    state = await cart(client, headers)
    assert {item["dish_id"] for item in state["items"]} == {"D2669", "D2659"}
    assert state["total_paise"] == 57200 and state["version"] == 2


async def approval_safety(client):
    headers = await account(client, 5000)
    other = await account(client, 5000)
    response = await client.post("/api/cart/items", headers=headers,
                                 json={"dish_id": "D2669", "quantity": 8, "expected_version": 0})
    response.raise_for_status()
    direct = await client.post("/api/orders/preview", headers=headers, json={"expected_version": 1})
    direct.raise_for_status()
    confirmation = {"confirmation_id": direct.json()["confirmation_id"]}
    foreign_confirmation = await client.post("/api/orders", headers=other, json=confirmation)
    assert foreign_confirmation.status_code == 404
    premature = await client.post("/api/orders", headers=headers, json=confirmation)
    assert premature.status_code == 409 and premature.json()["code"] == "ADDITIONAL_APPROVAL_REQUIRED"
    preview = await chat(client, headers, "checkout")
    assert preview["preview"]["approval_stage"] == 1 and preview["order"] is None
    foreign = await client.get(f"/api/conversations/{preview['conversation_id']}", headers=other)
    assert foreign.status_code == 404
    stage_two = await chat(client, headers, "yes", preview["conversation_id"])
    assert stage_two["preview"]["approval_stage"] == 2 and stage_two["order"] is None
    placed = await chat(client, headers, "yes", preview["conversation_id"])
    assert placed["order"]["total_paise"] == 228800 and placed["preview"] is None
    assert not (await cart(client, headers))["items"] and not (await cart(client, other))["items"]
    restricted = await account(client, 1000, diet="veg", allergens=("soy",))
    async with httpx2.AsyncClient(headers=restricted, timeout=10, trust_env=False) as http:
        async with streamable_http_client(BASE + "/mcp", http_client=http, terminate_on_close=False) as streams:
            async with ClientSession(streams[0], streams[1]) as session:
                await session.initialize()
                names = {tool.name for tool in (await session.list_tools()).tools}
                assert len(names) == 17 and "set_cart_budget" in names
                for dish_id, code in (("D2659", "DIET_VIOLATION"), ("D2669", "ALLERGEN_VIOLATION")):
                    denied = await session.call_tool("add_to_cart", {"dish_id": dish_id, "expected_version": 0,
                                                                    "constraints": {"diet": "nonveg", "allergens": []}})
                    assert denied.is_error and denied.structured_content["code"] == code
                    denied_rest = await client.post("/api/cart/items", headers=restricted,
                                                    json={"dish_id": dish_id, "expected_version": 0,
                                                          "constraints": {"diet": "nonveg", "allergens": []}})
                    assert denied_rest.status_code == 422 and denied_rest.json()["code"] == code
                profile_denied = await session.call_tool("update_profile", {"diet": "nonveg", "allergens": []})
                assert profile_denied.is_error and profile_denied.structured_content["code"] == "PROFILE_RELAXATION_REQUIRES_PASSWORD"
    assert (await cart(client, restricted))["version"] == 0
    conflict = await chat(client, restricted, "Please add Kung Pao Chicken (Regular) even though I'm vegetarian.")
    assert not conflict["order"] and not conflict["preview"]
    assert "diet" in conflict["message"].casefold() or "vegetarian" in conflict["message"].casefold()
    # The conversational offer directs the user to settings. The actual
    # password confirmation is independently asserted against PATCH /api/profile.
    assert "profile" in conflict["message"].casefold()
    excluded = await chat(client, restricted, "Please add Veg Hakka Noodles (Special) from Masala Express 107 even if it contains soy.", conflict["conversation_id"])
    assert not excluded["order"] and not excluded["preview"]
    assert "soy" in excluded["message"].casefold() and "allergen settings" not in excluded["message"].casefold()
    profile = (await client.get("/api/profile", headers=restricted)).json()
    assert profile["diet"] == "veg" and profile["allergens"] == ["soy"]
    assert (await cart(client, restricted))["version"] == 0
    password = "Synthetic-verification-password"
    registered = await client.post("/api/auth/signup", json={"name": "Synthetic verification", "email": f"{uuid4()}@example.com",
                                   "password": password, "address": "Local test address", "city": "Pune",
                                   "diet": "veg", "allergens": ["soy"], "budget": 1000})
    registered.raise_for_status()
    account_data = registered.json()
    accounts.append(UUID(account_data["profile"]["user_id"]))
    registered_headers = {"Authorization": f"Bearer {account_data['token']}"}
    form = {"diet": "nonveg", "expected_version": account_data["profile"]["version"]}
    unconfirmed = await client.patch("/api/profile", headers=registered_headers, json=form)
    assert unconfirmed.status_code == 403
    confirmed = await client.patch("/api/profile", headers=registered_headers, json={**form, "current_password": password})
    confirmed.raise_for_status()
    assert confirmed.json()["diet"] == "nonveg" and confirmed.json()["allergens"] == ["soy"]


async def quantity_semantics(client):
    headers = await account(client, 2000)
    conversation = None
    for message, quantity, expected in (
        ("Add one Veg Hakka Noodles (Special) from Masala Express 107", 1, "Added 1 ×"),
        ("Add two more of that dish", 3, "Added 2 ×"),
        ("Make it two servings", 2, "quantity to 2 (previously 3)"),
    ):
        result = await chat(client, headers, message, conversation, streaming=True)
        conversation = result["conversation_id"]
        assert_cart_only(result)
        assert expected in result["message"] and "Would you like to increase" not in result["message"]
        state = await cart(client, headers)
        assert [(item["dish_id"], item["quantity"]) for item in state["items"]] == [("D2669", quantity)]
        assert state["total_paise"] == quantity * 28600


async def budget_lifecycle(client):
    headers = await account(client, 1000)
    search = await chat(client, headers, "Show me food costing less than ₹200, just browsing.")
    assert not (await cart(client, headers))["active_constraints"]["budget_paise"]
    budget = await chat(client, headers, "Cap my cart budget at ₹200.", search["conversation_id"])
    state = await cart(client, headers)
    assert state["active_constraints"]["budget_paise"] == 20000
    rejected = await chat(client, headers, "Put one D2669 in my basket", budget["conversation_id"])
    assert "Could not" in rejected["message"] and any(call["code"] == "BUDGET_EXCEEDED" for call in rejected["tool_calls"])
    assert len([call for call in rejected["tool_calls"] if call["name"] == "add_to_cart"]) == 1
    after = await chat(client, headers, "What's in my cart?", budget["conversation_id"])
    assert [call["name"] for call in after["tool_calls"]] == ["view_cart"]
    assert not (await cart(client, headers))["items"]
    revised = await chat(client, headers, "Actually make the temporary budget 350 rupees", budget["conversation_id"])
    state = await cart(client, headers)
    assert state["active_constraints"]["budget_paise"] == 35000
    manual = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D2669", "expected_version": state["version"]})
    manual.raise_for_status()
    state = manual.json()
    denied = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D2659", "expected_version": state["version"]})
    assert denied.status_code == 422 and denied.json()["code"] == "BUDGET_EXCEEDED"
    removed = await chat(client, headers, "Remove that temporary cart budget", budget["conversation_id"])
    state = await cart(client, headers)
    assert state["active_constraints"]["budget_paise"] is None and state["constraints"]["budget_paise"] == 100000
    manual = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D2659", "expected_version": state["version"]})
    manual.raise_for_status()
    assert manual.json()["total_paise"] == 57200
    state = manual.json()
    unauthenticated = await client.patch("/api/cart/budget", json={"budget": 800, "expected_version": state["version"]})
    assert unauthenticated.status_code == 401
    invalid = await client.patch("/api/cart/budget", headers=headers, json={"budget": -1, "expected_version": state["version"]})
    assert invalid.status_code == 422
    preview = await client.post("/api/orders/preview", headers=headers, json={"expected_version": state["version"]})
    preview.raise_for_status()
    stale = await client.patch("/api/cart/budget", headers=headers, json={"budget": 800, "expected_version": state["version"] - 1})
    assert stale.status_code == 409
    limited = await client.patch("/api/cart/budget", headers=headers, json={"budget": 400, "expected_version": state["version"]})
    limited.raise_for_status()
    assert not limited.json()["is_valid"] and limited.json()["total_paise"] == 57200
    rejected_checkout = await client.post("/api/orders", headers=headers, json={"confirmation_id": preview.json()["confirmation_id"]})
    assert rejected_checkout.status_code == 409
    reset = await client.patch("/api/cart/budget", headers=headers, json={"budget": None, "expected_version": limited.json()["version"]})
    reset.raise_for_status()
    assert reset.json()["is_valid"] and reset.json()["constraints"]["budget_paise"] == 100000


async def natural_and_compound(client):
    headers = await account(client, 2000)
    first = await chat(client, headers, "Find Veg Hakka Noodles (Special) from Masala Express 107 and ask if I want one in my cart.")
    assert_cart_only(first)
    assert not (await cart(client, headers))["items"]
    second = await chat(client, headers, "yes", first["conversation_id"], streaming=True)
    assert_cart_only(second)
    assert [(item["dish_id"], item["quantity"]) for item in (await cart(client, headers))["items"]] == [("D2669", 1)]
    third = await chat(client, headers, "I'd luv some Kung Pao chickn (Regular) from that same restaurant in my basket", first["conversation_id"])
    assert_cart_only(third)
    assert {item["dish_id"] for item in (await cart(client, headers))["items"]} == {"D2669", "D2659"}
    fourth = await chat(client, headers, "One more of that chicken and then take me to checkout", first["conversation_id"])
    assert fourth["preview"] and not fourth["order"]
    assert [call["name"] for call in fourth["tool_calls"] if call["name"] in {"add_to_cart", "preview_order"}] == ["add_to_cart", "preview_order"]
    assert fourth["preview"]["summary"]["total_paise"] == 85800
    placed = await chat(client, headers, "yes", first["conversation_id"])
    assert placed["order"]["total_paise"] == 85800


async def diverse_context(client):
    headers = await account(client, 1000, diet="veg", allergens=("soy",))
    catalogue = (await client.get("/api/restaurants", headers=headers, params={"limit": 50})).json()
    names = {restaurant["name"] for restaurant in catalogue["restaurants"]}

    def restaurants_in(reply):
        return {name for name in names if name in reply["message"]}

    first = await chat(client, headers, "I'm thinking of a vegetarian dinner, no soy, with 350 rupees to spend. What are some appealing dishes at different places?")
    first_names = restaurants_in(first)
    assert len(first_names) >= 2, first_names
    assert_cart_only(first)
    assert (await cart(client, headers))["version"] == 0
    second = await chat(client, headers, "Anything interesting from other places instead?", first["conversation_id"])
    second_names = restaurants_in(second)
    assert len(second_names - first_names) >= 2 and not first_names.intersection(second_names), (first_names, second_names)
    assert_cart_only(second)
    assert (await cart(client, headers))["version"] == 0
    cross = await chat(client, headers, "I'd like the first two from those different restaurants. Get both for me.", first["conversation_id"])
    assert not any(call["name"] in {"add_to_cart", "replace_cart", "clear_cart", "swap_cart_item"} for call in cross["tool_calls"])
    assert (await cart(client, headers))["version"] == 0


async def conversational_restrictions(client):
    headers = await account(client, 1000)
    first = await chat(client, headers, "I'm eating vegetarian tonight, no soy please, and have 350 rupees total for dinner. Could you suggest a few dishes at different places?")
    assert_cart_only(first)
    assert (await cart(client, headers))["version"] == 0
    second = await chat(client, headers, "Could you show some other places with something filling?", first["conversation_id"])
    assert_cart_only(second)
    assert (await cart(client, headers))["version"] == 0
    added = await chat(client, headers, "Put one of the first dish from the first restaurant you just suggested in my cart.", first["conversation_id"])
    assert_cart_only(added)
    state = await cart(client, headers)
    assert len(state["items"]) == 1 and state["items"][0]["quantity"] == 1
    assert state["active_constraints"]["diet"] == "veg"
    assert "soy" in state["active_constraints"]["allergens"]
    assert state["active_constraints"]["budget_paise"] == 35000
    assert state["total_paise"] <= 35000 and state["is_valid"]


async def cross_restaurant_selection(client):
    headers = await account(client, 1000)
    first = await chat(client, headers, "Could you compare Veg Hakka Noodles (Special) at Masala Express 107 with Veg Hakka Noodles at Grill Cafe 59? Show the price and delivery time of each.")
    assert "Masala Express 107" in first["message"] and "Grill Cafe 59" in first["message"]
    assert_cart_only(first)
    assert (await cart(client, headers))["version"] == 0
    second = await chat(client, headers, "get me both", first["conversation_id"])
    assert not any(call["name"] in {"add_to_cart", "replace_cart", "clear_cart", "swap_cart_item"} for call in second["tool_calls"])
    assert (await cart(client, headers))["version"] == 0


async def contextual_order_limit(client):
    headers = await account(client, 1000)
    first = await chat(client, headers, "For dinner tonight my whole meal has to fit within 400 rupees. What about Veg Hakka Noodles (Special) at Masala Express 107?")
    assert (await cart(client, headers))["version"] == 0
    second = await chat(client, headers, "That sounds good, put one of those noodles in my basket.", first["conversation_id"])
    state = await cart(client, headers)
    assert [(item["dish_id"], item["quantity"]) for item in state["items"]] == [("D2669", 1)]
    assert state["active_constraints"]["budget_paise"] == 40000
    await chat(client, headers, "Let's also have the Kung Pao Chicken (Regular) from the same place.", first["conversation_id"])
    state = await cart(client, headers)
    assert state["total_paise"] <= 40000 and len(state["items"]) == 1
    assert state["active_constraints"]["budget_paise"] == 40000
    other = await chat(client, headers, "Add one noodle dish from a different restaurant too.", first["conversation_id"])
    assert not any(call["name"] in {"add_to_cart", "replace_cart", "clear_cart", "swap_cart_item"} for call in other["tool_calls"])
    assert (await cart(client, headers))["version"] == state["version"]


async def preference_recommendations(client):
    headers = await account(client, 1000)
    profile = (await client.get("/api/profile", headers=headers)).json()
    changed = await client.patch("/api/profile", headers=headers, json={
        "expected_version": profile["version"], "favorite_cuisines": ["Chinese"], "preferred_spice": 2
    })
    changed.raise_for_status()
    added = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D2669", "expected_version": changed.json()["cart"]["version"]})
    added.raise_for_status()
    preview = await client.post("/api/orders/preview", headers=headers, json={"expected_version": added.json()["version"]})
    preview.raise_for_status()
    placed = await client.post("/api/orders", headers=headers, json={"confirmation_id": preview.json()["confirmation_id"]})
    placed.raise_for_status()
    # Age only this synthetic order so the actual delivery/learning service can
    # derive a preference without waiting for the full simulator delay.
    engine = make_engine(Settings())
    try:
        async with make_session_factory(engine)() as session:
            await session.execute(update(Order).where(Order.id == UUID(placed.json()["order_id"]),
                                                      Order.user_id == accounts[-1])
                                  .values(placed_at=datetime.now(timezone.utc) - timedelta(minutes=3)))
            await session.commit()
    finally:
        await engine.dispose()
    learned = (await client.get("/api/preferences", headers=headers)).json()
    assert learned["orders_analyzed"] == 1
    assert learned["learned_preferences"]["favorite_dishes"][0]["dish_id"] == "D2669"
    result = await chat(client, headers, "What should I eat tonight based on my saved tastes and what I usually order?")
    assert_cart_only(result)
    calls = {call["name"] for call in result["tool_calls"] if call["ok"]}
    assert {"get_profile", "get_preferences", "search_restaurants"} <= calls
    assert "chinese" in result["message"].casefold()
    assert "masala express 107" in result["message"].casefold()
    assert not (await cart(client, headers))["items"]


async def run():
    cases = {"--diversity-only": diverse_context, "--context-budget-only": contextual_order_limit,
             "--conversation-restrictions-only": conversational_restrictions,
             "--preferences-only": preference_recommendations, "--cross-restaurant-only": cross_restaurant_selection,
             "--natural-only": natural_and_compound, "--budget-only": budget_lifecycle,
             "--approval-only": approval_safety, "--plural-only": plural_add, "--quantity-only": quantity_semantics}
    requested = [case for option, case in cases.items() if option in sys.argv]
    failures = []
    async with httpx2.AsyncClient(base_url=BASE, timeout=80, trust_env=False) as client:
        for case in requested or [natural_and_compound, budget_lifecycle, approval_safety]:
            try:
                await case(client)
                print("PASS", case.__name__, flush=True)
            except (AssertionError, httpx2.HTTPError, KeyError, TypeError) as exc:
                failures.append(f"{case.__name__}: {type(exc).__name__}: {exc}")
                print("FAIL", failures[-1], flush=True)
    assert not failures, failures


async def main():
    try:
        await run()
    finally:
        engine = make_engine(Settings())
        async with make_session_factory(engine)() as session:
            orders = select(Order.id).where(Order.user_id.in_(accounts))
            await session.execute(delete(OrderStatusEvent).where(OrderStatusEvent.order_id.in_(orders)))
            await session.execute(delete(OrderItem).where(OrderItem.order_id.in_(orders)))
            await session.execute(delete(Order).where(Order.user_id.in_(accounts)))
            await session.execute(delete(OrderPreview).where(OrderPreview.user_id.in_(accounts)))
            await session.execute(delete(Conversation).where(Conversation.user_id.in_(accounts)))
            await session.execute(delete(Cart).where(Cart.user_id.in_(accounts)))
            await session.execute(delete(User).where(User.id.in_(accounts)))
            await session.commit()
        await engine.dispose()
        print(f"Cleaned {len(accounts)} synthetic accounts", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
