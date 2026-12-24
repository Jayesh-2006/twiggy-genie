from dataclasses import dataclass
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import api_error, unauthorized
from app.guardrails import (
    MAX_PAISE, ActiveConstraints, dish_safety_error, effective_budget, merge_active_constraints,
    parse_active_constraints, resolve_safety,
)
from app.models import Cart, CartItem, Dish, OrderPreview, Restaurant, UserProfile
from app.schemas.cart import (
    MAX_QUANTITY, AddCartItem, CartBudgetRequest, CartConstraintRequest, CartItemResponse, CartResponse,
    CartRestaurant, CartViolation, ReplaceCart, SetCartItem, SwapCartItem,
)
from app.services.catalogue import delivery_origin, estimate_eta_minutes, haversine_km
from app.schemas.auth import budget_to_paise


@dataclass(frozen=True)
class CartLine:
    dish: Dish
    restaurant: Restaurant
    quantity: int


@dataclass
class CartState:
    profile: UserProfile
    cart: Cart
    lines: dict[str, CartLine]
    active: ActiveConstraints


async def load_cart(session: AsyncSession, user_id: UUID, *, write: bool) -> CartState:
    # Profile, then cart: serialize cart writes with profile edits as well as other cart writes.
    profile = (await session.execute(
        select(UserProfile).where(UserProfile.user_id == user_id)
        .with_for_update(read=not write).execution_options(populate_existing=True)
    )).scalar_one_or_none()
    if profile is None:
        raise unauthorized()
    cart = (await session.execute(
        select(Cart).where(Cart.user_id == user_id)
        .with_for_update(read=not write).execution_options(populate_existing=True)
    )).scalar_one_or_none()
    if cart is None:
        raise api_error(409, "CART_NOT_FOUND", "No cart is provisioned for this account")
    try:
        active = parse_active_constraints(cart.active_constraints)
    except ValueError as exc:
        raise api_error(422, "INVALID_SAFETY_METADATA", str(exc)) from None
    statement = (
        select(CartItem.quantity, Dish, Restaurant).select_from(CartItem)
        .join(Dish, Dish.id == CartItem.dish_id).join(Restaurant, Restaurant.id == Dish.restaurant_id)
        .where(CartItem.cart_id == cart.id).order_by(Dish.id)
    )
    if write:
        # Keep current prices and availability stable through the write transaction.
        statement = statement.with_for_update(read=True, of=[Dish, Restaurant])
    rows = (await session.execute(statement)).all()
    lines = {dish.id: CartLine(dish, restaurant, quantity) for quantity, dish, restaurant in rows}
    return CartState(profile, cart, lines, active)


async def load_dish(session: AsyncSession, dish_id: str) -> CartLine:
    row = (await session.execute(
        select(Dish, Restaurant).join(Restaurant, Restaurant.id == Dish.restaurant_id)
        .where(Dish.id == dish_id).with_for_update(read=True, of=[Dish, Restaurant])
    )).one_or_none()
    if row is None:
        raise api_error(404, "DISH_NOT_FOUND", "Dish not found")
    return CartLine(row[0], row[1], 0)


DISH_ERROR_MESSAGES = {
    "DIET_VIOLATION": "Dish is incompatible with the effective diet",
    "ALLERGEN_VIOLATION": "Dish contains an excluded allergen or unsupported allergen metadata",
    "BUDGET_EXCEEDED": "Dish exceeds the effective per-item price cap",
}


async def summarize_cart(
    session: AsyncSession, state: CartState, lines: dict[str, CartLine],
    active: ActiveConstraints, restaurant_id: str | None, version: int,
) -> CartResponse:
    profile = state.profile
    try:
        safety = resolve_safety(profile, active)
    except ValueError as exc:
        raise api_error(422, "INVALID_SAFETY_METADATA", str(exc)) from None
    budget = effective_budget(profile, active)
    constraints = ActiveConstraints(
        diet=safety.diet, allergens=list(safety.allergens), budget_paise=budget,
        max_price_paise=safety.max_price_paise, max_eta=active.max_eta, spice_min=active.spice_min,
    )
    items = []
    violations = []
    for dish_id, line in sorted(lines.items()):
        dish = line.dish
        items.append(CartItemResponse(
            dish_id=dish_id, name=dish.name, quantity=line.quantity, unit_price_paise=dish.price_paise,
            line_total_paise=dish.price_paise * line.quantity,
        ))
        error = dish_safety_error(dish, line.restaurant, safety)
        if error and error != "RESTAURANT_CLOSED":
            violations.append(CartViolation(code=error, message=DISH_ERROR_MESSAGES[error], dish_id=dish_id))
        if active.spice_min is not None and dish.spice_level < active.spice_min:
            violations.append(CartViolation(code="SPICE_VIOLATION", message="Dish is below the requested spice level", dish_id=dish_id))

    total = sum(item.line_total_paise for item in items)
    if total > MAX_PAISE or (budget is not None and total > budget):
        violations.append(CartViolation(code="BUDGET_EXCEEDED", message=(f"Cart total ₹{total // 100:,}.{total % 100:02d} exceeds the allowed budget ₹{budget // 100:,}.{budget % 100:02d}" if budget is not None else "Cart total exceeds the supported amount")))

    restaurant = None
    eta_minutes = None
    eta_basis = None
    distance_km = None
    restaurant_ids = {line.restaurant.id for line in lines.values()}
    expected_ids = {restaurant_id} if restaurant_id is not None else set()
    if restaurant_ids != expected_ids:
        violations.append(CartViolation(code="CART_RESTAURANT_CONFLICT", message="Cart must contain dishes from one restaurant"))
    elif lines:
        entity = next(iter(lines.values())).restaurant
        restaurant = CartRestaurant(id=entity.id, name=entity.name, city=entity.city, is_open=entity.is_open)
        same_city = entity.city.casefold() == profile.city.casefold()
        if not same_city:
            violations.append(CartViolation(code="DELIVERY_CITY_MISMATCH", message="Restaurant is outside the saved delivery city"))
        if not entity.is_open:
            violations.append(CartViolation(code="RESTAURANT_CLOSED", message="Restaurant is closed"))
        if same_city and entity.is_open:
            origin = await delivery_origin(session, profile, entity.city)
            distance = haversine_km(origin.lat, origin.lng, entity.lat, entity.lng)
            eta_minutes = estimate_eta_minutes(max(line.dish.prep_minutes for line in lines.values()), distance)
            eta_basis = origin.basis
            distance_km = round(distance, 2)
            if active.max_eta is not None and eta_minutes > active.max_eta:
                violations.append(CartViolation(code="ETA_EXCEEDED", message="Cart ETA exceeds the requested maximum"))
    return CartResponse(
        id=state.cart.id, version=version, profile_version=profile.version,
        restaurant_id=restaurant_id, restaurant=restaurant, items=items,
        total_paise=total, total=total / 100, eta_minutes=eta_minutes,
        eta_basis=eta_basis, distance_km=distance_km, constraints=constraints,
        active_constraints=active, is_valid=not violations, violations=violations,
    )


async def view_cart(session: AsyncSession, user_id: UUID) -> CartResponse:
    try:
        state = await load_cart(session, user_id, write=False)
        return await summarize_cart(
            session, state, state.lines, state.active, state.cart.restaurant_id, state.cart.version
        )
    finally:
        # No writes; release the shared locks before returning.
        await session.rollback()


async def invalidate_cart_previews(session: AsyncSession, cart: Cart, now: datetime) -> None:
    # Lock order: profile, cart, catalogue, previews. Terminal previews retain their history.
    await session.execute(
        update(OrderPreview).where(
            OrderPreview.cart_id == cart.id, OrderPreview.user_id == cart.user_id,
            OrderPreview.consumed_at.is_(None), OrderPreview.invalidated_at.is_(None),
        ).values(invalidated_at=now)
    )


async def load_cart_for_edit(session: AsyncSession, user_id: UUID, expected_version: int | None) -> CartState:
    state = await load_cart(session, user_id, write=True)
    if expected_version is not None and expected_version != state.cart.version:
        raise api_error(409, "CART_VERSION_CONFLICT", "Cart changed; fetch the current version", {"current_version": state.cart.version})
    return state


async def finish_cart_edit(
    session: AsyncSession, state: CartState, proposed: dict[str, CartLine],
    active: ActiveConstraints, restaurant_id: str | None, *, repairing: bool = False, budget_edit: bool = False,
) -> CartResponse:
    cart = state.cart
    if not proposed:
        restaurant_id = None
        if not budget_edit:
            active = ActiveConstraints()
    changed = proposed != state.lines or active != state.active or restaurant_id != cart.restaurant_id
    response = await summarize_cart(session, state, proposed, active, restaurant_id, cart.version + int(changed))
    if changed and not response.is_valid and not budget_edit and not (repairing and active == state.active):
        violation = response.violations[0]
        status = 409 if violation.code in ("CART_RESTAURANT_CONFLICT", "RESTAURANT_CLOSED") else 422
        raise api_error(status, violation.code, violation.message, {
            "violations": [item.model_dump() for item in response.violations], "current_version": cart.version,
        })

    if changed:
        removed = state.lines.keys() - proposed.keys()
        if removed:
            await session.execute(delete(CartItem).where(CartItem.cart_id == cart.id, CartItem.dish_id.in_(removed)))
        for dish_id, line in proposed.items():
            previous = state.lines.get(dish_id)
            if previous is None:
                session.add(CartItem(cart_id=cart.id, dish_id=dish_id, quantity=line.quantity))
            elif line.quantity != previous.quantity:
                await session.execute(update(CartItem).where(CartItem.cart_id == cart.id, CartItem.dish_id == dish_id).values(quantity=line.quantity))
        cart.restaurant_id = restaurant_id
        cart.active_constraints = active.model_dump(mode="json", exclude_none=True, exclude_defaults=True)
        cart.version = response.version
        cart.updated_at = datetime.now(timezone.utc)
        await invalidate_cart_previews(session, cart, cart.updated_at)
    await session.commit()
    return response


async def change_cart_item(
    session: AsyncSession, user_id: UUID, dish_id: str, quantity: int,
    expected_version: int | None, requested: CartConstraintRequest | None, *, increment: bool,
) -> CartResponse:
    try:
        state = await load_cart_for_edit(session, user_id, expected_version)
        cart = state.cart
        existing = state.lines.get(dish_id)
        if existing is None and not increment:
            raise api_error(404, "CART_ITEM_NOT_FOUND", "Dish is not in your cart")
        line = existing or await load_dish(session, dish_id)
        new_quantity = line.quantity + quantity if increment else quantity
        if new_quantity > MAX_QUANTITY:
            raise api_error(422, "INVALID_QUANTITY", "Requested quantity is too large")
        if increment and state.lines and cart.restaurant_id != line.restaurant.id:
            raise api_error(409, "CART_RESTAURANT_CONFLICT", "Remove the existing restaurant items before adding another restaurant", {"restaurant_id": cart.restaurant_id})

        proposed = dict(state.lines)
        if new_quantity == 0:
            proposed.pop(dish_id)
        else:
            proposed[dish_id] = CartLine(line.dish, line.restaurant, new_quantity)
        active = merge_active_constraints(state.active, requested.as_active(state.profile.version)) if requested else state.active
        # A removal or decrease must remain possible if a later profile/catalogue change invalidated the cart.
        return await finish_cart_edit(
            session, state, proposed, active, cart.restaurant_id or line.restaurant.id,
            repairing=new_quantity < line.quantity,
        )
    except Exception:
        await session.rollback()
        raise


async def add_to_cart(session: AsyncSession, user_id: UUID, request: AddCartItem) -> CartResponse:
    return await change_cart_item(
        session, user_id, request.dish_id, request.quantity, request.expected_version, request.constraints, increment=True
    )


async def set_cart_item(session: AsyncSession, user_id: UUID, dish_id: str, request: SetCartItem) -> CartResponse:
    return await change_cart_item(
        session, user_id, dish_id, request.quantity, request.expected_version, request.constraints, increment=False
    )


async def remove_cart_item(
    session: AsyncSession, user_id: UUID, dish_id: str, expected_version: int | None = None,
) -> CartResponse:
    return await set_cart_item(session, user_id, dish_id, SetCartItem(quantity=0, expected_version=expected_version))


async def swap_cart_item(session: AsyncSession, user_id: UUID, request: SwapCartItem) -> CartResponse:
    try:
        state = await load_cart_for_edit(session, user_id, request.expected_version)
        old = state.lines.get(request.old_dish_id)
        if old is None:
            raise api_error(404, "CART_ITEM_NOT_FOUND", "Dish is not in your cart")
        new = state.lines.get(request.new_dish_id) or await load_dish(session, request.new_dish_id)
        if new.restaurant.id != state.cart.restaurant_id:
            raise api_error(409, "CART_RESTAURANT_CONFLICT", "Use explicit cart replacement to change restaurants", {"restaurant_id": state.cart.restaurant_id})
        quantity = new.quantity + (request.quantity if request.quantity is not None else old.quantity)
        if quantity > MAX_QUANTITY:
            raise api_error(422, "INVALID_QUANTITY", "Requested quantity is too large")
        proposed = dict(state.lines)
        proposed.pop(request.old_dish_id)
        proposed[request.new_dish_id] = CartLine(new.dish, new.restaurant, quantity)
        active = state.active
        if request.constraints is not None:
            active = merge_active_constraints(active, request.constraints.as_active(state.profile.version))
        return await finish_cart_edit(session, state, proposed, active, state.cart.restaurant_id)
    except Exception:
        await session.rollback()
        raise


async def clear_cart(session: AsyncSession, user_id: UUID, expected_version: int | None = None) -> CartResponse:
    try:
        state = await load_cart_for_edit(session, user_id, expected_version)
        return await finish_cart_edit(session, state, {}, ActiveConstraints(), None)
    except Exception:
        await session.rollback()
        raise


async def set_cart_budget(session: AsyncSession, user_id: UUID, request: CartBudgetRequest) -> CartResponse:
    try:
        state = await load_cart_for_edit(session, user_id, request.expected_version)
        active = state.active.model_copy(update={
            "budget_paise": budget_to_paise(request.budget),
            **({"budget_override_paise": None, "budget_override_profile_version": None} if request.budget is None else {}),
        })
        # Budget-only edits retain all items, even when the new cap makes them invalid.
        return await finish_cart_edit(session, state, state.lines, active,
                                      state.cart.restaurant_id, budget_edit=True)
    except Exception:
        await session.rollback()
        raise


async def replace_cart(session: AsyncSession, user_id: UUID, request: ReplaceCart) -> CartResponse:
    try:
        state = await load_cart_for_edit(session, user_id, request.expected_version)
        proposed = {}
        for item in request.items:
            line = state.lines.get(item.dish_id) or await load_dish(session, item.dish_id)
            proposed[item.dish_id] = CartLine(line.dish, line.restaurant, item.quantity)
        restaurant_id = next(iter(proposed.values())).restaurant.id
        if any(line.restaurant.id != restaurant_id for line in proposed.values()):
            raise api_error(409, "CART_RESTAURANT_CONFLICT", "Replacement must contain dishes from one restaurant")
        active = state.active
        if request.constraints is not None:
            active = merge_active_constraints(active, request.constraints.as_active(state.profile.version))
        return await finish_cart_edit(session, state, proposed, active, restaurant_id)
    except Exception:
        await session.rollback()
        raise
