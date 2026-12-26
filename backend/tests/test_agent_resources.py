"""Shared resource checks without a database or model provider."""
import asyncio
import unittest
from unittest.mock import AsyncMock, Mock

from mcp import ClientSession, types

from app.agent.executor import GenieResources, MODEL_TOOLS, TurnError, discover_tools, tool_schema
from app.schemas.cart import AddCartItem


class ResourceTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tools = [
            types.Tool(name=name, inputSchema=AddCartItem.model_json_schema() if name == "add_to_cart"
                       else {"type": "object", "properties": {}})
            for name in sorted(MODEL_TOOLS | {"place_order", "set_cart_budget"})
        ]
        self.result = types.ListToolsResult(tools=self.tools)
        self.model = Mock(aclose=AsyncMock())
        self.factory = Mock(return_value=self.model)
        self.resources = GenieResources(self.factory)

    async def test_concurrent_initialization_and_schema_parity(self):
        async def discover():
            await asyncio.sleep(0)
            return self.result

        sessions = [Mock(list_tools=AsyncMock(side_effect=discover)) for _ in range(12)]

        async def turn(session):
            tools = await discover_tools(session)
            return tools, await self.resources.get_model(tools)

        results = await asyncio.gather(*(turn(session) for session in sessions))
        for session in sessions:
            session.list_tools.assert_awaited_once()
        self.factory.assert_called_once()
        expected = [tool_schema(tool) for tool in self.tools if tool.name in MODEL_TOOLS]
        self.model.bind_tools.assert_called_once_with(expected)
        self.assertEqual(len(expected), 13)
        for tools, (model, bound) in results:
            self.assertEqual(set(tools), MODEL_TOOLS)
            self.assertIs(model, self.model)
            self.assertIs(bound, self.model.bind_tools.return_value)
        await self.resources.aclose()
        self.model.aclose.assert_awaited_once()

    async def test_each_discovery_validates_required_tools(self):
        session = Mock(list_tools=AsyncMock(side_effect=[
            TimeoutError(), types.ListToolsResult(tools=self.tools[1:]),
            types.ListToolsResult(tools=[t for t in self.tools if t.name != "place_order"]),
            self.result,
        ]))
        for error in (TimeoutError, TurnError, TurnError):
            with self.assertRaises(error):
                await discover_tools(session)
        self.assertEqual(set(await discover_tools(session)), MODEL_TOOLS)
        self.assertEqual(session.list_tools.await_count, 4)
        self.factory.assert_not_called()
        await self.resources.aclose()

    async def test_each_session_validates_outputs_after_public_discovery(self):
        self.tools[0].output_schema = {"type": "object", "required": ["id"]}
        for _ in range(2):
            session = ClientSession(Mock(), Mock())
            session.send_request = AsyncMock(return_value=self.result)
            await discover_tools(session)
            name = self.tools[0].name
            await session.validate_tool_result(name, types.CallToolResult(content=[], structuredContent={"id": 1}))
            with self.assertRaisesRegex(RuntimeError, "Invalid structured content"):
                await session.validate_tool_result(name, types.CallToolResult(content=[], structuredContent={}))
            session.send_request.assert_awaited_once()

    async def test_changed_schemas_rebind_without_closing_active_client(self):
        session = Mock(list_tools=AsyncMock(return_value=self.result))
        original = await discover_tools(session)
        first, second = Mock(), Mock()
        self.model.bind_tools.side_effect = [first, ValueError(), second]
        _, old_bound = await self.resources.get_model(original)
        changed = dict(original)
        changed["add_to_cart"] = original["add_to_cart"].model_copy(update={"description": "New description"})
        with self.assertRaises(TurnError):
            await self.resources.get_model(changed)
        self.assertIs((await self.resources.get_model(original))[1], old_bound)
        model, new_bound = await self.resources.get_model(changed)
        self.assertIs(model, self.model)
        self.assertIs(old_bound, first)
        self.assertIs(new_bound, second)
        self.assertEqual(self.model.bind_tools.call_count, 3)
        self.model.bind_tools.assert_called_with([tool_schema(t) for t in changed.values()])
        self.factory.assert_called_once()
        self.model.aclose.assert_not_awaited()
        await self.resources.aclose()
        self.model.aclose.assert_awaited_once()

    async def test_failed_binding_closes_client_and_retries(self):
        tools = await discover_tools(Mock(list_tools=AsyncMock(return_value=self.result)))
        failed = Mock(aclose=AsyncMock())
        failed.bind_tools.side_effect = ValueError()
        self.factory.side_effect = [failed, self.model]
        with self.assertRaises(TurnError):
            await self.resources.get_model(tools)
        failed.aclose.assert_awaited_once()
        model, _ = await self.resources.get_model(tools)
        self.assertIs(model, self.model)
        await self.resources.aclose()
        self.model.aclose.assert_awaited_once()
