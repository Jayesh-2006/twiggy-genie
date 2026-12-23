import asyncio
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Request, HTTPException
from fastapi.responses import StreamingResponse

from app.auth import CurrentIdentity, Session
from app.schemas.common import ApiErrorResponse
from app.schemas.orders import ConfirmationRequest, OrderHistoryFilters, OrderHistoryResponse, OrderResponse, PreviewRequest, PreviewResponse
from app.services.orders import advance_high_value_approval, cancel_order, get_order_history, place_order, preview_order, track_order
from app.streaming import SSE_HEADERS, sse

router = APIRouter(prefix="/api/orders", tags=["orders"], responses={
    401: {"model": ApiErrorResponse}, 409: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse},
})


@router.post("/preview", response_model=PreviewResponse)
async def preview(identity: CurrentIdentity, session: Session, form: PreviewRequest | None = None):
    return await preview_order(session, identity.user.id, form.expected_version if form else None)


@router.post("/preview/approve", response_model=PreviewResponse, responses={404: {"model": ApiErrorResponse}})
async def approve(form: ConfirmationRequest, identity: CurrentIdentity, session: Session):
    return await advance_high_value_approval(session, identity.user.id, form.confirmation_id)


@router.post("", status_code=201, response_model=OrderResponse, responses={404: {"model": ApiErrorResponse}})
async def place(form: ConfirmationRequest, identity: CurrentIdentity, session: Session):
    return await place_order(session, identity.user.id, form.confirmation_id)


@router.get("", response_model=OrderHistoryResponse)
async def history(filters: Annotated[OrderHistoryFilters, Query()], identity: CurrentIdentity, session: Session):
    return await get_order_history(session, identity.user.id, filters)


@router.get("/{order_id}", response_model=OrderResponse, responses={404: {"model": ApiErrorResponse}})
async def track(order_id: UUID, identity: CurrentIdentity, session: Session):
    return await track_order(session, identity.user.id, order_id)


@router.get("/{order_id}/events", response_class=StreamingResponse,
            responses={200: {"content": {"text/event-stream": {"schema": {"type": "string"}}}}, 404: {"model": ApiErrorResponse}})
async def order_events(order_id: UUID, identity: CurrentIdentity, session: Session, request: Request):
    user_id = identity.user.id
    initial = await track_order(session, user_id, order_id)
    factory = request.app.state.session_factory

    async def events():
        current = initial
        previous = None
        deadline = asyncio.get_running_loop().time() + 180
        while True:
            if current != previous:
                yield sse("order_updated", {"order": current.model_dump(mode="json")})
                previous = current
            if current.status in {"DELIVERED", "CANCELLED"}:
                yield sse("done", {"order_id": str(order_id), "status": current.status})
                return
            if asyncio.get_running_loop().time() >= deadline:
                yield sse("error", {"code": "TRACKING_TIMEOUT", "message": "Reconnect to see the current order status.", "retryable": True})
                return
            await asyncio.sleep(2)
            try:
                async with factory() as poll_session:
                    current = await track_order(poll_session, user_id, order_id)
            except HTTPException as exc:
                yield sse("error", {"code": "ORDER_NOT_FOUND" if exc.status_code == 404 else "TRACKING_UNAVAILABLE", "message": "Could not refresh the order.", "retryable": exc.status_code != 404})
                return
            except Exception:
                yield sse("error", {"code": "TRACKING_UNAVAILABLE", "message": "Could not refresh the order.", "retryable": True})
                return
            if current == previous:
                yield ": keep-alive\n\n"

    return StreamingResponse(events(), media_type="text/event-stream", headers=SSE_HEADERS)


@router.post("/{order_id}/cancel", response_model=OrderResponse, responses={404: {"model": ApiErrorResponse}})
async def cancel(order_id: UUID, identity: CurrentIdentity, session: Session):
    return await cancel_order(session, identity.user.id, order_id)
