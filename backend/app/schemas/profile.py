from datetime import datetime

from pydantic import BaseModel, JsonValue

from app.schemas.auth import ProfileResponse
from app.schemas.cart import CartResponse


class ProfileUpdateResponse(ProfileResponse):
    cart: CartResponse


class PreferencesResponse(BaseModel):
    learning_enabled: bool
    learned_preferences: dict[str, JsonValue]
    orders_analyzed: int
    reset_at: datetime | None
    updated_at: datetime
