from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints

from app.guardrails import ActiveConstraints
from app.schemas.auth import AllergenList, Budget, Diet, RequestModel, budget_to_paise
from app.schemas.catalogue import EtaBasis

MAX_QUANTITY = 2**31 - 1
DishId = Annotated[str, StringConstraints(min_length=1, max_length=5)]
Version = Annotated[int, Field(strict=True, ge=0)]


class CartConstraintRequest(RequestModel):
    diet: Diet | None = None
    allergens: AllergenList = Field(default_factory=list)
    budget: Budget | None = None
    max_price: Budget | None = None
    max_eta: Annotated[int, Field(strict=True, ge=0)] | None = None
    spice_min: Annotated[int, Field(strict=True, ge=0, le=5)] | None = None

    def as_active(self) -> ActiveConstraints:
        return ActiveConstraints(
            diet=self.diet, allergens=self.allergens,
            budget_paise=budget_to_paise(self.budget), max_price_paise=budget_to_paise(self.max_price),
            max_eta=self.max_eta, spice_min=self.spice_min,
        )


class AddCartItem(RequestModel):
    dish_id: DishId
    quantity: Annotated[int, Field(strict=True, ge=1, le=MAX_QUANTITY)] = 1
    expected_version: Version | None = None
    constraints: CartConstraintRequest | None = None


class SetCartItem(RequestModel):
    quantity: Annotated[int, Field(strict=True, ge=0, le=MAX_QUANTITY)]
    expected_version: Version | None = None
    constraints: CartConstraintRequest | None = None


class CartItemResponse(BaseModel):
    dish_id: str
    name: str
    quantity: int
    unit_price_paise: int
    line_total_paise: int


class CartRestaurant(BaseModel):
    id: str
    name: str
    city: str
    is_open: bool


class CartViolation(BaseModel):
    code: str
    message: str
    dish_id: str | None = None


class CartResponse(BaseModel):
    id: UUID
    version: int
    profile_version: int
    restaurant_id: str | None
    restaurant: CartRestaurant | None
    items: list[CartItemResponse]
    total_paise: int
    total: float
    eta_minutes: int | None
    eta_basis: EtaBasis | None
    distance_km: float | None
    constraints: ActiveConstraints
    active_constraints: ActiveConstraints
    is_valid: bool
    violations: list[CartViolation]
