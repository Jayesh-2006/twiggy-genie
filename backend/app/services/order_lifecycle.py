from datetime import datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Order, OrderStatusEvent


LIFECYCLE = (("PLACED", 0), ("ACCEPTED", 10), ("PREPARING", 20), ("OUT_FOR_DELIVERY", 60), ("DELIVERED", 120))
DELIVERY_DELAY = timedelta(seconds=LIFECYCLE[-1][1])


def advance_lifecycle(session: AsyncSession, order: Order, now: datetime) -> None:
    """Advance an order held under its row lock, preserving scheduled event times."""
    if order.status in ("CANCELLED", "DELIVERED"):
        return
    statuses = [status for status, _ in LIFECYCLE]
    for status, seconds in LIFECYCLE[statuses.index(order.status) + 1:]:
        occurred_at = order.placed_at + timedelta(seconds=seconds)
        if occurred_at > now:
            break
        session.add(OrderStatusEvent(order_id=order.id, status=status, occurred_at=occurred_at))
        order.status = status
