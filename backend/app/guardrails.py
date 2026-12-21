from dataclasses import dataclass
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.models import Dish, Restaurant, UserProfile
from app.schemas.auth import ALLERGEN_LABELS, AllergenList, Diet

DIET_RANK = {"jain": 0, "veg": 1, "eggetarian": 2, "nonveg": 3}
VEG_TYPES = {"veg", "egg", "nonveg"}
MAX_PAISE = 2**63 - 1


class ActiveConstraints(BaseModel):
    """Only explicit cart constraints; saved profile values are applied at use time."""

    model_config = ConfigDict(extra="forbid", frozen=True)
    diet: Diet | None = None
    allergens: AllergenList = Field(default_factory=list)
    budget_paise: Annotated[int, Field(strict=True, ge=0, le=MAX_PAISE)] | None = None
    max_price_paise: Annotated[int, Field(strict=True, ge=0, le=MAX_PAISE)] | None = None
    max_eta: Annotated[int, Field(strict=True, ge=0)] | None = None
    spice_min: Annotated[int, Field(strict=True, ge=0, le=5)] | None = None


def minimum(*values: int | None) -> int | None:
    return min((value for value in values if value is not None), default=None)


def parse_active_constraints(value: dict) -> ActiveConstraints:
    try:
        return ActiveConstraints.model_validate(value)
    except ValidationError:
        raise ValueError("Stored cart constraints are invalid") from None


def merge_active_constraints(existing: ActiveConstraints, requested: ActiveConstraints) -> ActiveConstraints:
    diets = [diet for diet in (existing.diet, requested.diet) if diet is not None]
    spices = [spice for spice in (existing.spice_min, requested.spice_min) if spice is not None]
    return ActiveConstraints(
        diet=min(diets, key=DIET_RANK.__getitem__) if diets else None,
        allergens=sorted(set(existing.allergens) | set(requested.allergens)),
        budget_paise=minimum(existing.budget_paise, requested.budget_paise),
        max_price_paise=minimum(existing.max_price_paise, requested.max_price_paise),
        max_eta=minimum(existing.max_eta, requested.max_eta),
        spice_min=max(spices, default=None),
    )


@dataclass(frozen=True)
class SafetyConstraints:
    diet: Diet
    allergens: tuple[str, ...]
    max_price_paise: int | None


def valid_allergen_metadata(labels: list[str]) -> bool:
    return isinstance(labels, list) and all(isinstance(label, str) and label in ALLERGEN_LABELS for label in labels)


def resolve_safety(
    profile: UserProfile, requested_diet: Diet | None, requested_allergens: list[str],
    request_price_paise: int | None,
) -> SafetyConstraints:
    if profile.diet not in DIET_RANK or not valid_allergen_metadata(profile.allergens):
        raise ValueError("Profile contains unsupported dietary or allergen metadata")
    if not valid_allergen_metadata(requested_allergens):
        raise ValueError("Request contains unsupported allergen metadata")
    diet = min(profile.diet, requested_diet or profile.diet, key=DIET_RANK.__getitem__)
    allergens = tuple(sorted(set(profile.allergens) | set(requested_allergens)))
    return SafetyConstraints(
        diet=diet, allergens=allergens, max_price_paise=minimum(profile.default_budget_paise, request_price_paise)
    )


def dish_safety_error(dish: Dish, restaurant: Restaurant, constraints: SafetyConstraints) -> str | None:
    if not restaurant.is_open:
        return "RESTAURANT_CLOSED"
    if dish.veg_type not in VEG_TYPES or not isinstance(dish.jain_friendly, bool) or (dish.jain_friendly and dish.veg_type != "veg"):
        return "DIET_VIOLATION"
    if constraints.diet == "jain" and (dish.veg_type != "veg" or not dish.jain_friendly):
        return "DIET_VIOLATION"
    if constraints.diet == "veg" and dish.veg_type != "veg":
        return "DIET_VIOLATION"
    if constraints.diet == "eggetarian" and dish.veg_type == "nonveg":
        return "DIET_VIOLATION"
    if not valid_allergen_metadata(dish.allergens) or set(dish.allergens).intersection(constraints.allergens):
        return "ALLERGEN_VIOLATION"
    if constraints.max_price_paise is not None and dish.price_paise > constraints.max_price_paise:
        return "BUDGET_EXCEEDED"
    return None
