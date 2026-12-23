from datetime import datetime

from pydantic import BaseModel, JsonValue, StrictBool

from app.schemas.auth import ProfileResponse, RequestModel
from app.schemas.cart import CartResponse


class ProfileUpdateResponse(ProfileResponse):
    cart: CartResponse


class PreferencesResponse(BaseModel):
    learning_enabled: bool
    learned_preferences: dict[str, JsonValue]
    orders_analyzed: int
    reset_at: datetime | None
    updated_at: datetime


class PreferenceSettingsPatch(RequestModel):
    learning_enabled: StrictBool
