import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from langchain_core.messages import AIMessage, HumanMessage
from pydantic import BaseModel, Field, StringConstraints, model_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.agent.checkout import CheckoutPreview, is_approval, is_decline
from app.agent.context import TurnContext
from app.agent.executor import GenieResources, TURN_TIMEOUT, TurnError, TurnTrace, run_turn
from app.agent.llm import create_model
from app.auth import CurrentIdentity, Session, api_error, bearer, unauthorized
from app.models import Conversation, Message
from app.schemas.auth import RequestModel
from app.schemas.common import ApiErrorResponse
from app.schemas.orders import OrderResponse, PreviewResponse
from app.streaming import SSE_HEADERS, sse
from app.services.catalogue import city_origin

logger = logging.getLogger(__name__)


def create_resources(settings):
    return GenieResources(lambda: create_model(settings))

router = APIRouter(prefix="/api", tags=["genie"], responses={
    401: {"model": ApiErrorResponse}, 404: {"model": ApiErrorResponse},
    409: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse},
    503: {"model": ApiErrorResponse}, 504: {"model": ApiErrorResponse},
})


class ChatRequest(RequestModel):
    conversation_id: UUID | None = None
    turn_id: UUID
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
    approval_turn_id: UUID | None = None

    @model_validator(mode="after")
    def validate_approval_reference(self):
        if self.approval_turn_id is not None:
            if self.conversation_id is None or not (is_approval(self.message) or is_decline(self.message)):
                raise ValueError("approval_turn_id requires a conversation and a standalone approval or decline")
        return self


class ToolCallSummary(BaseModel):
    name: str
    ok: bool
    code: str | None = None
    duration_ms: float | None = None


class ChatResponse(BaseModel):
    conversation_id: UUID
    turn_id: UUID
    message: str
    tool_calls: list[ToolCallSummary]
    preview: CheckoutPreview | None = None
    order: OrderResponse | None = None


class ConversationMessage(BaseModel):
    id: UUID
    role: Literal["user", "assistant"]
    created_at: datetime
    text: str
    turn_id: UUID
    tool_calls: list[ToolCallSummary] = Field(default_factory=list)
    error_code: str | None = None
    metrics: dict | None = None
    preview: CheckoutPreview | None = None
    order: OrderResponse | None = None


class ConversationResponse(BaseModel):
    conversation_id: UUID
    version: int
    messages: list[ConversationMessage]
    pending_preview: CheckoutPreview | None = None


async def owned_conversation(session: Session, user_id: UUID, conversation_id: UUID, *, lock: bool = False) -> Conversation:
    query = select(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == user_id)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    conversation = await session.scalar(query)
    if conversation is None:
        raise api_error(404, "CONVERSATION_NOT_FOUND", "Conversation not found")
    return conversation


async def recent_messages(session: Session, conversation_id: UUID, limit: int) -> list[Message]:
    result = await session.scalars(select(Message).where(
        Message.conversation_id == conversation_id, Message.role.in_(["user", "assistant"])
    ).order_by(Message.created_at.desc(), Message.id.desc()).limit(limit))
    return list(reversed(result.all()))


@router.get("/conversations/{conversation_id}", response_model=ConversationResponse)
async def conversation_history(conversation_id: UUID, identity: CurrentIdentity, session: Session):
    conversation = await owned_conversation(session, identity.user.id, conversation_id)
    messages = await recent_messages(session, conversation.id, 50)
    pending = conversation.state.get("pending_checkout")
    preview = PreviewResponse.model_validate(pending) if pending else None
    return ConversationResponse(conversation_id=conversation.id, version=conversation.version,
                                pending_preview=CheckoutPreview.from_response(preview) if preview and preview.expires_at > datetime.now(timezone.utc) else None, messages=[
        ConversationMessage(id=row.id, role=row.role, created_at=row.created_at, **row.content) for row in messages
    ])


@router.post("/chat", response_model=ChatResponse, responses={200: {"content": {"text/event-stream": {"schema": {"type": "string"}}}}})
async def chat(form: ChatRequest, request: Request, identity: CurrentIdentity, session: Session):
    received_at = datetime.now(timezone.utc)
    credentials = await bearer(request)
    if credentials is None:
        raise unauthorized()
    token = credentials.credentials
    if token in form.message:
        raise api_error(422, "INVALID_MESSAGE", "Do not include authentication credentials in chat")
    user_id = identity.user.id
    prior = await session.scalar(select(Message).join(Conversation).where(
        Message.id == form.turn_id, Conversation.user_id == user_id))
    if prior is not None:
        raise api_error(409, "TURN_ALREADY_SUBMITTED", "This turn was already submitted. Resume the conversation and check the cart.",
                        {"conversation_id": str(prior.conversation_id), "turn_id": str(form.turn_id)})

    if form.conversation_id is None:
        conversation = Conversation(user_id=user_id, state={})
        session.add(conversation)
        await session.flush()
    else:
        conversation = await owned_conversation(session, user_id, form.conversation_id, lock=True)
        if pending := conversation.state.get("active_turn"):
            started = datetime.fromisoformat(pending["started_at"])
            if datetime.now(timezone.utc) - started < timedelta(seconds=TURN_TIMEOUT + 30):
                raise api_error(409, "TURN_IN_PROGRESS", "Wait for the current conversation turn to finish")
            # A process interruption must never replay the previous request.
            session.add(Message(conversation_id=conversation.id, role="assistant", created_at=datetime.now(timezone.utc), content={
                "text": "The previous turn was interrupted. Check your current cart before continuing.",
                "turn_id": pending["turn_id"], "error_code": "TURN_INTERRUPTED", "tool_calls": [],
            }))
            await session.flush()

    recent = await recent_messages(session, conversation.id, 24)
    # A pending proposal always belongs to the latest assistant reply. Check it
    # under the conversation lock before claiming the turn or consuming state.
    if form.approval_turn_id is not None:
        has_proposal = "pending_checkout" in conversation.state or "pending_cart_action" in conversation.state
        latest = recent[-1] if recent else None
        if (not has_proposal or latest is None or latest.role != "assistant"
                or latest.content["turn_id"] != str(form.approval_turn_id)):
            raise api_error(
                409, "STALE_APPROVAL", "This proposal is no longer current. Refresh the conversation before responding.",
                {"conversation_id": str(conversation.id), "turn_id": str(form.turn_id)},
            )
    previous_reply = recent[-1].content["text"] if recent and recent[-1].role == "assistant" else ""
    # Preserve conversational requirements and recommendations in their original roles.
    history = [
        (HumanMessage if row.role == "user" else AIMessage)(content=row.content["text"])
        for row in recent
    ]
    history.append(HumanMessage(content=form.message))
    conversation_id = conversation.id
    turn_id = str(form.turn_id)
    state = dict(conversation.state)
    prior_context = dict(state.get("context", {}))
    published_at = state.get("pending_checkout_at")
    if published_at and received_at < datetime.fromisoformat(published_at):
        raise api_error(409, "TURN_IN_PROGRESS", "Review the newly issued preview before sending another approval")
    # A preview can be acted on only by the immediately following claimed user turn.
    # Consume the conversation capability before external calls (including failed/interrupted calls).
    pending_data = state.pop("pending_checkout", None)
    state.pop("pending_checkout_at", None)
    pending_preview = PreviewResponse.model_validate(pending_data) if pending_data else None
    context = TurnContext(form.message, prior_context, previous_reply)
    context.pending_action = state.pop("pending_cart_action", None)
    action_at = state.pop("pending_cart_action_at", None)
    if action_at and received_at < datetime.fromisoformat(action_at):
        raise api_error(409, "TURN_IN_PROGRESS", "Review the newly proposed change before approving")
    # Consume the capability in the same durable turn claim as checkout.
    conversation.state = {**state, "active_turn": {"turn_id": turn_id, "started_at": datetime.now(timezone.utc).isoformat()}}
    context.profile = {key: getattr(identity.profile, key) for key in (
        "city", "diet", "allergens", "default_budget_paise", "favorite_cuisines", "preferred_spice", "version")}
    try:
        origin = await city_origin(session, identity.profile.city)
        context.weather_location = (identity.profile.city, origin.lat, origin.lng)
    except HTTPException:
        # A city outside the catalogue has no reliable city-level coordinates.
        pass
    try:
        session.add(Message(id=form.turn_id, conversation_id=conversation_id, role="user", created_at=datetime.now(timezone.utc),
                            content={"text": form.message, "turn_id": turn_id}))
        # Commit the unique turn claim before any external operation; no DB lock is held while calling MCP.
        await session.commit()
    except SQLAlchemyError as exc:
        await session.rollback()
        # Only a real turn collision is a replay. Never disclose another owner's conversation.
        if not isinstance(exc, IntegrityError):
            raise
        if await session.scalar(select(Message.id).where(Message.id == form.turn_id)) is None:
            raise
        raise api_error(409, "TURN_ALREADY_SUBMITTED", "This turn ID has already been used") from None

    settings = request.app.state.settings
    resources = request.app.state.genie
    if "text/event-stream" not in request.headers.get("accept", "").lower():
        return await finish_turn(session, user_id, conversation_id, form.turn_id, settings, resources, token,
                                 history, context, pending_preview, TurnTrace())

    queue: asyncio.Queue = asyncio.Queue()
    trace = TurnTrace(emit=lambda event, data: queue.put_nowait((event, data)))
    session_factory = request.app.state.session_factory

    async def worker():
        try:
            async with session_factory() as stream_session:
                result = await finish_turn(stream_session, user_id, conversation_id, form.turn_id, settings, resources, token,
                                           history, context, pending_preview, trace)
            if result.preview:
                trace.emit("preview", result.preview.model_dump(mode="json"))
            if result.order:
                trace.emit("order_updated", {"order": result.order.model_dump(mode="json")})
            # Only stream the validated final user-facing reply. Intermediate model
            # messages can contain reasoning or tool-call metadata and stay private.
            for offset in range(0, len(result.message), 80):
                trace.emit("text_delta", {"delta": result.message[offset:offset + 80]})
            trace.emit("done", {"conversation_id": str(conversation_id), "turn_id": turn_id})
        except HTTPException as exc:
            detail = exc.detail if isinstance(exc.detail, dict) else {}
            trace.emit("error", {"code": detail.get("code", "TURN_FAILED"),
                                 "message": detail.get("message", "Genie could not finish the turn."),
                                 "conversation_id": str(conversation_id), "turn_id": turn_id,
                                 "check_cart": trace.mutation_dispatched, "retryable": False})
        except Exception:
            logger.warning("Genie stream turn failed")
            trace.emit("error", {"code": "TURN_FAILED", "message": "Resume the conversation and check the cart and orders.",
                                 "conversation_id": str(conversation_id), "turn_id": turn_id,
                                 "check_cart": True, "retryable": False})
        finally:
            queue.put_nowait(None)

    # The durable claim was committed before starting the bounded worker. Finish
    # it even if the client disconnects; a repeated turn ID cannot replay effects.
    task = asyncio.create_task(worker())
    resources.active_stream_turns.add(task)
    task.add_done_callback(resources.active_stream_turns.discard)

    async def events():
        yield sse("turn_started", {"conversation_id": str(conversation_id), "turn_id": turn_id})
        while True:
            try:
                item = await asyncio.wait_for(queue.get(), timeout=10)
            except TimeoutError:
                yield ": keep-alive\n\n"
                continue
            if item is None:
                break
            yield sse(*item)

    return StreamingResponse(events(), media_type="text/event-stream", headers=SSE_HEADERS)


async def finish_turn(session, user_id, conversation_id, turn_uuid, settings, resources, token, history, context,
                      pending_preview, trace: TurnTrace) -> ChatResponse:
    turn_id = str(turn_uuid)
    error = None
    try:
        reply = await run_turn(resources, token, history, trace,
                               context, pending_preview)
    except TurnError as exc:
        error = exc
    except Exception:
        error = TurnError("PROVIDER_UNAVAILABLE", "Genie could not start the model. Check the cart before trying again.")
    if error is not None:
        reply = error.message

    conversation = await owned_conversation(session, user_id, conversation_id, lock=True)
    if conversation.state.get("active_turn", {}).get("turn_id") != turn_id:
        raise api_error(409, "TURN_INTERRUPTED", "The conversation has moved on. Resume it and check the cart")
    state = {key: value for key, value in conversation.state.items() if key != "active_turn"}
    if trace.context is not None:
        state["context"] = trace.context.snapshot()
    preview = CheckoutPreview.from_response(trace.preview) if trace.preview and error is None else None
    if preview is not None:
        state["pending_checkout"] = trace.preview.model_dump(mode="json")
        state["pending_checkout_at"] = datetime.now(timezone.utc).isoformat()
    if trace.pending_action is not None and error is None and preview is None:
        state["pending_cart_action"] = trace.pending_action
        state["pending_cart_action_at"] = datetime.now(timezone.utc).isoformat()
    conversation.state = state
    conversation.version += 1
    session.add(Message(conversation_id=conversation_id, role="assistant", content={
        "text": reply, "turn_id": turn_id, "tool_calls": trace.calls, "error_code": error.code if error else None,
        "metrics": {**trace.metrics(), "provider": settings.genie_provider, "model": settings.genie_model,
                    "configured_max_retries": settings.genie_max_retries,
                    "max_output_tokens": settings.genie_max_output_tokens,
                    "timeout_seconds": settings.genie_timeout_seconds},
        "preview": preview.model_dump(mode="json") if preview else None,
        "order": trace.order.model_dump(mode="json") if trace.order else None,
    }))
    await session.commit()
    if error:
        raise api_error(504 if error.code == "TURN_TIMEOUT" else 503, error.code, reply,
                        {"conversation_id": str(conversation_id), "turn_id": turn_id,
                         "check_cart": trace.mutation_dispatched})
    return ChatResponse(conversation_id=conversation_id, turn_id=turn_uuid, message=reply, tool_calls=trace.calls,
                        preview=preview, order=trace.order)
