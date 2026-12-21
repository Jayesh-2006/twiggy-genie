"""Authenticated Streamable HTTP adapter over the shared catalogue services."""
import json
import logging
from typing import Annotated
from uuid import UUID

from fastapi import FastAPI, HTTPException
from mcp import types
from mcp.server.context import ServerRequestContext
from mcp.server.lowlevel import Server
from pydantic import StringConstraints, ValidationError
from sqlalchemy.exc import SQLAlchemyError
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.auth import authenticate_token, bearer, unauthorized
from app.models import UserProfile
from app.schemas.catalogue import MenuFilters, MenuResponse, SearchFilters, SearchResponse
from app.services.catalogue import get_menu, search_restaurants

logger = logging.getLogger(__name__)


class MenuToolArguments(MenuFilters):
    restaurant_id: Annotated[str, StringConstraints(min_length=1, max_length=4)]


class BearerMCP:
    """Protect every HTTP message, including initialization and tool listing."""

    def __init__(self, app: FastAPI, transport: ASGIApp):
        self.app = app
        self.transport = transport

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        request = Request(scope, receive=receive)
        try:
            # A manually supplied evaluator/account JWT is the existing auth contract.
            if len(request.headers.getlist("authorization")) != 1:
                raise unauthorized()
            credentials = await bearer(request)
            if credentials is None:
                raise unauthorized()
            async with self.app.state.session_factory() as session:
                identity = await authenticate_token(credentials.credentials, self.app.state.settings, session)
                request.state.twiggy_mcp_subject = identity.user.id
        except HTTPException as exc:
            await JSONResponse(exc.detail, status_code=exc.status_code, headers=exc.headers)(scope, receive, send)
            return
        except (SQLAlchemyError, OSError, TimeoutError):
            logger.warning("MCP bearer verification could not reach the database")
            await JSONResponse({"code": "SERVICE_UNAVAILABLE", "message": "Authentication temporarily unavailable"}, status_code=503)(scope, receive, send)
            return
        # No token or ORM session is passed through the tool arguments or saved between calls.
        await self.transport(scope, receive, send)


def tool_result(data: dict, *, error: bool = False) -> types.CallToolResult:
    return types.CallToolResult(
        content=[types.TextContent(text=json.dumps(data, ensure_ascii=False))],
        structuredContent=data, isError=error,
    )


def tool_error(code: str, message: str, details: dict | None = None) -> types.CallToolResult:
    data = {"code": code, "message": message}
    if details is not None:
        data["details"] = details
    return tool_result(data, error=True)


def create_mcp(app: FastAPI) -> tuple[Server, ASGIApp]:
    read_only = types.ToolAnnotations(
        readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=False
    )
    tools = [
        types.Tool(
            name="search_restaurants",
            description="Search eligible restaurant/dish matches. City defaults to your profile; prices in INR and ETA in minutes. Saved diet, allergies, and active cart constraints are enforced.",
            inputSchema=SearchFilters.model_json_schema(),
            outputSchema=SearchResponse.model_json_schema(mode="serialization"),
            annotations=read_only,
        ),
        types.Tool(
            name="get_menu",
            description="Retrieve the eligible paginated menu for an existing restaurant ID. Saved diet, allergies, budget and active cart constraints are enforced.",
            inputSchema=MenuToolArguments.model_json_schema(),
            outputSchema=MenuResponse.model_json_schema(mode="serialization"),
            annotations=read_only,
        ),
    ]

    async def list_tools(ctx: ServerRequestContext, params: types.PaginatedRequestParams | None) -> types.ListToolsResult:
        return types.ListToolsResult(tools=tools)

    async def call_tool(ctx: ServerRequestContext, params: types.CallToolRequestParams) -> types.CallToolResult:
        # Streamable HTTP attaches the actual request; the trusted ASGI gate populated its state.
        request = ctx.request
        subject = getattr(request.state, "twiggy_mcp_subject", None) if isinstance(request, Request) else None
        if not isinstance(subject, UUID):
            return tool_error("INVALID_BEARER", "Authenticated HTTP request required")
        try:
            arguments = params.arguments or {}
            if params.name == "search_restaurants":
                filters = SearchFilters.model_validate(arguments)
            elif params.name == "get_menu":
                filters = MenuToolArguments.model_validate(arguments)
            else:
                return tool_error("UNKNOWN_TOOL", "Tool not available")

            # Request-scoped service session, fresh profile, verified subject only.
            async with app.state.session_factory() as session:
                profile = await session.get(UserProfile, subject)
                if profile is None:
                    return tool_error("INVALID_BEARER", "Authenticated profile not found")
                if isinstance(filters, MenuToolArguments):
                    result = await get_menu(session, profile, filters.restaurant_id, filters)
                else:
                    result = await search_restaurants(session, profile, filters)
            return tool_result(result.model_dump(mode="json"))
        except ValidationError as exc:
            return tool_error("VALIDATION_ERROR", "Invalid tool arguments", {
                "fields": [{"field": list(error["loc"]), "type": error["type"]} for error in exc.errors()],
            })
        except HTTPException as exc:
            detail = exc.detail if isinstance(exc.detail, dict) else {"code": "REQUEST_FAILED", "message": exc.detail}
            return tool_result(detail, error=True)
        except (SQLAlchemyError, OSError, TimeoutError):
            logger.warning("MCP catalogue query failed")
            return tool_error("SERVICE_UNAVAILABLE", "Catalogue temporarily unavailable")

    server = Server(
        "Twiggy Genie", version="0.1.0", on_list_tools=list_tools, on_call_tool=call_tool,
        instructions="Use authenticated catalogue tools and real dataset IDs. Respect all returned eligibility constraints.",
    )
    transport = server.streamable_http_app(streamable_http_path="/mcp", stateless_http=True, json_response=True)
    return server, BearerMCP(app, transport)
