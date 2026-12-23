"""Run against the local backend with a configured Gemini key (uses real inference)."""
import asyncio
import json
import sys
from uuid import UUID, uuid4

import httpx2
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from sqlalchemy import delete, select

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
                for dish_id, code in (("D2659", "DIET_VIOLATION"), ("D2669", "ALLERGEN_VIOLATION")):
                    denied = await session.call_tool("add_to_cart", {"dish_id": dish_id, "expected_version": 0})
                    assert denied.is_error and denied.structured_content["code"] == code
    assert (await cart(client, restricted))["version"] == 0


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


async def run():
    failures = []
    async with httpx2.AsyncClient(base_url=BASE, timeout=80, trust_env=False) as client:
        if "--plural-only" in sys.argv:
            await plural_add(client)
            return
        if "--approval-only" in sys.argv:
            await approval_safety(client)
            return
        if "--quantity-only" in sys.argv:
            await quantity_semantics(client)
            return
        headers = await account(client, 1000)
        try:
            first = await chat(client, headers, "Recommend dinner options in my city under ₹400", streaming=True)
            assert_cart_only(first)
            second = await chat(client, headers, "Add veg hakka noodles and kung pao chickern", first["conversation_id"])
            assert_cart_only(second)
            state = await cart(client, headers)
            assert state["constraints"]["diet"] == "nonveg" and state["active_constraints"]["diet"] is None
            assert state["total_paise"] <= 40000
            assert not any(call.get("code") == "DIET_VIOLATION" for call in second["tool_calls"])
        except (AssertionError, httpx2.HTTPError) as exc:
            failures.append(f"mixed diet/budget: {type(exc).__name__}: {exc}")

        headers = await account(client, 1000)
        try:
            first = await chat(client, headers, "Recommend Veg Hakka Noodles (Special) from Masala Express 107. Don't add it yet; ask whether I want to add it to my cart.")
            assert_cart_only(first)
            assert "286" in first["message"] and "Special" in first["message"]
            assert not (await cart(client, headers))["items"]
            second = await chat(client, headers, "yes", first["conversation_id"], streaming=True)
            assert_cart_only(second)
            state = await cart(client, headers)
            assert [(item["dish_id"], item["unit_price_paise"], item["quantity"]) for item in state["items"]] == [("D2669", 28600, 1)]
            third = await chat(client, headers, "Add Kung Pao Chicken (Regular) from the same restaurant", first["conversation_id"])
            assert_cart_only(third)
            state = await cart(client, headers)
            assert {item["dish_id"] for item in state["items"]} == {"D2669", "D2659"}
            assert state["total_paise"] == 57200 and state["constraints"]["diet"] == "nonveg"
            # Direct authenticated MCP still rejects the genuinely stale version.
            async with httpx2.AsyncClient(headers=headers, timeout=10, trust_env=False) as http:
                async with streamable_http_client(BASE + "/mcp", http_client=http, terminate_on_close=False) as streams:
                    async with ClientSession(streams[0], streams[1]) as session:
                        await session.initialize()
                        assert len((await session.list_tools()).tools) == 16
                        stale = await session.call_tool("add_to_cart", {"dish_id": "D2669", "expected_version": state["version"] - 1})
                        assert stale.is_error and stale.structured_content["code"] == "CART_VERSION_CONFLICT"
            assert (await cart(client, headers))["version"] == state["version"]
            preview = await chat(client, headers, "checkout", first["conversation_id"])
            assert preview["preview"]["summary"]["total_paise"] == 57200 and not preview["order"]
            declined = await chat(client, headers, "no", first["conversation_id"])
            assert not declined["order"] and not declined["preview"]
        except (AssertionError, httpx2.HTTPError) as exc:
            failures.append(f"offer/identity/version/checkout: {type(exc).__name__}: {exc}")

        try:
            await plural_add(client)
        except (AssertionError, httpx2.HTTPError) as exc:
            failures.append(f"plural add: {type(exc).__name__}: {exc}")
        await approval_safety(client)
        await quantity_semantics(client)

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
