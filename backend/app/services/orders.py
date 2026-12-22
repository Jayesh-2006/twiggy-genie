from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import api_error
from app.guardrails import ActiveConstraints, canonical_allergens
from app.models import Order, OrderItem, OrderPreview, OrderStatusEvent
from app.schemas.orders import DeliverySnapshot, OrderEvent, OrderHistoryFilters, OrderHistoryResponse, OrderResponse, PreviewItem, PreviewResponse, PreviewSummary
from app.services.cart import CartState, finish_cart_edit, invalidate_cart_previews, load_cart_for_edit, summarize_cart

HIGH_VALUE_PAISE = 200_000
PREVIEW_TTL = timedelta(minutes=5)
LIFECYCLE = (("PLACED", 0), ("ACCEPTED", 10), ("PREPARING", 20), ("OUT_FOR_DELIVERY", 60), ("DELIVERED", 120))


async def build_preview_summary(session: AsyncSession, state: CartState) -> PreviewSummary:
    cart = await summarize_cart(session, state, state.lines, state.active, state.cart.restaurant_id, state.cart.version)
    if not cart.items:
        raise api_error(422, "CART_EMPTY", "Add items before requesting a preview")
    if not cart.is_valid:
        violation = cart.violations[0]
        raise api_error(422, violation.code, violation.message, {"violations": [v.model_dump() for v in cart.violations]})
    profile = state.profile
    items = []
    for item in cart.items:
        dish = state.lines[item.dish_id].dish
        items.append(PreviewItem(**item.model_dump(), veg_type=dish.veg_type, jain_friendly=dish.jain_friendly,
                                 allergens=canonical_allergens(dish.allergens), spice_level=dish.spice_level))
    return PreviewSummary(**cart.model_dump(exclude={"items"}), items=items,
                          delivery=DeliverySnapshot(city=profile.city, address=profile.address, lat=profile.lat, lng=profile.lng))


def snapshot_digest(snapshot: dict) -> str:
    return sha256(json.dumps(snapshot, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()


def preview_response(preview: OrderPreview) -> PreviewResponse:
    return PreviewResponse(confirmation_id=preview.id, expires_at=preview.expires_at,
                           cart_version=preview.cart_version, profile_version=preview.profile_version,
                           summary=PreviewSummary.model_validate(preview.snapshot),
                           requires_additional_approval=preview.total_paise > HIGH_VALUE_PAISE,
                           approval_stage=preview.approval_stage)


async def load_valid_preview(session: AsyncSession, state: CartState, confirmation_id: UUID) -> OrderPreview:
    preview = (await session.execute(select(OrderPreview).where(
        OrderPreview.id == confirmation_id, OrderPreview.user_id == state.cart.user_id,
        OrderPreview.cart_id == state.cart.id,
    ).with_for_update())).scalar_one_or_none()
    if preview is None:
        raise api_error(404, "CONFIRMATION_NOT_FOUND", "Confirmation not found")
    if preview.consumed_at is not None or preview.invalidated_at is not None:
        raise api_error(409, "CONFIRMATION_STALE", "Request a new preview")
    if preview.expires_at <= datetime.now(timezone.utc):
        raise api_error(409, "CONFIRMATION_EXPIRED", "Request a new preview")
    if preview.cart_version != state.cart.version or preview.profile_version != state.profile.version:
        raise api_error(409, "CONFIRMATION_STALE", "Cart or profile changed; request a new preview")
    summary = await build_preview_summary(session, state)
    if (preview.total_paise != summary.total_paise or preview.digest != snapshot_digest(preview.snapshot)
            or preview.digest != snapshot_digest(summary.model_dump(mode="json"))):
        raise api_error(409, "CONFIRMATION_STALE", "Order details changed; request a new preview")
    if preview.expires_at <= datetime.now(timezone.utc):
        raise api_error(409, "CONFIRMATION_EXPIRED", "Request a new preview")
    return preview


async def preview_order(session: AsyncSession, user_id: UUID, expected_version: int | None = None) -> PreviewResponse:
    try:
        state = await load_cart_for_edit(session, user_id, expected_version)
        summary = await build_preview_summary(session, state)
        snapshot = summary.model_dump(mode="json")
        now = datetime.now(timezone.utc)
        await invalidate_cart_previews(session, state.cart, now)
        preview = OrderPreview(id=uuid4(), user_id=user_id, cart_id=state.cart.id, cart_version=state.cart.version,
                               profile_version=state.profile.version, snapshot=snapshot, digest=snapshot_digest(snapshot),
                               total_paise=summary.total_paise, approval_stage=1, expires_at=now + PREVIEW_TTL)
        session.add(preview)
        await session.commit()
        return preview_response(preview)
    except Exception:
        await session.rollback()
        raise


async def rotate_high_value_preview(session: AsyncSession, preview: OrderPreview) -> PreviewResponse:
    preview.invalidated_at = datetime.now(timezone.utc)
    replacement = OrderPreview(id=uuid4(), user_id=preview.user_id, cart_id=preview.cart_id,
                               cart_version=preview.cart_version, profile_version=preview.profile_version,
                               digest=preview.digest, snapshot=preview.snapshot, total_paise=preview.total_paise,
                               approval_stage=2, expires_at=preview.expires_at)
    session.add(replacement)
    response = preview_response(replacement)
    await session.commit()
    return response


async def advance_high_value_approval(session: AsyncSession, user_id: UUID, confirmation_id: UUID) -> PreviewResponse:
    try:
        state = await load_cart_for_edit(session, user_id, None)
        preview = await load_valid_preview(session, state, confirmation_id)
        if preview.total_paise <= HIGH_VALUE_PAISE or preview.approval_stage != 1:
            raise api_error(409, "APPROVAL_STAGE_INVALID", "This confirmation cannot advance to additional approval")
        return await rotate_high_value_preview(session, preview)
    except Exception:
        await session.rollback()
        raise


async def place_order(session: AsyncSession, user_id: UUID, confirmation_id: UUID, *, advance_high_value: bool = False) -> OrderResponse | PreviewResponse:
    try:
        state = await load_cart_for_edit(session, user_id, None)
        preview = await load_valid_preview(session, state, confirmation_id)
        required_stage = 2 if preview.total_paise > HIGH_VALUE_PAISE else 1
        if preview.approval_stage != required_stage:
            if advance_high_value and required_stage == 2 and preview.approval_stage == 1:
                return await rotate_high_value_preview(session, preview)
            raise api_error(409, "ADDITIONAL_APPROVAL_REQUIRED", "Complete the required confirmation stage before placing the order")

        summary = PreviewSummary.model_validate(preview.snapshot)
        now = datetime.now(timezone.utc)
        if preview.expires_at <= now:
            raise api_error(409, "CONFIRMATION_EXPIRED", "Request a new preview")
        order = Order(id=uuid4(), user_id=user_id, restaurant_id=state.cart.restaurant_id,
                      confirmation_id=preview.id, total_paise=preview.total_paise,
                      snapshot=preview.snapshot, status="PLACED", placed_at=now)
        session.add(order)
        # Insert the parent before its immutable item and status rows.
        await session.flush()
        session.add_all([
            OrderItem(order_id=order.id, dish_id=item.dish_id, name=item.name, quantity=item.quantity,
                      unit_price_paise=item.unit_price_paise, veg_type=item.veg_type,
                      jain_friendly=item.jain_friendly, allergens=item.allergens, spice_level=item.spice_level)
            for item in summary.items
        ])
        session.add(OrderStatusEvent(order_id=order.id, status="PLACED", occurred_at=now))
        preview.consumed_at = now
        response = OrderResponse(order_id=order.id, restaurant_id=order.restaurant_id, status="PLACED",
                                 items=summary.items, total_paise=order.total_paise, placed_at=now,
                                 eta_minutes=summary.eta_minutes, timeline=[OrderEvent(status="PLACED", occurred_at=now)])
        # The shared cart edit commits the order, item snapshots, event, consumption,
        # and cart reset together. The consumed preview is excluded from invalidation.
        await finish_cart_edit(session, state, {}, ActiveConstraints(), None)
        return response
    except Exception:
        await session.rollback()
        raise


async def load_owned_order(session: AsyncSession, user_id: UUID, order_id: UUID) -> Order:
    order = (await session.execute(select(Order).where(Order.id == order_id, Order.user_id == user_id)
                                   .with_for_update().execution_options(populate_existing=True))).scalar_one_or_none()
    if order is None:
        raise api_error(404, "ORDER_NOT_FOUND", "Order not found")
    return order


def advance_lifecycle(session: AsyncSession, order: Order, now: datetime) -> None:
    if order.status in ("CANCELLED", "DELIVERED"):
        return
    statuses = [status for status, _ in LIFECYCLE]
    for status, seconds in LIFECYCLE[statuses.index(order.status) + 1:]:
        occurred_at = order.placed_at + timedelta(seconds=seconds)
        if occurred_at > now:
            break
        session.add(OrderStatusEvent(order_id=order.id, status=status, occurred_at=occurred_at))
        order.status = status


async def current_order_response(session: AsyncSession, order: Order) -> OrderResponse:
    events = (await session.scalars(select(OrderStatusEvent).where(OrderStatusEvent.order_id == order.id)
                                   .order_by(OrderStatusEvent.occurred_at, OrderStatusEvent.status == "CANCELLED"))).all()
    summary = PreviewSummary.model_validate(order.snapshot)
    return OrderResponse(order_id=order.id, restaurant_id=order.restaurant_id, status=order.status,
                         items=summary.items, total_paise=order.total_paise, placed_at=order.placed_at,
                         eta_minutes=summary.eta_minutes,
                         timeline=[OrderEvent(status=event.status, occurred_at=event.occurred_at) for event in events])


async def track_order(session: AsyncSession, user_id: UUID, order_id: UUID) -> OrderResponse:
    try:
        order = await load_owned_order(session, user_id, order_id)
        advance_lifecycle(session, order, datetime.now(timezone.utc))
        response = await current_order_response(session, order)
        await session.commit()
        return response
    except Exception:
        await session.rollback()
        raise


async def cancel_order(session: AsyncSession, user_id: UUID, order_id: UUID) -> OrderResponse:
    try:
        order = await load_owned_order(session, user_id, order_id)
        now = datetime.now(timezone.utc)
        advance_lifecycle(session, order, now)
        if order.status in ("OUT_FOR_DELIVERY", "DELIVERED"):
            await session.commit()
            raise api_error(409, "CANCELLATION_NOT_ALLOWED", "Cancellation closes when the order is out for delivery")
        if order.status != "CANCELLED":
            order.status = "CANCELLED"
            order.cancelled_at = now
            session.add(OrderStatusEvent(order_id=order.id, status="CANCELLED", occurred_at=now))
        response = await current_order_response(session, order)
        await session.commit()
        return response
    except Exception:
        await session.rollback()
        raise


async def get_order_history(session: AsyncSession, user_id: UUID, filters: OrderHistoryFilters) -> OrderHistoryResponse:
    try:
        total = await session.scalar(select(func.count()).select_from(Order).where(Order.user_id == user_id))
        orders = (await session.scalars(select(Order).where(Order.user_id == user_id)
                  .order_by(Order.placed_at.desc(), Order.id.desc()).offset(filters.offset).limit(filters.limit)
                  .with_for_update().execution_options(populate_existing=True))).all()
        now = datetime.now(timezone.utc)
        responses = []
        for order in orders:
            advance_lifecycle(session, order, now)
            responses.append(await current_order_response(session, order))
        await session.commit()
        return OrderHistoryResponse(orders=responses, total=total, offset=filters.offset, limit=filters.limit)
    except Exception:
        await session.rollback()
        raise
