"""Regression tests for factual context and trusted cart approval."""
import unittest
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from app.agent.context import TurnContext
from app.agent.approval import prepare_genie_mutation, prepare_mutation, needs_approval, make_pending, pending_current, approval_text, validate_override
from app.schemas.cart import CartResponse


def snapshot(cap=None, override=None, version=7):
    return CartResponse(id=uuid4(), version=version, profile_version=2, restaurant_id=None,
        restaurant=None, items=[], total_paise=0, total=0, eta_minutes=None, eta_basis=None,
        distance_km=None, constraints={"budget_paise": cap}, active_constraints={"budget_paise": cap,
        "budget_override_paise": override, "budget_override_profile_version": 2 if override is not None else None},
        is_valid=True, violations=[])


class ApprovalTests(unittest.TestCase):
    def test_genie_explicit_limits_reach_commerce(self):
        cart = snapshot()
        for key in ("budget", "max_price"):
            args = prepare_genie_mutation("add_to_cart", {"dish_id": "D1234", "constraints": {key: 300}}, cart)
            self.assertEqual(args["constraints"][key], "300")
        with self.assertRaises(ValueError):
            prepare_genie_mutation("set_cart_budget", {"budget": 300}, cart)

    def test_multilingual_explicit_confirmation(self):
        from app.agent.checkout import is_approval, is_decline
        self.assertTrue(is_approval("हाँ"))
        self.assertTrue(is_approval("haan"))
        self.assertFalse(is_approval("haan?"))
        self.assertTrue(is_decline("nahi"))

    def test_genie_preserves_safety_and_override(self):
        args = prepare_genie_mutation("add_to_cart", {"dish_id": "D1234", "constraints": {"diet": "veg", "allergens": ["peanut"], "budget_override": 900}}, snapshot())
        self.assertEqual(args["constraints"]["diet"], "veg")
        self.assertTrue(args["constraints"]["allergens"])
        self.assertTrue(needs_approval("add_to_cart", args, snapshot()))

    def test_old_heuristic_state_is_ignored(self):
        context = TurnContext("Actually raise the budget to 800", {"planned_budget": "400", "requested_restaurant": "old"})
        self.assertNotIn("planned_budget", context.snapshot())
        self.assertNotIn("requested_restaurant", context.snapshot())

    def test_budget_raise_and_remove_do_not_require_approval(self):
        cart = snapshot(40000)
        for value in (800, None):
            args = prepare_mutation("set_cart_budget", {"budget": value}, cart)
            self.assertFalse(needs_approval("set_cart_budget", args, cart))
        self.assertFalse(needs_approval("set_cart_budget", prepare_mutation("set_cart_budget", {"budget": 300}, cart), cart))

    def test_override_requires_approval(self):
        cart = snapshot()
        args = prepare_mutation("add_to_cart", {"dish_id": "D1234", "constraints": {"budget_override": 900}}, cart)
        self.assertTrue(needs_approval("add_to_cart", args, cart))
        pending = make_pending("add_to_cart", args, cart)
        self.assertIn("₹900", approval_text(pending, TurnContext("", {})))
        self.assertTrue(pending_current(pending, cart))
        self.assertFalse(pending_current(pending, cart.model_copy(update={"profile_version": 3})))
        self.assertFalse(pending_current(pending, cart.model_copy(update={"version": 8})))
        self.assertFalse(pending_current(pending, cart.model_copy(update={"id": uuid4()})))
        pending["expires_at"] = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
        self.assertFalse(pending_current(pending, cart))

    def test_ordinary_add_preserves_model_arguments(self):
        cart = snapshot()
        args = prepare_mutation("add_to_cart", {"dish_id": "D1234", "quantity": 2, "constraints": {"budget": 800}}, cart)
        self.assertEqual(args, {"dish_id": "D1234", "quantity": 2, "expected_version": 7, "constraints": {"budget": "800"}})
        self.assertFalse(needs_approval("add_to_cart", args, cart))

    def test_destructive_cart_edits_require_approval(self):
        cart = snapshot()
        for name, args in [("clear_cart", {}), ("replace_cart", {"items": [{"dish_id": "D1234"}]})]:
            self.assertTrue(needs_approval(name, prepare_mutation(name, args, cart), cart))

    def test_unnecessary_override_rejected(self):
        cart = snapshot(30000)
        for value in (300, 3000):
            with self.assertRaises(ValueError):
                validate_override({"constraints": {"budget_override": value}}, cart, {"default_budget_paise": 300000})
        validate_override({"constraints": {"budget_override": 900}}, cart, {"default_budget_paise": 50000})

    def test_invalid_quantity_and_missing_budget_rejected(self):
        cart = snapshot()
        for name, args in [("add_to_cart", {"dish_id": "D1234", "quantity": True}), ("set_cart_budget", {})]:
            with self.assertRaises(ValueError):
                prepare_mutation(name, args, cart)

    def test_approval_payload_is_copied(self):
        cart = snapshot()
        args = prepare_mutation("set_cart_budget", {"budget": 800}, cart)
        pending = make_pending("set_cart_budget", args, cart)
        args["budget"] = "900"
        self.assertEqual(pending["args"]["budget"], "800")

    def test_removing_override_does_not_require_approval(self):
        cart = snapshot(40000, 90000)
        self.assertFalse(needs_approval("set_cart_budget", prepare_mutation("set_cart_budget", {"budget": 300}, cart), cart))


# These exercise the real graph with scripted model/MCP responses, no provider calls.
try:
    from langchain_core.messages import AIMessage, HumanMessage
    from mcp import types
    from app.agent.executor import GenieResources, TurnTrace, run_graph, execute_turn
    from app.schemas.cart import AddCartItem, CartBudgetRequest
    GRAPH_AVAILABLE = True
except ModuleNotFoundError:
    GRAPH_AVAILABLE = False


@unittest.skipUnless(GRAPH_AVAILABLE, "Install backend runtime dependencies to run graph checks")
class GraphTests(unittest.IsolatedAsyncioTestCase):
    async def test_budget_revision_is_conversation_only(self):
        cart = snapshot()
        context = TurnContext("Actually increase the meal budget to 800", {})
        context.cart = cart
        model = ScriptModel(AIMessage(content="I will plan within 800."))
        session = ScriptSession()
        reply = await run_graph(model, model.bind_tools([]), session, {}, [HumanMessage(content=context.message)], TurnTrace(), context)
        self.assertIn("800", reply)
        self.assertEqual(session.calls, [])

    async def test_approved_override_dispatches_exact_payload(self):
        cart = snapshot()
        context = TurnContext("yes", {})
        args = prepare_genie_mutation("add_to_cart", {"dish_id": "D1234", "constraints": {"budget_override": 900}}, cart)
        context.pending_action = make_pending("add_to_cart", args, cart)
        updated = cart.model_copy(update={"version": 8, "constraints": cart.constraints.model_copy(update={"budget_paise": 90000})})
        session = ScriptSession(cart.model_dump(mode="json"), updated.model_dump(mode="json"))
        resources = GenieResources(lambda: self.fail("Approval must not call model"))
        await execute_turn(resources, session, {}, [], TurnTrace(), context, None)
        self.assertEqual(session.calls, [("view_cart", {}), ("add_to_cart", args)])

    async def test_exhaustion_uses_text_only_history(self):
        from unittest.mock import patch
        context = TurnContext("Find food", {})
        context.cart = snapshot()
        model = ScriptModel(call("unavailable", {}), AIMessage(content="No further tools available."))
        with patch("app.agent.executor.MAX_TOOL_ROUNDS", 1):
            reply = await run_graph(model, model.bind_tools([]), ScriptSession(), {}, [HumanMessage(content=context.message)], TurnTrace(), context)
        self.assertIn("No further tools", reply)

    async def test_hidden_budget_tool_cannot_dispatch(self):
        context = TurnContext("change meal cap", {})
        context.cart = snapshot()
        session = ScriptSession()
        model = ScriptModel(call("set_cart_budget", {"budget": 300}), AIMessage(content="I will plan within 300."))
        tools = {"set_cart_budget": types.Tool(name="set_cart_budget", inputSchema=CartBudgetRequest.model_json_schema())}
        reply = await run_graph(model, model.bind_tools([]), session, tools, [HumanMessage(content=context.message)], TurnTrace(), context)
        self.assertIn("300", reply)
        self.assertEqual(session.calls, [])


def call(name, args):
    return AIMessage(content="", tool_calls=[{"name": name, "args": args, "id": str(uuid4())}])


class ScriptModel:
    def __init__(self, *responses):
        self.responses = iter(responses)
    def bind_tools(self, schemas):
        return self
    async def ainvoke(self, messages):
        return next(self.responses)


class ScriptSession:
    def __init__(self, *results):
        self.results = iter(results)
        self.calls = []
    async def call_tool(self, name, args, **kwargs):
        self.calls.append((name, dict(args)))
        data = next(self.results)
        return types.CallToolResult(content=[], structuredContent=data, isError="code" in data)


if __name__ == "__main__":
    unittest.main()
