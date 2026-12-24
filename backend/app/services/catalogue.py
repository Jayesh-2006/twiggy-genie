import re
from dataclasses import dataclass
from math import asin, ceil, cos, radians, sin, sqrt

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import api_error
from app.guardrails import (
    ActiveConstraints, SafetyConstraints, canonical_allergens, dish_safety_error, merge_active_constraints,
    parse_active_constraints, resolve_safety,
)
from app.models import Cart, Dish, Restaurant, UserProfile
from app.schemas.auth import budget_to_paise
from app.schemas.catalogue import (
    CatalogueFilters, DishSummary, EtaBasis, MenuFilters, MenuResponse,
    RestaurantMatch, RestaurantSummary, SearchFilters, SearchResponse,
)
from app.services.preferences import get_preferences

EARTH_RADIUS_KM = 6371.0088
DISH_PREVIEW_LIMIT = 3


@dataclass(frozen=True)
class Origin:
    lat: float
    lng: float
    basis: EtaBasis


async def delivery_origin(session: AsyncSession, profile: UserProfile, city: str) -> Origin:
    if profile.city.casefold() == city.casefold() and profile.lat is not None and profile.lng is not None:
        return Origin(profile.lat, profile.lng, "profile_coordinates")
    return await city_origin(session, city)


async def city_origin(session: AsyncSession, city: str) -> Origin:
    lat, lng = (await session.execute(
        select(func.avg(Restaurant.lat), func.avg(Restaurant.lng))
        .where(func.lower(Restaurant.city) == city.lower())
    )).one()
    if lat is None or lng is None:
        raise api_error(422, "ETA_LOCATION_UNAVAILABLE", "No catalogue coordinates for the requested city")
    return Origin(lat, lng, "city_centroid")


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    latitude_delta = radians(lat2 - lat1)
    longitude_delta = radians(lng2 - lng1)
    a = sin(latitude_delta / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(longitude_delta / 2) ** 2
    return 2 * EARTH_RADIUS_KM * asin(sqrt(min(1.0, max(0.0, a))))


def estimate_eta_minutes(prep_minutes: int, distance_km: float) -> int:
    return ceil(prep_minutes + 1.3 * distance_km / 20 * 60 + 2)


def normalized(value: str) -> str:
    return " ".join(value.casefold().split())


def query_relevance(query: str | None, restaurant: Restaurant, dish: Dish) -> tuple[bool, float] | None:
    if query is None:
        return False, 1.0
    name = normalized(dish.name)
    if query == name:
        return True, 1.0
    if query in name:
        return False, 0.90
    if all(term in name for term in query.split()):
        return False, 0.75
    restaurant_name, cuisine = normalized(restaurant.name), normalized(restaurant.cuisine)
    if query == restaurant_name or query == cuisine:
        return False, 0.85
    if query in restaurant_name or query in cuisine:
        return False, 0.60
    # Treat catalogue text purely as keywords, with no authority over dish eligibility.
    terms = set(re.findall(r"[^\W_]+", query))
    if terms and terms.issubset(re.findall(r"[^\W_]+", (restaurant.description or "").casefold())):
        return False, 0.35
    return None


def preference_score(profile: UserProfile, restaurant: Restaurant, dish: Dish, learned: dict | None = None) -> float:
    scores = []
    if profile.favorite_cuisines:
        favorites = {normalized(cuisine) for cuisine in profile.favorite_cuisines}
        scores.append(float(normalized(restaurant.cuisine) in favorites))
    if profile.preferred_spice is not None:
        scores.append(1 - abs(profile.preferred_spice - dish.spice_level) / 5)
    if learned:
        for field, key, value in (("favorite_cuisines", "cuisine", restaurant.cuisine),
                                  ("favorite_restaurants", "restaurant_id", restaurant.id),
                                  ("favorite_dishes", "dish_id", dish.id)):
            if field == "favorite_cuisines" and profile.favorite_cuisines:
                continue
            if entries := learned.get(field):
                scores.append(next((entry["score"] for entry in entries if entry[key] == value), 0.0))
        if profile.preferred_spice is None and learned.get("preferred_spice") is not None:
            scores.append(1 - abs(learned["preferred_spice"] - dish.spice_level) / 5)
    return sum(scores) / len(scores) if scores else 0.5


def restaurant_matches(restaurant: Restaurant, filters: CatalogueFilters) -> bool:
    return (
        restaurant.is_open
        and (filters.city is None or normalized(restaurant.city) == normalized(filters.city))
        and (filters.cuisine is None or normalized(restaurant.cuisine) == normalized(filters.cuisine))
        and (filters.min_rating is None or restaurant.rating >= filters.min_rating)
    )


@dataclass(frozen=True)
class RankedDish:
    dish: DishSummary
    exact: bool
    score: float

    @property
    def sort_key(self) -> tuple[bool, float, str]:
        return not self.exact, -self.score, self.dish.id


def rank_menu(
    restaurant: Restaurant, dishes: list[Dish], profile: UserProfile,
    filters: CatalogueFilters, constraints: SafetyConstraints, distance_km: float, learned: dict | None = None,
) -> list[RankedDish]:
    if not restaurant_matches(restaurant, filters):
        return []
    query = normalized(filters.query) if filters.query is not None else None
    ranked = []
    for dish in dishes:
        if dish_safety_error(dish, restaurant, constraints) is not None:
            continue
        if filters.spice_min is not None and dish.spice_level < filters.spice_min:
            continue
        eta = estimate_eta_minutes(dish.prep_minutes, distance_km)
        if filters.max_eta is not None and eta > filters.max_eta:
            continue
        relevance = query_relevance(query, restaurant, dish)
        if relevance is None:
            continue
        exact, relevance_score = relevance
        score = (
            0.40 * relevance_score
            + 0.20 * (restaurant.rating + dish.rating) / 10
            + 0.15 / (1 + eta / 30)
            + 0.15 / (1 + dish.price_paise / 30000)
            + 0.10 * preference_score(profile, restaurant, dish, learned)
        )
        summary = DishSummary(
            id=dish.id, restaurant_id=restaurant.id, name=dish.name, veg_type=dish.veg_type,
            jain_friendly=dish.jain_friendly, spice_level=dish.spice_level, allergens=canonical_allergens(dish.allergens),
            price_paise=dish.price_paise, price=dish.price_paise / 100, prep_minutes=dish.prep_minutes,
            rating=dish.rating, eta_minutes=eta,
        )
        ranked.append(RankedDish(summary, exact, score))
    return sorted(ranked, key=lambda result: result.sort_key)


def restaurant_summary(restaurant: Restaurant, origin: Origin, distance_km: float) -> RestaurantSummary:
    return RestaurantSummary(
        id=restaurant.id, name=restaurant.name, city=restaurant.city, cuisine=restaurant.cuisine,
        rating=restaurant.rating, is_open=restaurant.is_open, open_hours=restaurant.open_hours,
        price_band=restaurant.price_band, distance_km=round(distance_km, 2), eta_basis=origin.basis,
    )


async def catalogue_context(
    session: AsyncSession, profile: UserProfile, filters: CatalogueFilters,
) -> tuple[CatalogueFilters, SafetyConstraints]:
    stored = await session.scalar(select(Cart.active_constraints).where(Cart.user_id == profile.user_id))
    try:
        active = parse_active_constraints(stored if stored is not None else {})
        requested = ActiveConstraints(
            diet=filters.diet, allergens=filters.allergens, max_price_paise=budget_to_paise(filters.max_price),
            budget_paise=budget_to_paise(filters.budget),
            budget_override_paise=budget_to_paise(filters.budget_override),
            budget_override_profile_version=profile.version if filters.budget_override is not None else None,
            max_eta=filters.max_eta, spice_min=filters.spice_min,
        )
        merged = merge_active_constraints(active, requested)
        safety = resolve_safety(profile, merged)
    except ValueError as exc:
        raise api_error(422, "INVALID_SAFETY_METADATA", str(exc)) from None
    return filters.model_copy(update={"max_eta": merged.max_eta, "spice_min": merged.spice_min}), safety


async def search_restaurants(session: AsyncSession, profile: UserProfile, filters: SearchFilters) -> SearchResponse:
    learned = (await get_preferences(session, profile.user_id)).learned_preferences
    filters, constraints = await catalogue_context(session, profile, filters)
    city = filters.city or profile.city
    rows = (await session.execute(
        select(Restaurant, Dish).join(Dish, Dish.restaurant_id == Restaurant.id)
        .where(func.lower(Restaurant.city) == city.lower(), Restaurant.is_open.is_(True))
    )).all()
    if not rows:
        return SearchResponse(city=city, constraints=constraints, restaurants=[], total=0, limit=filters.limit, offset=filters.offset)

    origin = await delivery_origin(session, profile, rows[0][0].city)
    grouped: dict[str, tuple[Restaurant, list[Dish]]] = {}
    for restaurant, dish in rows:
        grouped.setdefault(restaurant.id, (restaurant, []))[1].append(dish)

    matches = []
    for restaurant, dishes in grouped.values():
        distance = haversine_km(origin.lat, origin.lng, restaurant.lat, restaurant.lng)
        ranked = rank_menu(restaurant, dishes, profile, filters, constraints, distance, learned)
        if not ranked:
            continue
        summary = restaurant_summary(restaurant, origin, distance)
        match = RestaurantMatch(
            **summary.model_dump(), dishes=[item.dish for item in ranked[:DISH_PREVIEW_LIMIT]],
            eligible_dish_count=len(ranked),
        )
        matches.append((ranked[0].sort_key, match))
    matches.sort(key=lambda entry: (entry[0], entry[1].id))
    return SearchResponse(
        city=rows[0][0].city, constraints=constraints,
        restaurants=[match for _, match in matches[filters.offset:filters.offset + filters.limit]],
        total=len(matches), limit=filters.limit, offset=filters.offset,
    )


async def get_menu(
    session: AsyncSession, profile: UserProfile, restaurant_id: str, filters: MenuFilters,
) -> MenuResponse:
    learned = (await get_preferences(session, profile.user_id)).learned_preferences
    filters, constraints = await catalogue_context(session, profile, filters)
    restaurant = await session.get(Restaurant, restaurant_id)
    if restaurant is None:
        raise api_error(404, "RESTAURANT_NOT_FOUND", "Restaurant not found")
    origin = await delivery_origin(session, profile, restaurant.city)
    distance = haversine_km(origin.lat, origin.lng, restaurant.lat, restaurant.lng)
    dishes = (await session.scalars(select(Dish).where(Dish.restaurant_id == restaurant.id))).all()
    ranked = rank_menu(restaurant, list(dishes), profile, filters, constraints, distance, learned)
    return MenuResponse(
        restaurant=restaurant_summary(restaurant, origin, distance), constraints=constraints,
        dishes=[item.dish for item in ranked[filters.offset:filters.offset + filters.limit]],
        total=len(ranked), limit=filters.limit, offset=filters.offset,
    )
