from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal, get_args
from uuid import UUID

from pydantic import (
    BaseModel, BeforeValidator, ConfigDict, EmailStr, Field, SecretStr,
    StringConstraints, field_validator, model_validator,
)

Diet = Literal["jain", "veg", "eggetarian", "nonveg"]
AllergenLabel = Literal["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"]
ALLERGEN_LABELS = frozenset(get_args(AllergenLabel))
ALLERGEN_ALIASES = {
    "milk": "dairy", "milk products": "dairy", "dairy products": "dairy",
    "eggs": "egg", "wheat": "gluten", "peanuts": "peanut", "groundnut": "peanut",
    "groundnuts": "peanut", "shellfish": "shellfish", "shrimp": "shellfish",
    "prawn": "shellfish", "prawns": "shellfish", "crab": "shellfish",
    "soya": "soy", "soybean": "soy", "soybeans": "soy", "tree nuts": "tree_nut",
    "tree nut": "tree_nut", "almond": "tree_nut", "almonds": "tree_nut",
    "cashew": "tree_nut", "cashews": "tree_nut", "walnut": "tree_nut", "walnuts": "tree_nut",
    "pistachio": "tree_nut", "pistachios": "tree_nut", "hazelnut": "tree_nut", "hazelnuts": "tree_nut",
}


def normalize_allergen(value):
    if not isinstance(value, str):
        return value
    label = " ".join(value.casefold().replace("_", " ").replace("-", " ").split())
    return ALLERGEN_ALIASES.get(label, label)


Allergen = Annotated[
    AllergenLabel,
    BeforeValidator(normalize_allergen),
]
AllergenList = Annotated[list[Allergen], Field(max_length=32)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Address = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
Cuisines = Annotated[list[Name], Field(max_length=20)]
Latitude = Annotated[float, Field(strict=True, ge=-90, le=90)]
Longitude = Annotated[float, Field(strict=True, ge=-180, le=180)]
Spice = Annotated[int, Field(strict=True, ge=0, le=5)]
Budget = Annotated[Decimal, Field(ge=0, le=Decimal("92233720368547758.07"), decimal_places=2)]
Password = Annotated[SecretStr, Field(min_length=8, max_length=128)]
LoginPassword = Annotated[SecretStr, Field(min_length=1, max_length=128)]


def budget_to_paise(budget: Decimal | None) -> int | None:
    if budget is None:
        return None
    numerator, denominator = budget.as_integer_ratio()
    return numerator * 100 // denominator


class RequestModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class EvalTokenRequest(RequestModel):
    diet: Diet
    allergens: AllergenList
    city: Name
    budget: Budget | None = None

    @field_validator("allergens")
    @classmethod
    def unique_allergens(cls, value):
        return sorted(set(value))


class SignupRequest(EvalTokenRequest):
    name: Name
    email: EmailStr
    password: Password
    address: Address
    lat: Latitude | None = None
    lng: Longitude | None = None
    favorite_cuisines: Cuisines = Field(default_factory=list)
    preferred_spice: Spice | None = None

    @model_validator(mode="after")
    def validate_coordinates(self):
        if (self.lat is None) != (self.lng is None):
            raise ValueError("lat and lng must be supplied together")
        return self


class LoginRequest(RequestModel):
    email: EmailStr
    password: LoginPassword


class ProfileChanges(RequestModel):
    city: Name | None = None
    address: Address | None = None
    lat: Latitude | None = None
    lng: Longitude | None = None
    diet: Diet | None = None
    allergens: AllergenList | None = None
    budget: Budget | None = None
    favorite_cuisines: Cuisines | None = None
    preferred_spice: Spice | None = None
    expected_version: Annotated[int, Field(strict=True, ge=0)] | None = None

    @model_validator(mode="after")
    def validate_patch(self):
        fields = self.model_fields_set
        for name in ("city", "diet", "allergens", "favorite_cuisines"):
            if name in fields and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        if ("lat" in fields) != ("lng" in fields) or (self.lat is None) != (self.lng is None):
            raise ValueError("lat and lng must be supplied together, or both be null")
        if self.allergens is not None:
            self.allergens = sorted(set(self.allergens))
        return self


class ProfilePatch(ProfileChanges):
    current_password: LoginPassword | None = None


class ProfileResponse(BaseModel):
    user_id: UUID
    name: str
    email: str | None
    city: str
    address: str | None
    lat: float | None
    lng: float | None
    diet: Diet
    allergens: list[str]
    budget: float | None
    default_budget_paise: int | None
    favorite_cuisines: list[str]
    preferred_spice: int | None
    version: int
    updated_at: datetime


class TokenResponse(BaseModel):
    token: str


class AuthResponse(TokenResponse):
    profile: ProfileResponse
