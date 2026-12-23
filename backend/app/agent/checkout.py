"""Server-owned approval state and authoritative checkout presentation."""
import re
from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel

from app.guardrails import ActiveConstraints, DIET_RANK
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
        "yes i confirm", "yes i approve", "approve", "confirm final order", "yes confirm final order",
    }


def is_decline(message: str) -> bool:
    return normalize_reply(message) in {"no", "no thanks", "no thank you", "cancel", "cancel checkout", "don't order", "do not order"}


def is_conversational_agreement(message: str) -> bool:
    return "?" not in message and normalize_reply(message) in {
        "yes", "yes please", "yes go ahead", "go ahead", "proceed", "sure", "okay", "ok", "please do",
    }


def checkout_requested(message: str) -> bool:
    text = normalize_reply(message)
    if (re.search(r"\b(?:don't|do not|never|without|no)\s+(?:an?\s+)?(?:checkout|check out|order|buy|purchase|preview|place)\b", text)
            or re.search(r"^(?:how|why|what|when|where|who|is|does)\b|\b(?:checkout|check out|order)\s+later\b", text)):
        return False
    return direct_preview(message) or bool(re.search(
        r"(?:^|\b(?:and|then|please|to|let's|can you|could you|now)\s+)(?:checkout|check out)\b|"
        r"\b(?:preview (?:my |the |this )?(?:cart|order)|"
        r"place (?:my |the |this |an? )?order|finali[sz]e (?:my |the |this )?order|"
        r"order (?:my |the |this )?cart)\b|"
        r"^(?:please\s+|(?:can|could) you\s+|i (?:want|would like|need) to\s+|i'd like to\s+)?(?:order|buy|purchase)\s+"
        r"(?!history\b|status\b|details\b|number\b|id\b|tracking\b)", text))


def direct_preview(message: str) -> bool:
    return normalize_reply(message) in {"checkout", "check out", "preview", "preview order", "preview the order",
                                        "place order", "place the order", "order my cart", "order the cart", "order now"}


def preview_matches_constraints(preview: PreviewResponse, active: ActiveConstraints) -> bool:
    summary = preview.summary
    if active.budget_paise is not None and summary.total_paise > active.budget_paise:
        return False
    if active.budget_override_paise is not None and summary.total_paise > active.budget_override_paise:
        return False
    if active.max_eta is not None and (summary.eta_minutes is None or summary.eta_minutes > active.max_eta):
        return False
    for item in summary.items:
        if active.diet == "jain" and not item.jain_friendly:
            return False
        item_diet = {"veg": "veg", "egg": "eggetarian", "nonveg": "nonveg"}.get(item.veg_type)
        if active.diet is not None and (item_diet is None or DIET_RANK[item_diet] > DIET_RANK[active.diet]):
            return False
        if set(item.allergens).intersection(active.allergens):
            return False
        if active.max_price_paise is not None and item.unit_price_paise > active.max_price_paise:
            return False
        if active.spice_min is not None and item.spice_level < active.spice_min:
            return False
    return True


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
    return (f"Order placed! Order ID: {order.order_id}. Total: {rupees(order.total_paise)}. "
            f"Estimated delivery: {order.eta_minutes} minutes. Status: {order.status}.")
