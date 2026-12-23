"""Focused regressions for the manual Genie/cart integration findings."""
import unittest
import json
from uuid import uuid4

from langchain_core.messages import AIMessage, HumanMessage
from mcp import types
from app.agent.checkout import checkout_requested
from app.agent.context import TurnContext, explicit_constraints
from app.agent.executor import TurnTrace, prepare_tool, run_graph
from app.schemas.cart import AddCartItem, CartItemResponse, CartResponse, SetCartItem


def context(message, prior=None, version=0):
    turn = TurnContext(message, prior or {})
    cart = CartResponse(id=uuid4(), version=version, profile_version=0, restaurant_id=None,
                        restaurant=None, items=[], total_paise=0, total=0, eta_minutes=None,
                        eta_basis=None, distance_km=None, constraints={"diet": "nonveg"},
                        active_constraints={}, is_valid=True, violations=[])
    turn.initialize({"version": 0, "diet": "nonveg", "city": "Pune"}, cart.model_dump(mode="json"), {})
    turn.observe("get_menu", {"restaurant": {"id": "R107", "name": "Masala Express 107"}, "dishes": [
        {"id": "D2654", "name": "Veg Hakka Noodles", "restaurant_id": "R107", "price_paise": 22800},
        {"id": "D2669", "name": "Veg Hakka Noodles (Special)", "restaurant_id": "R107", "price_paise": 28600},
        {"id": "D2659", "name": "Kung Pao Chicken (Regular)", "restaurant_id": "R107", "price_paise": 28600},
    ]})
    return turn


class AgentA07Tests(unittest.TestCase):
    def test_dish_name_and_search_filter_do_not_become_cart_diet(self):
        turn = context("Add veg hakka noodles and kung pao chickern")
        self.assertIsNone(turn.constraints.diet)
        self.assertEqual(turn.merge_filters({"diet": "veg"}, browsing=True)["diet"], "veg")
        self.assertIsNone(turn.constraints.diet)
        self.assertNotIn("diet", turn.merge_filters({"diet": "veg"}))
        self.assertEqual(turn.profile["diet"], "nonveg")
        self.assertIsNone(context("add the chicken", turn.snapshot()).constraints.diet)

    def test_explicit_diet_and_other_safety_constraints_survive(self):
        turn = context("Recommend vegetarian under ₹400, no peanuts and soy")
        self.assertEqual(turn.constraints.diet, "veg")
        following = context("add it", turn.snapshot())
        filters = following.merge_filters({"diet": "nonveg"})
        self.assertEqual(filters["diet"], "veg")
        self.assertEqual(filters["budget"], "400")
        self.assertEqual(filters["allergens"], ["peanut", "soy"])
        self.assertEqual(explicit_constraints("Jain food please").diet, "jain")
        self.assertEqual(explicit_constraints("only eggetarian meals").diet, "eggetarian")

    def test_followup_preserves_recommended_variant(self):
        first = context("recommend dinner")
        first.record_reply("Veg Hakka Noodles (Special) from Masala Express 107 — ₹286")
        self.assertEqual(first.shown_dishes, ["D2669"])
        turn = context("Add veg hakka noodles and kung pao chickern", first.snapshot())
        self.assertEqual(prepare_tool("add_to_cart", {"dish_id": "D2654"}, turn, TurnTrace()),
                         "AMBIGUOUS_DISH_SELECTION")
        args = {"dish_id": "D2669"}
        self.assertIsNone(prepare_tool("add_to_cart", args, turn, TurnTrace()))
        self.assertEqual(args["expected_version"], 0)
        self.assertIsNone(prepare_tool("add_to_cart", {"dish_id": "D2659"}, turn, TurnTrace()))
        explicit = context("add D2654 instead", first.snapshot())
        self.assertIsNone(prepare_tool("add_to_cart", {"dish_id": "D2654"}, explicit, TurnTrace()))

    def test_ordinary_agreement_is_scoped_to_offer(self):
        first = context("recommend noodles")
        first.record_reply("Would you like to add Veg Hakka Noodles (Special) from Masala Express 107 to your cart?")
        self.assertEqual(first.pending_add, ["D2669"])
        turn = context("yes", first.snapshot())
        self.assertEqual(turn.pending_add, [])
        turn.accepted_add = first.pending_add
        self.assertIsNone(prepare_tool("add_to_cart", {"dish_id": "D2669"}, turn, TurnTrace()))
        self.assertEqual(prepare_tool("add_to_cart", {"dish_id": "D2654"}, turn, TurnTrace()),
                         "AMBIGUOUS_DISH_SELECTION")
        self.assertEqual(prepare_tool("preview_order", {}, turn, TurnTrace()), "CHECKOUT_REQUEST_REQUIRED")
        self.assertEqual(prepare_tool("add_to_cart", {"dish_id": "D2669"}, context("yes"), TurnTrace()),
                         "EXPLICIT_CART_ACTION_REQUIRED")
        first.record_reply("Veg Hakka Noodles (Special) (D2669) and Kung Pao Chicken (Regular) (D2659). Would you like to add any of these to your cart?")
        self.assertEqual(first.pending_add, [])

    def test_ambiguous_variants_need_an_explicit_choice(self):
        first = context("show noodle variants")
        first.record_reply("- Veg Hakka Noodles (D2654) ₹228\n- Veg Hakka Noodles (Special) (D2669) ₹286")
        turn = context("add veg hakka noodles", first.snapshot())
        for dish_id in ("D2654", "D2669"):
            self.assertEqual(prepare_tool("add_to_cart", {"dish_id": dish_id}, turn, TurnTrace()),
                             "AMBIGUOUS_DISH_SELECTION")
        turn = context("add Veg Hakka Noodles (Special)", first.snapshot())
        self.assertIsNone(prepare_tool("add_to_cart", {"dish_id": "D2669"}, turn, TurnTrace()))
        direct = context("Add one Veg Hakka Noodles (Special) from Masala Express 107")
        self.assertEqual(prepare_tool("add_to_cart", {"dish_id": "D2654"}, direct, TurnTrace()),
                         "AMBIGUOUS_DISH_SELECTION")
        self.assertIsNone(prepare_tool("add_to_cart", {"dish_id": "D2669"}, direct, TurnTrace()))

    def test_executor_uses_latest_observed_version(self):
        turn = context("add them", version=7)
        trace = TurnTrace()
        args = {"dish_id": "D2669"}
        self.assertIsNone(prepare_tool("add_to_cart", args, turn, trace))
        self.assertEqual(args["expected_version"], 7)
        turn.observe("view_cart", turn.cart.model_copy(update={"version": 8}).model_dump(mode="json"))
        args = {"dish_id": "D2659"}
        self.assertIsNone(prepare_tool("add_to_cart", args, turn, trace))
        self.assertEqual(args["expected_version"], 8)
        self.assertEqual(prepare_tool("add_to_cart", {"dish_id": "D2654", "expected_version": 7}, turn, trace),
                         "CART_VERSION_REQUIRED")

    def test_checkout_requires_intent(self):
        for message in ("add them", "add them to my order", "show order history", "add and do not checkout",
                        "how do I checkout?", "explain checkout", "add noodles and checkout later"):
            self.assertFalse(checkout_requested(message), message)
            self.assertEqual(prepare_tool("preview_order", {}, context(message), TurnTrace()), "CHECKOUT_REQUEST_REQUIRED")
        for message in ("checkout", "add the noodles then checkout", "please place my order"):
            self.assertTrue(checkout_requested(message), message)


class CartAcknowledgementTests(unittest.IsolatedAsyncioTestCase):
    async def test_success_receipt_uses_actual_before_after_quantities(self):
        for name, requested, before, after, expected in (
            ("add_to_cart", 1, 0, 1, "Added 1 ×"),
            ("add_to_cart", 2, 1, 3, "Added 2 ×"),
            ("update_cart_item", 2, 3, 2, "quantity to 2 (previously 3)"),
        ):
            with self.subTest(operation=name, before=before, after=after):
                message = f"add {requested} D2669" if name == "add_to_cart" else f"make D2669 {requested} servings"
                turn = context(message, version=4)

                def snapshot(quantity, version):
                    items = [CartItemResponse(dish_id="D2669", name="Veg Hakka Noodles (Special)", quantity=quantity,
                                              unit_price_paise=28600, line_total_paise=quantity * 28600)] if quantity else []
                    return turn.cart.model_copy(update={"items": items, "version": version,
                                                       "total_paise": sum(item.line_total_paise for item in items)})

                turn.cart = turn.initial_cart = snapshot(before, 4)
                result_cart = snapshot(after, 5)
                test = self

                class Session:
                    async def call_tool(self, tool_name, args, **kwargs):
                        test.assertEqual(tool_name, name)
                        test.assertEqual(args["quantity"], requested)
                        test.assertEqual(args["expected_version"], 4)
                        return types.CallToolResult(content=[], structuredContent=result_cart.model_dump(mode="json"))

                class Model:
                    def bind_tools(self, schemas):
                        return self

                    async def ainvoke(self, messages):
                        if len(messages) == 2:
                            return AIMessage(content="", tool_calls=[{"name": name, "id": "edit",
                                                                       "args": {"dish_id": "D2669", "quantity": requested}}])
                        data = json.loads(messages[-1].content)
                        change = data["completed_cart_action"]["changes"][0]
                        test.assertEqual((change["quantity_before"], change["quantity_after"]), (before, after))
                        test.assertEqual(data["cart"]["version"], 5)
                        # Reproduce a misleading model reply even after the tool succeeds.
                        return AIMessage(content="Follow-up: It is already in your cart. Would you like to increase the quantity?")

                schema = (AddCartItem if name == "add_to_cart" else SetCartItem).model_json_schema()
                tool = types.Tool(name=name, inputSchema=schema)
                reply = await run_graph(Model(), Session(), {name: tool}, [HumanMessage(content=message)], TurnTrace(), turn)
                self.assertIn(expected, reply)
                self.assertNotIn("already in your cart", reply)
                self.assertNotIn("Would you like", reply)
                self.assertEqual(turn.cart.items[0].quantity, after)
                if name == "add_to_cart":
                    self.assertEqual(prepare_tool(name, {"dish_id": "D2669", "quantity": requested + 1}, turn, TurnTrace()),
                                     "DUPLICATE_CART_ACTION")
                    self.assertEqual(prepare_tool("update_cart_item", {"dish_id": "D2669", "quantity": requested}, turn, TurnTrace()),
                                     "USE_ADDITIVE_CART_EDIT")


if __name__ == "__main__":
    unittest.main()
