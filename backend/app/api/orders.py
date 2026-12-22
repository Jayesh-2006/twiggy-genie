from fastapi import APIRouter

from app.auth import CurrentIdentity, Session
from app.schemas.common import ApiErrorResponse
from app.schemas.orders import ConfirmationRequest, OrderResponse, PreviewRequest, PreviewResponse
from app.services.orders import advance_high_value_approval, place_order, preview_order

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
