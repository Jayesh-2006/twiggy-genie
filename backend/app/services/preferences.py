"""Learn bounded, advisory preferences from completed orders."""
from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import api_error
from app.models import Order, OrderItem, Restaurant, UserPreference
from app.schemas.profile import PreferencesResponse
from app.services.order_lifecycle import DELIVERY_DELAY, advance_lifecycle

HALF_LIFE_SECONDS = Decimal(30 * 24 * 60 * 60)
TOP_LIMIT = 5


async def lock_preferences(session: AsyncSession, user_id: UUID) -> UserPreference:
    preferences = await session.scalar(select(UserPreference).where(UserPreference.user_id == user_id)
                                       .with_for_update().execution_options(populate_existing=True))
    if preferences is None:
        raise api_error(404, "PREFERENCES_NOT_FOUND", "Preferences not found")
    return preferences


def response(preferences: UserPreference) -> PreferencesResponse:
    return PreferencesResponse(learning_enabled=preferences.learning_enabled,
                               learned_preferences=preferences.learned_preferences if preferences.learning_enabled else {},
                               orders_analyzed=preferences.orders_analyzed if preferences.learning_enabled else 0,
                               reset_at=preferences.reset_at, updated_at=preferences.updated_at)


def clear_memory(preferences: UserPreference, now: datetime) -> None:
    preferences.learned_preferences = {}
    preferences.orders_analyzed = 0
    preferences.reset_at = now
    preferences.updated_at = now


async def top_scores(session: AsyncSession, query) -> list[dict]:
    """Return a stable top list with scores relative to its strongest entry."""
    rows = (await session.execute(query.limit(TOP_LIMIT))).mappings().all()
    if not rows or not rows[0]["weight"]:
        return []
    strongest = rows[0]["weight"]
    return [{**{key: value for key, value in row.items() if key != "weight"},
             "score": round(float(row["weight"] / strongest), 4)} for row in rows]


async def calculate_summary(session: AsyncSession, filters: list) -> dict:
    # Anchor decay at the newest completed purchase. Relative scores remain stable
    # until the eligible cohort changes, while a 30-day-old purchase weighs half as much.
    weight = func.power(Decimal("0.5"), func.extract("epoch", func.max(Order.placed_at).over() - Order.placed_at)
                        / HALF_LIFE_SECONDS).label("weight")
    cohort = select(Order.id, Order.restaurant_id, Order.placed_at, Order.total_paise, weight).where(*filters).cte("delivered_orders")
    group_weight = func.sum(cohort.c.weight).label("weight")
    cuisines = await top_scores(session, select(Restaurant.cuisine, group_weight).select_from(cohort)
                               .join(Restaurant, Restaurant.id == cohort.c.restaurant_id)
                               .group_by(Restaurant.cuisine).order_by(group_weight.desc(), Restaurant.cuisine))
    restaurants = await top_scores(session, select(Restaurant.id.label("restaurant_id"), Restaurant.name, group_weight)
                                  .select_from(cohort).join(Restaurant, Restaurant.id == cohort.c.restaurant_id)
                                  .group_by(Restaurant.id, Restaurant.name).order_by(group_weight.desc(), Restaurant.id))
    dishes = await top_scores(session, select(OrderItem.dish_id, func.max(OrderItem.name).label("name"), group_weight)
                             .select_from(cohort).join(OrderItem, OrderItem.order_id == cohort.c.id)
                             .group_by(OrderItem.dish_id).order_by(group_weight.desc(), OrderItem.dish_id))
    avg_spend = await session.scalar(select(func.round(func.sum(cohort.c.total_paise * cohort.c.weight) / group_weight)))
    unit_weight = cohort.c.weight * OrderItem.quantity
    avg_spice = await session.scalar(select(func.sum(OrderItem.spice_level * unit_weight) / func.sum(unit_weight))
                                     .select_from(cohort).join(OrderItem, OrderItem.order_id == cohort.c.id))
    hour = func.extract("hour", func.timezone("Asia/Kolkata", cohort.c.placed_at))
    period = case((hour < 6, "late_night"), (hour < 11, "morning"), (hour < 16, "lunch"),
                  (hour < 19, "evening"), else_="dinner").label("period")
    periods = await top_scores(session, select(period, group_weight).group_by(period).order_by(group_weight.desc(), period))
    return {"favorite_cuisines": cuisines, "favorite_restaurants": restaurants, "favorite_dishes": dishes,
            "preferred_spice": round(float(avg_spice), 2) if avg_spice is not None else None,
            "average_order_total_paise": int(avg_spend), "usual_order_periods": periods}


async def refresh_preferences(session: AsyncSession, preferences: UserPreference, now: datetime) -> None:
    if not preferences.learning_enabled:
        return
    # Lock due orders in the same order as the history service. Advance them with
    # the shared simulator so learning never guesses delivery from elapsed time.
    filters = [Order.user_id == preferences.user_id, Order.placed_at <= now - DELIVERY_DELAY]
    if preferences.reset_at is not None:
        filters.append(Order.placed_at > preferences.reset_at)
    due = (await session.scalars(select(Order).where(*filters, Order.status.not_in(("CANCELLED", "DELIVERED")))
                                .order_by(Order.placed_at.desc(), Order.id.desc()).with_for_update()
                                .execution_options(populate_existing=True))).all()
    for order in due:
        advance_lifecycle(session, order, now)
    await session.flush()

    filters.append(Order.status == "DELIVERED")
    count = await session.scalar(select(func.count()).select_from(Order).where(*filters)) or 0
    if count == preferences.orders_analyzed and (count == 0 and not preferences.learned_preferences
                                                 or count > 0 and "average_order_total_paise" in preferences.learned_preferences):
        return
    preferences.learned_preferences = await calculate_summary(session, filters) if count else {}
    preferences.orders_analyzed = count
    preferences.updated_at = now


async def get_preferences(session: AsyncSession, user_id: UUID) -> PreferencesResponse:
    try:
        preferences = await lock_preferences(session, user_id)
        await refresh_preferences(session, preferences, datetime.now(timezone.utc))
        result = response(preferences)
        await session.commit()
        return result
    except Exception:
        await session.rollback()
        raise


async def set_learning(session: AsyncSession, user_id: UUID, enabled: bool) -> PreferencesResponse:
    try:
        preferences = await lock_preferences(session, user_id)
        now = datetime.now(timezone.utc)
        if preferences.learning_enabled != enabled:
            preferences.learning_enabled = enabled
            # Disable discards derived data; re-enable starts after that new consent.
            clear_memory(preferences, now)
        else:
            await refresh_preferences(session, preferences, now)
        result = response(preferences)
        await session.commit()
        return result
    except Exception:
        await session.rollback()
        raise


async def reset_preferences(session: AsyncSession, user_id: UUID) -> PreferencesResponse:
    try:
        preferences = await lock_preferences(session, user_id)
        clear_memory(preferences, datetime.now(timezone.utc))
        result = response(preferences)
        await session.commit()
        return result
    except Exception:
        await session.rollback()
        raise
