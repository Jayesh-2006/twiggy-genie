"""Focused regressions for the simplified Genie turn executor."""
import unittest
from uuid import uuid4
from datetime import datetime, timezone, timedelta

from langchain_core.messages import AIMessage, HumanMessage
from mcp import types

from app.agent.context import TurnContext
from app.agent.executor import TurnTrace, prepare_tool, run_graph, time_context, fingerprint, refine_catalogue_args
from app.schemas.cart import CartResponse, CartItemResponse, AddCartItem


def snapshot(quantity=0, version=0):
    items = [CartItemResponse(dish_id="D2669", name="Veg Hakka Noodles (Special)", quantity=quantity,
                              unit_price_paise=28600, line_total_paise=28600 * quantity)] if quantity else []
    return CartResponse(id=uuid4(), version=version, profile_version=0, restaurant_id=None,
                        restaurant=None, items=items, total_paise=28600 * quantity, total=286 * quantity,
                        eta_minutes=None, eta_basis=None, distance_km=None, constraints={"diet": "nonveg"},
                        active_constraints={}, is_valid=True, violations=[]).model_dump(mode="json")


def tool_call(name, args, call_id):
    return AIMessage(content="", tool_calls=[{"name": name, "args": args, "id": call_id}])


class Model:
    def __init__(self, *responses):
        self.responses = iter(responses)
        self.prompts = []

    def bind_tools(self, schemas):
        return self

    async def ainvoke(self, messages):
        self.prompts.append(messages[0].content)
        return next(self.responses)


class Session:
    def __init__(self, *results):
        self.results = iter(results)
        self.calls = []

    async def call_tool(self, name, args, **kwargs):
        self.calls.append((name, dict(args)))
        data = next(self.results)
        return types.CallToolResult(content=[], structuredContent=data, isError="code" in data)


class AgentTests(unittest.IsolatedAsyncioTestCase):
    async def run_example(self, model, session, context, names):
        schemas = {name: types.Tool(name=name, inputSchema=AddCartItem.model_json_schema() if name == "add_to_cart" else {"type": "object", "properties": {}}) for name in names}
        return await run_graph(model, session, schemas, [HumanMessage(content=context.message)], TurnTrace(), context)

    async def test_typo_and_contextual_acceptance_use_model_selection(self):
        for text in ("put nooodels in my basket", "yes"):
            with self.subTest(text=text):
                context = TurnContext(text, {"dish_details": {"D2669": {"name": "Veg Hakka Noodles (Special)"}}},
                                      "Would you like me to add one Veg Hakka Noodles (Special)?")
                model = Model(tool_call("add_to_cart", {"dish_id": "D2669"}, "a"), AIMessage(content="Done"))
                session = Session(snapshot(), snapshot(1, 1))
                reply = await self.run_example(model, session, context, {"add_to_cart"})
                self.assertIn("Added 1 × Veg Hakka Noodles (Special)", reply)
                self.assertNotIn("D2669", reply)
                self.assertEqual(session.calls, [("view_cart", {}), ("add_to_cart", {"dish_id": "D2669", "expected_version": 0})])

    async def test_repeat_blocked_and_no_false_success(self):
        denial = {"code": "BUDGET_EXCEEDED", "message": "Cart total exceeds the allowed budget"}
        for final in (tool_call("add_to_cart", {"dish_id": "D2669", "quantity": 1}, "b"), AIMessage(content="Added successfully!")):
            context = TurnContext("Add D2669", {})
            model = Model(tool_call("add_to_cart", {"dish_id": "D2669"}, "a"), final)
            session = Session(snapshot(), denial)
            reply = await self.run_example(model, session, context, {"add_to_cart"})
            self.assertIn("Cart total exceeds", reply)
            self.assertNotIn("successfully", reply)
            self.assertEqual(sum(name == "add_to_cart" for name, args in session.calls), 1)

    async def test_corrected_arguments_use_current_version(self):
        context = TurnContext("Add D2669", {})
        model = Model(tool_call("add_to_cart", {"dish_id": "D2669", "quantity": 0}, "a"),
                      tool_call("add_to_cart", {"dish_id": "D2669", "quantity": 1}, "b"), AIMessage(content="Done"))
        session = Session(snapshot(version=7), {"code": "VALIDATION_ERROR", "message": "Invalid quantity"}, snapshot(1, 8))
        reply = await self.run_example(model, session, context, {"add_to_cart"})
        self.assertIn("Added 1", reply)
        self.assertNotIn("Invalid quantity", reply)
        self.assertEqual([args["expected_version"] for name, args in session.calls if name == "add_to_cart"], [7, 7])

    async def test_failed_edit_prevents_preview(self):
        context = TurnContext("Add D2669 and check out", {})
        model = Model(tool_call("add_to_cart", {"dish_id": "D2669"}, "a"), tool_call("preview_order", {}, "b"))
        session = Session(snapshot(), {"code": "BUDGET_EXCEEDED", "message": "Cart total exceeds budget"})
        reply = await self.run_example(model, session, context, {"add_to_cart", "preview_order"})
        self.assertIn("Checkout was paused", reply)
        self.assertEqual([name for name, args in session.calls], ["view_cart", "add_to_cart"])

    async def test_diet_conflict_offers_manual_profile_change_only(self):
        for code in ("DIET_VIOLATION", "ALLERGEN_VIOLATION"):
            context = TurnContext("Add D2669", {})
            model = Model(tool_call("add_to_cart", {"dish_id": "D2669"}, "a"), AIMessage(content="Done"))
            session = Session(snapshot(), {"code": code, "message": "Dish conflicts with your settings"})
            reply = await self.run_example(model, session, context, {"add_to_cart"})
            self.assertIn("Could not", reply)
            self.assertEqual("Profile settings" in reply, code == "DIET_VIOLATION")
            self.assertEqual([name for name, _ in session.calls], ["view_cart", "add_to_cart"])

    async def test_profile_conflict_uses_verified_settings_and_server_reply(self):
        for purpose, allergen in (("diet_conflict", None), ("allergen_conflict", "soy")):
            args = {"purpose": purpose}
            if allergen:
                args["allergen"] = allergen
            context = TurnContext("Please add the conflicting dish", {})
            model = Model(tool_call("get_profile", args, "a"))
            session = Session({"diet": "veg", "allergens": ["soy"], "version": 0})
            reply = await self.run_example(model, session, context, {"get_profile"})
            self.assertEqual(session.calls, [("get_profile", {})])
            if allergen:
                self.assertIn("soy", reply)
                self.assertNotIn("Profile settings", reply)
            else:
                self.assertIn("vegetarian", reply)
                self.assertIn("account password", reply)

    async def test_corrected_same_dish_from_current_restaurant_resolves_conflict(self):
        name = "Veg Hakka Noodles (Special)"
        context = TurnContext("One more of that dish", {"dish_details": {
            "D0001": {"name": name, "restaurant_id": "R001"},
            "D2669": {"name": name, "restaurant_id": "R107"},
        }})
        model = Model(tool_call("add_to_cart", {"dish_id": "D0001"}, "a"),
                      tool_call("add_to_cart", {"dish_id": "D2669"}, "b"), AIMessage(content="Done"))
        before = snapshot(1, 1)
        before["restaurant_id"] = "R107"
        after = snapshot(2, 2)
        after["restaurant_id"] = "R107"
        session = Session(before, {"code": "CART_RESTAURANT_CONFLICT", "message": "Different restaurant"}, after)
        reply = await self.run_example(model, session, context, {"add_to_cart"})
        self.assertIn("Added 1", reply)
        self.assertNotIn("Different restaurant", reply)

    async def test_read_only_has_no_unconditional_context_load(self):
        context = TurnContext("What's in my cart?", {"constraints": {"budget_paise": 20000}}, "Could not add noodles.")
        model = Model(tool_call("view_cart", {}, "a"), AIMessage(content="Your cart is empty."))
        session = Session(snapshot())
        reply = await self.run_example(model, session, context, {"view_cart"})
        self.assertEqual(reply, "Your cart is empty.")
        self.assertEqual(session.calls, [("view_cart", {})])
        self.assertNotIn("20000", model.prompts[0])

    async def test_repeated_search_preserves_known_allergen_exclusion_in_reply(self):
        context = TurnContext("Find noodles even if they contain soy", {})
        model = Model(tool_call("search_restaurants", {"query": "noodles"}, "a"),
                      tool_call("search_restaurants", {"query": "noodles"}, "b"))
        session = Session({"restaurants": [], "constraints": {"diet": "veg", "allergens": ["soy"]}})
        reply = await self.run_example(model, session, context, {"search_restaurants"})
        self.assertIn("soy", reply)
        self.assertEqual(session.calls, [("search_restaurants", {"query": "noodles"})])

    async def test_history_reorder_can_ground_and_recover(self):
        context = TurnContext("Show history", {})
        context.observe("get_order_history", {"orders": [{
            "order_id": str(uuid4()), "restaurant_id": "R107", "placed_at": "2026-12-20T12:00:00+05:30",
            "items": [{"dish_id": "D2669", "name": "Veg Hakka Noodles (Special)", "quantity": 2, "unit_price_paise": 28600}]
        }]})
        context = TurnContext("Repeat number four", context.snapshot())
        self.assertNotIn("D2669", context.dishes)
        self.assertIn("R107", context.restaurants)
        self.assertEqual(next(iter(context.historical_orders.values()))["items"][0]["quantity"], 2)
        args = {"dish_id": "D2669", "quantity": 2}
        model = Model(tool_call("add_to_cart", args, "a"),
                      tool_call("get_menu", {"restaurant_id": "R107"}, "b"),
                      tool_call("add_to_cart", args, "c"), AIMessage(content="Done"))
        session = Session(snapshot(), {"restaurant": {"id": "R107", "name": "Masala Express"},
                                      "dishes": [{"id": "D2669", "name": "Veg Hakka Noodles (Special)",
                                                  "restaurant_id": "R107", "price_paise": 28600}]},
                          snapshot(2, 1))
        reply = await self.run_example(model, session, context, {"add_to_cart", "get_menu"})
        self.assertIn("Added 2", reply)
        self.assertNotIn("Could not", reply)
        self.assertEqual([name for name, _ in session.calls], ["view_cart", "get_menu", "add_to_cart"])

    async def test_successful_equivalent_search_reuses_results(self):
        context = TurnContext("Suggest noodles", {})
        model = Model(tool_call("search_restaurants", {"query": "noodles"}, "a"),
                      tool_call("search_restaurants", {"query": "Noodles", "limit": 10}, "b"),
                      AIMessage(content="Try the noodles."))
        session = Session({"restaurants": [{"id": "R107", "name": "Masala Express", "dishes": []}]})
        reply = await self.run_example(model, session, context, {"search_restaurants"})
        self.assertEqual(reply, "Try the noodles.")
        self.assertEqual(len(session.calls), 1)

    def test_ist_period_and_equivalent_search_defaults(self):
        self.assertIn("late night", time_context(datetime(2026, 12, 22, 19, 49, tzinfo=timezone.utc)))
        self.assertEqual(fingerprint("search_restaurants", {"query": " Soup "}),
                         fingerprint("search_restaurants", {"query": "soup", "offset": 0, "limit": 10, "allergens": []}))
        self.assertNotEqual(fingerprint("search_restaurants", {"query": "soup"}),
                            fingerprint("search_restaurants", {"query": "soup", "offset": 10}))

    def test_explicit_spice_and_generic_search_preserve_hard_limits(self):
        context = TurnContext("Order something spicy vegetarian under 300 in 30 minutes", {})
        arguments = {"query": "spicy vegetarian dinner", "budget": 300, "max_eta": 30}
        refine_catalogue_args(arguments, context)
        self.assertEqual(arguments, {"diet": "veg", "spice_min": 3, "budget": "300", "max_eta": 30})
        following = TurnContext("Add D2669", context.snapshot())
        following.cart = CartResponse.model_validate(snapshot())
        args = {"dish_id": "D2669", "constraints": {"spice_min": 1}}
        self.assertIsNone(prepare_tool("add_to_cart", args, following))
        self.assertEqual(args["constraints"]["spice_min"], 3)
        args = {"query": "Chinese food", "allergens": ["soy"]}
        refine_catalogue_args(args, TurnContext("Chinese food, allergic to soy", {}))
        self.assertEqual(args, {"query": "Chinese", "allergens": ["soy"]})
        args = {"query": "chicken biryani"}
        refine_catalogue_args(args, TurnContext("Chicken biryani", {}))
        self.assertEqual(args, {"query": "chicken biryani"})

    def test_restaurant_substitution_requires_selected_restaurant(self):
        context = TurnContext("Order from Original Cafe 12, anything vegetarian", {
            "restaurants": {"R001": "Original Cafe 12", "R002": "Other Cafe 12"},
            "dish_details": {"D1000": {"restaurant_id": "R002"}, "D1001": {"restaurant_id": "R001"}}
        })
        context.cart = CartResponse.model_validate(snapshot())
        self.assertEqual(prepare_tool("add_to_cart", {"dish_id": "D1000"}, context), "REQUESTED_RESTAURANT_MISMATCH")
        self.assertIsNone(prepare_tool("add_to_cart", {"dish_id": "D1001"}, context))
        following = TurnContext("Select Other Cafe 12", context.snapshot())
        following.cart = context.cart
        self.assertIsNone(prepare_tool("add_to_cart", {"dish_id": "D1000"}, following))

    async def test_clear_order_can_prepare_preview_without_placement(self):
        context = TurnContext("Order D2669", {})
        model = Model(tool_call("add_to_cart", {"dish_id": "D2669"}, "a"), tool_call("preview_order", {}, "b"))
        cart = snapshot(1, 1)
        summary = {**cart, "delivery": {"city": "Pune", "address": None, "lat": None, "lng": None},
                   "items": [{**cart["items"][0], "veg_type": "veg", "jain_friendly": False, "allergens": [], "spice_level": 3}]}
        preview = {"confirmation_id": str(uuid4()), "expires_at": (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat(),
                   "cart_version": 1, "profile_version": 0, "summary": summary,
                   "approval_stage": 1, "requires_additional_approval": False}
        session = Session(snapshot(), cart, preview)
        reply = await self.run_example(model, session, context, {"add_to_cart", "preview_order"})
        self.assertIn("Reply 'yes'", reply)
        self.assertEqual([name for name, _ in session.calls], ["view_cart", "add_to_cart", "preview_order"])

    async def test_bulk_unavailable_uses_aggregate_budget_and_clarifies(self):
        context = TurnContext("Order six soups for lunch", {})
        cart = snapshot()
        cart["constraints"]["budget_paise"] = 30000
        model = Model(tool_call("search_restaurants", {"query": "soup"}, "a"))
        session = Session(cart, {"restaurants": [], "total": 0, "constraints": {"diet": "veg", "max_price_paise": 5000}})
        reply = await self.run_example(model, session, context, {"search_restaurants"})
        self.assertIn("6 portions", reply)
        self.assertIn("300", reply)
        self.assertIn("50", reply)
        self.assertIn("reconsider the dish, quantity or budget", reply)
        self.assertEqual(session.calls, [("view_cart", {}), ("search_restaurants", {"query": "soup", "max_price": "50"})])

    async def test_unavailable_exact_restaurant_stops_and_clarifies(self):
        context = TurnContext("Order noodles from Original Cafe 12", {})
        model = Model(tool_call("search_restaurants", {"query": "noodles"}, "a"))
        session = Session({"restaurants": [], "total": 0, "constraints": {"diet": "veg"}})
        reply = await self.run_example(model, session, context, {"search_restaurants"})
        self.assertIn("Original Cafe 12", reply)
        self.assertIn("choose another restaurant", reply)
        self.assertEqual(session.calls, [("search_restaurants", {"query": "Original Cafe 12"})])

    def test_explicit_dish_id_cannot_be_replaced_by_other_known_id(self):
        context = TurnContext("Add D0001", {"dish_details": {"D0001": {"name": "Rice"}, "D0002": {"name": "Noodles"}}})
        context.cart = CartResponse.model_validate(snapshot())
        self.assertEqual(prepare_tool("add_to_cart", {"dish_id": "D0002"}, context), "DISH_SELECTION_MISMATCH")

    def test_saved_budget_override_remains_explicit(self):
        context = TurnContext("Show noodles", {})
        self.assertEqual(prepare_tool("search_restaurants", {"budget_override": 500}, context), "INVALID_OR_UNAUTHORIZED_CONSTRAINTS")
        context.message = "Override my saved budget to 500"
        self.assertIsNone(prepare_tool("search_restaurants", {"budget_override": 500}, context))

    def test_budget_amounts_and_prior_limits(self):
        for message, expected in [
            ("Maximum Rs. 1,250.50", "1250.50"), ("Budget is INR 1,20,000", "120000"),
            ("Under 1,234,567", "1234567"), ("Less than 450 rupees", "450"),
            ("Under 1,2", None), ("Under 300.999", None), ("Within 25 minutes", None),
            ("At most 200 each", None), ("Max 90 per item", None),
        ]:
            with self.subTest(message=message):
                self.assertEqual(TurnContext(message, {}).planned_budget, expected)
        original = TurnContext("Dinner under 240 within 25 minutes", {})
        browse = TurnContext("What about lunch within 45 mins for under 500?", original.snapshot())
        self.assertEqual((browse.planned_budget, browse.planned_max_eta), ("240", 25))
        for message in ["Should I change my budget to 500?", "Don't change my budget to 500",
                        "Change my budget to 500, actually no"]:
            self.assertEqual(TurnContext(message, browse.snapshot()).planned_budget, "240")
        revised = TurnContext("Raise my budget to 500", browse.snapshot())
        self.assertEqual(revised.planned_budget, "500")
        self.assertEqual(TurnContext("Set my max ETA to 45 minutes", revised.snapshot()).planned_max_eta, 45)
        self.assertEqual(TurnContext("Can I set my ETA to 45 minutes?", revised.snapshot()).planned_max_eta, 25)
        browse.observe("add_to_cart", snapshot(1, 1))
        self.assertEqual(browse.planned_budget, "240")

    def test_sensitive_cart_commands_need_matching_current_instruction(self):
        cart = snapshot(1, 2)
        cart["active_constraints"]["budget_paise"] = 30000
        context = TurnContext("Show me options", {})
        context.cart = CartResponse.model_validate(cart)
        for message in ["Should I clear the cart?", "Do not empty the cart", "Clear the cart, actually no",
                        "If I clear the cart", "Clear the cart and keep my items"]:
            context.message = message
            self.assertEqual(prepare_tool("clear_cart", {}, context), "CART_EDIT_NOT_AUTHORIZED")
        context.message = "Please empty my cart."
        self.assertIsNone(prepare_tool("clear_cart", {}, context))
        for message in ["Show more options", "Raise my cart budget to 750?", "Never remove my cart budget",
                        "Raise my cart budget to 600", "Remove my cart budget, but keep the limit"]:
            context.message = message
            for value in [None, 750]:
                self.assertEqual(prepare_tool("set_cart_budget", {"budget": value}, context), "CART_EDIT_NOT_AUTHORIZED")
        context.message = "Raise my cart budget to ₹750"
        self.assertIsNone(prepare_tool("set_cart_budget", {"budget": 750}, context))
        context.message = "Remove my temporary cart budget"
        self.assertIsNone(prepare_tool("set_cart_budget", {"budget": None}, context))
        self.assertEqual(prepare_tool("set_cart_budget", {}, context), "CART_EDIT_NOT_AUTHORIZED")

    def test_override_requires_an_unambiguous_command(self):
        for message in ["If I override my saved budget to 900", "Can I override my saved budget to 900",
                        "Override my saved budget to 900, but not today", "I won’t override my saved budget to 900",
                        "Override my saved budget to 900 or 750", "Override my saved budget to 900. Wait"]:
            context = TurnContext(message, {"restaurants": {"R001": "Cafe"}})
            self.assertEqual(prepare_tool("get_menu", {"restaurant_id": "R001", "budget_override": 900}, context),
                             "INVALID_OR_UNAUTHORIZED_CONSTRAINTS")
        context = TurnContext("Please increase my saved budget to ₹1,450.25 for this order.", {})
        self.assertIsNone(prepare_tool("search_restaurants", {"budget_override": "1450.25"}, context))

    def test_replacement_and_swap_bind_explicit_items(self):
        context = TurnContext("Show more", {"dish_details": {"D0001": {"name": "Rice"}, "D0002": {"name": "Soup"}}})
        context.cart = CartResponse.model_validate(snapshot(1, 2))
        replacement = {"items": [{"dish_id": "D0001", "quantity": 2}]}
        for message in ["Show Rice", "Replace my cart with 2 D0001?", "Replace my cart with 2 D0002",
                        "Do not replace my cart with 2 D0001", "Replace my cart with D0001"]:
            context.message = message
            self.assertEqual(prepare_tool("replace_cart", replacement.copy(), context), "CART_EDIT_NOT_AUTHORIZED")
        context.message = "Replace my cart with 2 D0001."
        self.assertIsNone(prepare_tool("replace_cart", replacement.copy(), context))
        context.message = "Swap D2669 for D0001"
        args = {"old_dish_id": "D2669", "new_dish_id": "D0002"}
        self.assertEqual(prepare_tool("swap_cart_item", args, context), "DISH_SELECTION_MISMATCH")
        self.assertIsNone(prepare_tool("swap_cart_item", {**args, "new_dish_id": "D0001"}, context))

    def test_integer_fields_reject_booleans_and_floats(self):
        context = TurnContext("Add D2669 within 30 minutes", {})
        context.cart = CartResponse.model_validate(snapshot())
        for value in [True, False, 1.0, "1"]:
            for field in ["max_eta", "spice_min"]:
                args = {"dish_id": "D2669", "constraints": {field: value}}
                self.assertEqual(prepare_tool("add_to_cart", args, context), "INVALID_TOOL_ARGUMENTS")
                self.assertEqual(prepare_tool("search_restaurants", {field: value}, context), "INVALID_TOOL_ARGUMENTS")
            self.assertEqual(prepare_tool("add_to_cart", {"dish_id": "D2669", "quantity": value}, context),
                             "INVALID_TOOL_ARGUMENTS")

    def test_generic_restaurant_discovery_does_not_pin_a_name(self):
        prior = {"requested_restaurant": "Original Cafe 12"}
        for message in ["Get dinner from another Pune restaurant", "Order from any nearby place",
                        "Get lunch from a local restaurant", "Get noodles from every restaurant"]:
            self.assertIsNone(TurnContext(message, {}).requested_restaurant)
        self.assertIsNone(TurnContext("Get food from a different restaurant", prior).requested_restaurant)
        self.assertEqual(TurnContext("Order from Blue Star Restaurant", {}).requested_restaurant, "Blue Star Restaurant")


if __name__ == "__main__":
    unittest.main()
