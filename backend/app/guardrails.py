from dataclasses import dataclass
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from app.models import Dish, Restaurant, UserProfile
from app.schemas.auth import ALLERGEN_LABELS, AllergenList, Diet, normalize_allergen

DIET_RANK = {"jain": 0, "veg": 1, "eggetarian": 2, "nonveg": 3}
VEG_TYPES = {"veg", "egg", "nonveg"}
MAX_PAISE = 2**63 - 1


class ActiveConstraints(BaseModel):
    """Only explicit cart constraints; saved profile values are applied at use time."""

    model_config = ConfigDict(extra="forbid", frozen=True)
    diet: Diet | None = None
    allergens: AllergenList = Field(default_factory=list)
    budget_paise: Annotated[int, Field(strict=True, ge=0, le=MAX_PAISE)] | None = None
    budget_override_paise: Annotated[int, Field(strict=True, ge=0, le=MAX_PAISE)] | None = None
    budget_override_profile_version: Annotated[int, Field(strict=True, ge=0)] | None = None
    max_price_paise: Annotated[int, Field(strict=True, ge=0, le=MAX_PAISE)] | None = None
    max_eta: Annotated[int, Field(strict=True, ge=0)] | None = None
    spice_min: Annotated[int, Field(strict=True, ge=0, le=5)] | None = None

    @model_validator(mode="after")
    def validate_override(self):
        if (self.budget_override_paise is None) != (self.budget_override_profile_version is None):
            raise ValueError("Budget override must be bound to a profile version")
        return self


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
    override = existing.budget_override_paise
    override_version = existing.budget_override_profile_version
    if requested.budget_override_paise is not None:
        override = requested.budget_override_paise
        override_version = requested.budget_override_profile_version
    return ActiveConstraints(
        diet=min(diets, key=DIET_RANK.__getitem__) if diets else None,
        allergens=sorted(set(existing.allergens) | set(requested.allergens)),
        budget_paise=minimum(existing.budget_paise, requested.budget_paise),
        budget_override_paise=override,
        budget_override_profile_version=override_version,
        max_price_paise=minimum(existing.max_price_paise, requested.max_price_paise),
        max_eta=minimum(existing.max_eta, requested.max_eta),
        spice_min=max(spices, default=None),
    )


@dataclass(frozen=True)
class SafetyConstraints:
    diet: Diet
    allergens: tuple[str, ...]
    max_price_paise: int | None


def canonical_allergens(labels: list[str]) -> list[str] | None:
    if not isinstance(labels, list) or not all(isinstance(label, str) for label in labels):
        return None
    normalized = {normalize_allergen(label) for label in labels}
    if not normalized.issubset(ALLERGEN_LABELS):
        return None
    return sorted(normalized)


def effective_budget(profile: UserProfile, active: ActiveConstraints) -> int | None:
    default = profile.default_budget_paise
    if active.budget_override_paise is not None and active.budget_override_profile_version == profile.version:
        default = active.budget_override_paise
    # A stale override can still limit spend, but cannot relax the current profile.
    return minimum(default, active.budget_override_paise, active.budget_paise)


def resolve_safety(profile: UserProfile, active: ActiveConstraints) -> SafetyConstraints:
    profile_allergens = canonical_allergens(profile.allergens)
    if profile.diet not in DIET_RANK or profile_allergens is None:
        raise ValueError("Profile contains unsupported dietary or allergen metadata")
    requested_allergens = canonical_allergens(active.allergens)
    if requested_allergens is None:
        raise ValueError("Request contains unsupported allergen metadata")
    diet = min(profile.diet, active.diet or profile.diet, key=DIET_RANK.__getitem__)
    allergens = tuple(sorted(set(profile_allergens) | set(requested_allergens)))
    return SafetyConstraints(
        diet=diet, allergens=allergens, max_price_paise=minimum(effective_budget(profile, active), active.max_price_paise)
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
    allergens = canonical_allergens(dish.allergens)
    if allergens is None or set(allergens).intersection(constraints.allergens):
        return "ALLERGEN_VIOLATION"
    if constraints.max_price_paise is not None and dish.price_paise > constraints.max_price_paise:
        return "BUDGET_EXCEEDED"
    return None
