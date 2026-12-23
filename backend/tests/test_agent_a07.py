"""Focused regressions for the simplified Genie turn executor."""
import unittest
from uuid import uuid4

from langchain_core.messages import AIMessage, HumanMessage
from mcp import types

from app.agent.context import TurnContext
from app.agent.executor import TurnTrace, prepare_tool, run_graph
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

    def test_saved_budget_override_remains_explicit(self):
        context = TurnContext("Show noodles", {})
        self.assertEqual(prepare_tool("search_restaurants", {"budget_override": 500}, context), "INVALID_OR_UNAUTHORIZED_CONSTRAINTS")
        context.message = "Override my saved budget to 500"
        self.assertIsNone(prepare_tool("search_restaurants", {"budget_override": 500}, context))


if __name__ == "__main__":
    unittest.main()
