from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.auth import RequestModel
from app.schemas.cart import CartItemResponse, CartResponse, Version


class PreviewRequest(RequestModel):
    expected_version: Version | None = None


class ConfirmationRequest(RequestModel):
    confirmation_id: UUID


class DeliverySnapshot(BaseModel):
    city: str
    address: str | None
    lat: float | None
    lng: float | None


class PreviewItem(CartItemResponse):
    veg_type: str
    jain_friendly: bool
    allergens: list[str]
    spice_level: int


class PreviewSummary(CartResponse):
    items: list[PreviewItem]
    delivery: DeliverySnapshot


class PreviewResponse(BaseModel):
    confirmation_id: UUID
    expires_at: datetime
    cart_version: int
    profile_version: int
    summary: PreviewSummary
    requires_additional_approval: bool
    approval_stage: Literal[1, 2]


OrderStatus = Literal["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]


class OrderEvent(BaseModel):
    status: OrderStatus
    occurred_at: datetime


class OrderResponse(BaseModel):
    order_id: UUID
    restaurant_id: str
    status: OrderStatus
    items: list[PreviewItem]
    total_paise: int
    placed_at: datetime
    eta_minutes: int
    timeline: list[OrderEvent]


class OrderRequest(RequestModel):
    order_id: UUID


class OrderHistoryFilters(RequestModel):
    offset: Annotated[int, Field(ge=0)] = 0
    limit: Annotated[int, Field(ge=1, le=50)] = 20


class OrderHistoryResponse(BaseModel):
    orders: list[OrderResponse]
    total: int
    offset: int
    limit: int
