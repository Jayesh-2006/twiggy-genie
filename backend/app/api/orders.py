from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.auth import CurrentIdentity, Session
from app.schemas.common import ApiErrorResponse
from app.schemas.orders import ConfirmationRequest, OrderHistoryFilters, OrderHistoryResponse, OrderResponse, PreviewRequest, PreviewResponse
from app.services.orders import advance_high_value_approval, cancel_order, get_order_history, place_order, preview_order, track_order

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


@router.post("/{order_id}/cancel", response_model=OrderResponse, responses={404: {"model": ApiErrorResponse}})
async def cancel(order_id: UUID, identity: CurrentIdentity, session: Session):
    return await cancel_order(session, identity.user.id, order_id)
