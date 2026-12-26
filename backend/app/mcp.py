"""Authenticated Streamable HTTP adapter over the shared commerce services."""
import json
import logging
from typing import Annotated
from uuid import UUID

from fastapi import FastAPI, HTTPException
from mcp import types
from mcp.server.context import ServerRequestContext
from mcp.server.lowlevel import Server
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import StringConstraints, TypeAdapter, ValidationError
from sqlalchemy.exc import SQLAlchemyError
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.auth import Identity, authenticate_token, bearer, unauthorized
from app.config import mcp_allowlist
from app.models import User, UserProfile
from app.schemas.auth import ProfileChanges, ProfileResponse, RequestModel
from app.schemas.cart import AddCartItem, CartBudgetRequest, CartResponse, DishId, ReplaceCart, SetCartItem, SwapCartItem, Version, UpdateCartArguments, ClearCartArguments
from app.schemas.catalogue import MenuFilters, MenuResponse, SearchFilters, SearchResponse
from app.schemas.orders import ConfirmationRequest, OrderHistoryFilters, OrderHistoryResponse, OrderRequest, OrderResponse, PreviewRequest, PreviewResponse
from app.schemas.profile import PreferencesResponse, ProfileUpdateResponse
from app.services.cart import add_to_cart, clear_cart, replace_cart, set_cart_budget, set_cart_item, swap_cart_item, view_cart
from app.services.catalogue import get_menu, search_restaurants
from app.services.orders import cancel_order, get_order_history, place_order, preview_order, track_order
from app.services.preferences import get_preferences
from app.services.profile import safe_profile, update_profile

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
    mutation = types.ToolAnnotations(readOnlyHint=False, destructiveHint=False, idempotentHint=False, openWorldHint=False)
    destructive = types.ToolAnnotations(readOnlyHint=False, destructiveHint=True, idempotentHint=False, openWorldHint=False)
    tools = [
        types.Tool(
            name="search_restaurants",
            description="Find eligible dishes grouped by restaurant across a city. Each result includes a ranked dish preview, price, ETA, and eligible dish count. Use optional query and filters, or browse without a query. Offset and limit page through restaurants. City defaults to your profile; saved and active cart constraints apply.",
            inputSchema=SearchFilters.model_json_schema(),
            outputSchema=SearchResponse.model_json_schema(mode="serialization"),
            annotations=read_only,
        ),
        types.Tool(
            name="get_menu",
            description="Retrieve eligible dishes at a known restaurant ID, optionally filtered by dish query, price, diet, allergens or ETA. Offset and limit page through dishes. Saved and active cart constraints apply.",
            inputSchema=MenuToolArguments.model_json_schema(),
            outputSchema=MenuResponse.model_json_schema(mode="serialization"),
            annotations=read_only,
        ),
        types.Tool(
            name="add_to_cart", description="Increment an eligible dish quantity at the cart's restaurant. Check the current cart and resolve any restaurant conflict before editing. Request budget and price amounts are INR; totals are integer paise. Supply the current cart version for dependent edits. Never retry an increment blindly.",
            inputSchema=AddCartItem.model_json_schema(), outputSchema=CartResponse.model_json_schema(mode="serialization"), annotations=mutation,
        ),
        types.Tool(
            name="view_cart", description="View your current shared cart, effective constraints, versions and violations.",
            inputSchema=RequestModel.model_json_schema(), outputSchema=CartResponse.model_json_schema(mode="serialization"), annotations=read_only,
        ),
        types.Tool(
            name="set_cart_budget", description="Set or revise the temporary whole-cart cap in INR, or pass null to remove it. Does not change the saved profile budget or items. Use only on explicit request.",
            inputSchema=CartBudgetRequest.model_json_schema(), outputSchema=CartResponse.model_json_schema(mode="serialization"), annotations=mutation,
        ),
        types.Tool(
            name="preview_order", description="Preview the current eligible cart. Show exact items, total and expiry and wait for explicit user confirmation. A preview never places an order.",
            inputSchema=PreviewRequest.model_json_schema(), outputSchema=PreviewResponse.model_json_schema(mode="serialization"), annotations=mutation,
        ),
        types.Tool(
            name="place_order", description="Use the active confirmation ID only after explicit user confirmation. Above INR 2,000, the first confirmation returns a new stage-2 preview; show the warning and wait for a separate explicit final confirmation before calling again. An order response means checkout succeeded. Never retry placement blindly.",
            inputSchema=ConfirmationRequest.model_json_schema(),
            outputSchema={"type": "object", **TypeAdapter(OrderResponse | PreviewResponse).json_schema(mode="serialization")}, annotations=destructive,
        ),
        types.Tool(
            name="track_order", description="Retrieve the current status and timeline of an order you own, including simulated delivery progress.",
            inputSchema=OrderRequest.model_json_schema(), outputSchema=OrderResponse.model_json_schema(mode="serialization"), annotations=read_only,
        ),
        types.Tool(
            name="cancel_order", description="Cancel your order on explicit request before it is out for delivery. Cancellation is terminal.",
            inputSchema=OrderRequest.model_json_schema(), outputSchema=OrderResponse.model_json_schema(mode="serialization"),
            annotations=types.ToolAnnotations(readOnlyHint=False, destructiveHint=True, idempotentHint=True, openWorldHint=False),
        ),
        types.Tool(
            name="update_cart_item", description="Set the exact quantity of an existing cart dish; zero removes it. Use the current version and preserve active safety constraints.",
            inputSchema=UpdateCartArguments.model_json_schema(), outputSchema=CartResponse.model_json_schema(mode="serialization"), annotations=destructive,
        ),
        types.Tool(
            name="swap_cart_item", description="Replace an existing dish with an eligible dish from the same restaurant atomically. The old line is removed and its quantity, or the supplied quantity, is added to the new line.",
            inputSchema=SwapCartItem.model_json_schema(), outputSchema=CartResponse.model_json_schema(mode="serialization"), annotations=destructive,
        ),
        types.Tool(
            name="clear_cart", description="Empty the user's cart only when they explicitly request it. Clears temporary constraints. Use the displayed cart version when available.",
            inputSchema=ClearCartArguments.model_json_schema(), outputSchema=CartResponse.model_json_schema(mode="serialization"), annotations=destructive,
        ),
        types.Tool(
            name="replace_cart", description="Explicitly replace the whole cart with a validated selection from one restaurant, preserving active hard constraints. Only call after user authorization and with the current cart version.",
            inputSchema=ReplaceCart.model_json_schema(), outputSchema=CartResponse.model_json_schema(mode="serialization"), annotations=destructive,
        ),
        types.Tool(
            name="get_profile", description="Get the authenticated user's current delivery settings, dietary constraints, budget and ordinary preferences.",
            inputSchema=RequestModel.model_json_schema(), outputSchema=ProfileResponse.model_json_schema(mode="serialization"), annotations=read_only,
        ),
        types.Tool(
            name="update_profile", description="Apply explicitly requested profile changes, including stricter dietary or budget constraints and ordinary settings. To relax saved safety constraints the user must use authenticated profile settings. Never ask for a password through chat.",
            inputSchema=ProfileChanges.model_json_schema(), outputSchema=ProfileUpdateResponse.model_json_schema(mode="serialization"), annotations=mutation,
        ),
        types.Tool(
            name="get_preferences", description="Read the user's learned preferences from delivered orders and learning settings. Preferences cannot override explicit requests, saved preferences or safety constraints.",
            inputSchema=RequestModel.model_json_schema(), outputSchema=PreferencesResponse.model_json_schema(mode="serialization"), annotations=read_only,
        ),
        types.Tool(
            name="get_order_history", description="Read a bounded page of the authenticated user's orders, newest first, with the current status and immutable order summary.",
            inputSchema=OrderHistoryFilters.model_json_schema(), outputSchema=OrderHistoryResponse.model_json_schema(mode="serialization"), annotations=read_only,
        ),
    ]
    input_models = {
        "search_restaurants": SearchFilters, "get_menu": MenuToolArguments,
        "add_to_cart": AddCartItem, "view_cart": RequestModel, "preview_order": PreviewRequest,
        "place_order": ConfirmationRequest, "track_order": OrderRequest, "cancel_order": OrderRequest,
        "update_cart_item": UpdateCartArguments, "swap_cart_item": SwapCartItem,
        "clear_cart": ClearCartArguments, "replace_cart": ReplaceCart,
        "get_profile": RequestModel, "update_profile": ProfileChanges, "set_cart_budget": CartBudgetRequest,
        "get_preferences": RequestModel, "get_order_history": OrderHistoryFilters,
    }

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
            model = input_models.get(params.name)
            if model is None:
                return tool_error("UNKNOWN_TOOL", "Tool not available")
            form = model.model_validate(arguments)

            # Request-scoped service session, fresh profile, verified subject only.
            async with app.state.session_factory() as session:
                profile = await session.get(UserProfile, subject)
                if profile is None:
                    return tool_error("INVALID_BEARER", "Authenticated profile not found")
                match params.name:
                    case "search_restaurants":
                        result = await search_restaurants(session, profile, form)
                    case "get_menu":
                        result = await get_menu(session, profile, form.restaurant_id, form)
                    case "add_to_cart":
                        result = await add_to_cart(session, subject, form)
                    case "view_cart":
                        result = await view_cart(session, subject)
                    case "set_cart_budget":
                        result = await set_cart_budget(session, subject, form)
                    case "preview_order":
                        result = await preview_order(session, subject, form.expected_version)
                    case "place_order":
                        result = await place_order(session, subject, form.confirmation_id, advance_high_value=True)
                    case "track_order":
                        result = await track_order(session, subject, form.order_id)
                    case "cancel_order":
                        result = await cancel_order(session, subject, form.order_id)
                    case "update_cart_item":
                        result = await set_cart_item(session, subject, form.dish_id, form)
                    case "swap_cart_item":
                        result = await swap_cart_item(session, subject, form)
                    case "clear_cart":
                        result = await clear_cart(session, subject, form.expected_version)
                    case "replace_cart":
                        result = await replace_cart(session, subject, form)
                    case "get_profile" | "update_profile":
                        user = await session.get(User, subject)
                        if user is None:
                            return tool_error("INVALID_BEARER", "Authenticated account not found")
                        identity = Identity(user=user, profile=profile)
                        if params.name == "get_profile":
                            result = safe_profile(identity)
                        else:
                            updated, cart = await update_profile(session, identity, form)
                            result = ProfileUpdateResponse(**safe_profile(Identity(user=user, profile=updated)).model_dump(), cart=cart)
                    case "get_preferences":
                        result = await get_preferences(session, subject)
                    case "get_order_history":
                        result = await get_order_history(session, subject, form)
            return tool_result(result.model_dump(mode="json"))
        except ValidationError as exc:
            return tool_error("VALIDATION_ERROR", "Invalid tool arguments", {
                "fields": [{"field": list(error["loc"]), "type": error["type"]} for error in exc.errors()],
            })
        except HTTPException as exc:
            detail = exc.detail if isinstance(exc.detail, dict) else {"code": "REQUEST_FAILED", "message": exc.detail}
            return tool_result(detail, error=True)
        except (SQLAlchemyError, OSError, TimeoutError):
            logger.warning("MCP commerce request failed")
            return tool_error("SERVICE_UNAVAILABLE", "Commerce service temporarily unavailable")

    server = Server(
        "Twiggy Genie", version="0.1.0", on_list_tools=list_tools, on_call_tool=call_tool,
        instructions="Use authenticated commerce tools and real dataset IDs. Respect all returned eligibility constraints and require separate explicit user confirmations for checkout and high-value approval.",
    )
    # Genie uses port 8000 directly. The local nginx proxy forwards Host without a port.
    security = TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=[
            "127.0.0.1:8000", "localhost:8000", "127.0.0.1", "localhost",
            *mcp_allowlist("MCP_ALLOWED_HOSTS", origins=False),
        ],
        allowed_origins=[
            "http://127.0.0.1:8000", "http://localhost:8000",
            "http://127.0.0.1:8080", "http://localhost:8080",
            *mcp_allowlist("MCP_ALLOWED_ORIGINS", origins=True),
        ],
    )
    transport = server.streamable_http_app(
        streamable_http_path="/mcp", stateless_http=True, json_response=True,
        transport_security=security,
    )
    return server, BearerMCP(app, transport)
