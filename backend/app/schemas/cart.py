from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints, model_validator

from app.guardrails import ActiveConstraints
from app.schemas.auth import AllergenList, Budget, Diet, RequestModel, budget_to_paise
from app.schemas.catalogue import EtaBasis

MAX_QUANTITY = 100
DishId = Annotated[str, StringConstraints(min_length=1, max_length=5)]
Version = Annotated[int, Field(strict=True, ge=0)]


class CartConstraintRequest(RequestModel):
    diet: Diet | None = Field(default=None, description="Additional whole-cart diet explicitly requested by the user; omit for an ordinary dish selection.")
    allergens: AllergenList = Field(default_factory=list, description="Allergens the user explicitly asks to EXCLUDE. Never copy allergens contained in a dish or returned by catalogue tools.")
    budget: Budget | None = Field(default=None, description="Explicit additional whole-cart budget in INR, not a search price or the selected dish price.")
    budget_override: Budget | None = Field(
        default=None, description="Replace the saved default for this cart in INR only when explicitly requested by the user; hard request caps still apply."
    )
    max_price: Budget | None = Field(default=None, description="Explicit maximum price per unit in INR; omit unless requested.")
    max_eta: Annotated[int, Field(strict=True, ge=0)] | None = Field(default=None, description="Explicit maximum ETA in minutes, not an item's estimated ETA.")
    spice_min: Annotated[int, Field(strict=True, ge=0, le=5)] | None = Field(default=None, description="Explicit minimum spice level; omit unless requested.")

    def as_active(self, profile_version: int) -> ActiveConstraints:
        return ActiveConstraints(
            diet=self.diet, allergens=self.allergens,
            budget_paise=budget_to_paise(self.budget), max_price_paise=budget_to_paise(self.max_price),
            budget_override_paise=budget_to_paise(self.budget_override),
            budget_override_profile_version=profile_version if self.budget_override is not None else None,
            max_eta=self.max_eta, spice_min=self.spice_min,
        )


class AddCartItem(RequestModel):
    dish_id: DishId
    quantity: Annotated[int, Field(strict=True, ge=1, le=MAX_QUANTITY)] = 1
    expected_version: Version | None = None
    constraints: CartConstraintRequest | None = Field(default=None, description="Omit unless the current request includes new explicit cart restrictions. Saved and active restrictions apply automatically.")


class SetCartItem(RequestModel):
    quantity: Annotated[int, Field(strict=True, ge=0, le=MAX_QUANTITY)]
    expected_version: Version | None = None
    constraints: CartConstraintRequest | None = None


class SwapCartItem(RequestModel):
    old_dish_id: DishId
    new_dish_id: DishId
    quantity: Annotated[int, Field(strict=True, ge=1, le=MAX_QUANTITY)] | None = None
    expected_version: Version | None = None
    constraints: CartConstraintRequest | None = None

    @model_validator(mode="after")
    def distinct_dishes(self):
        if self.old_dish_id == self.new_dish_id:
            raise ValueError("Swap requires two different dishes")
        return self


class ReplacementItem(RequestModel):
    dish_id: DishId
    quantity: Annotated[int, Field(strict=True, ge=1, le=MAX_QUANTITY)] = 1


class ReplaceCart(RequestModel):
    items: Annotated[list[ReplacementItem], Field(min_length=1, max_length=100)]
    expected_version: Version
    constraints: CartConstraintRequest | None = None

    @model_validator(mode="after")
    def distinct_dishes(self):
        if len({item.dish_id for item in self.items}) != len(self.items):
            raise ValueError("Replacement dishes must be distinct")
        return self


class CartBudgetRequest(RequestModel):
    budget: Budget | None = Field(description="Temporary whole-cart cap in INR; null removes temporary budget limits and restores the saved profile budget.")
    expected_version: Version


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


class UpdateCartArguments(SetCartItem):
    dish_id: DishId


class ClearCartArguments(RequestModel):
    expected_version: Version | None = None
