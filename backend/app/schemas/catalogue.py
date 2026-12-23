from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.guardrails import SafetyConstraints
from app.schemas.auth import AllergenList, Budget, Diet, Name, RequestModel

EtaBasis = Literal["profile_coordinates", "city_centroid"]


class CatalogueFilters(RequestModel):
    city: Name | None = None
    cuisine: Name | None = None
    query: Name | None = None
    diet: Diet | None = None
    allergens: AllergenList = Field(default_factory=list, description="Additional allergens to exclude, never allergens contained in a dish. Saved exclusions apply automatically.")
    max_price: Budget | None = None
    budget: Budget | None = Field(default=None, description="Hard request budget in INR; catalogue filtering applies it per dish.")
    budget_override: Budget | None = Field(
        default=None, description="Replace the saved default for this search in INR only when explicitly requested by the user; hard request caps still apply."
    )
    min_rating: Annotated[float, Field(ge=0, le=5)] | None = None
    max_eta: Annotated[int, Field(ge=0)] | None = None
    spice_min: Annotated[int, Field(ge=0, le=5)] | None = None
    offset: Annotated[int, Field(ge=0)] = 0


class SearchFilters(CatalogueFilters):
    limit: Annotated[int, Field(ge=1, le=50)] = 10


class MenuFilters(CatalogueFilters):
    limit: Annotated[int, Field(ge=1, le=100)] = 25


class DishSummary(BaseModel):
    id: str
    restaurant_id: str
    name: str
    veg_type: str
    jain_friendly: bool
    spice_level: int
    allergens: list[str]
    price_paise: int
    price: float
    prep_minutes: int
    rating: float
    eta_minutes: int


class RestaurantSummary(BaseModel):
    id: str
    name: str
    city: str
    cuisine: str
    rating: float
    is_open: bool
    open_hours: str
    price_band: int
    distance_km: float
    eta_basis: EtaBasis


class RestaurantMatch(RestaurantSummary):
    dishes: list[DishSummary]
    eligible_dish_count: int


class SearchResponse(BaseModel):
    city: str
    constraints: SafetyConstraints
    restaurants: list[RestaurantMatch]
    total: int
    limit: int
    offset: int


class MenuResponse(BaseModel):
    restaurant: RestaurantSummary
    constraints: SafetyConstraints
    dishes: list[DishSummary]
    total: int
    limit: int
    offset: int
