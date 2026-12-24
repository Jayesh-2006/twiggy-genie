"""Server-owned approval state and authoritative checkout presentation."""
import re
from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel

from app.schemas.orders import OrderResponse, PreviewResponse, PreviewSummary


class CheckoutPreview(BaseModel):
    summary: PreviewSummary
    expires_at: datetime
    approval_stage: Literal[1, 2]
    requires_additional_approval: bool

    @classmethod
    def from_response(cls, preview: PreviewResponse):
        return cls.model_validate(preview.model_dump(exclude={"confirmation_id", "cart_version", "profile_version"}))


def normalize_reply(message: str) -> str:
    return " ".join(re.sub(r"[,.!?]+", " ", message.casefold()).split())


def is_approval(message: str) -> bool:
    return "?" not in message and normalize_reply(message) in {
        "yes", "yes please", "confirm", "confirmed", "confirm order", "confirm the order",
        "yes confirm", "yes place order", "yes place the order", "yes go ahead", "go ahead", "proceed",
        "haan", "ha", "han", "haan ji", "haan kar do", "हाँ", "हां", "हाँ कर दो", "yes i confirm", "yes i approve", "approve", "confirm final order", "yes confirm final order",
    }


def is_decline(message: str) -> bool:
    return normalize_reply(message) in {"nahi", "nahin", "नहीं", "नही", "no", "no thanks", "no thank you", "cancel", "cancel checkout", "don't order", "do not order"}


def preview_current(preview: PreviewResponse, cart, profile_version: int) -> bool:
    return (preview.expires_at > datetime.now(timezone.utc) and preview.summary.id == cart.id
            and preview.cart_version == cart.version and preview.profile_version == profile_version
            and cart.profile_version == profile_version and cart.is_valid)


def rupees(paise: int) -> str:
    return f"₹{Decimal(paise) / 100:,.2f}"


def preview_text(preview: PreviewResponse) -> str:
    summary = preview.summary
    lines = [f"Order preview from {summary.restaurant.name if summary.restaurant else summary.restaurant_id}:"]
    lines.extend(f"- {item.quantity} × {item.name} — {rupees(item.line_total_paise)}" for item in summary.items)
    lines.extend([f"Total: {rupees(summary.total_paise)}", f"Estimated delivery: {summary.eta_minutes} minutes",
                  f"Delivery city: {summary.delivery.city}", f"Expires: {preview.expires_at.isoformat()}"])
    if preview.approval_stage == 2:
        lines.append("This exceeds ₹2,000. Please confirm the final order with a separate 'yes'.")
    elif preview.requires_additional_approval:
        lines.append("This exceeds ₹2,000 and requires two separate confirmations. Reply 'yes' to continue.")
    else:
        lines.append("Reply 'yes' to place this order, or 'no' to decline.")
    return "\n".join(lines)


def order_text(order: OrderResponse) -> str:
    return (f"Order placed! Total: {rupees(order.total_paise)}. "
            f"Estimated delivery: {order.eta_minutes} minutes. Status: {order.status}.")
