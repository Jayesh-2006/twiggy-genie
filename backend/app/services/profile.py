from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import Identity, api_error, verify_password
from app.guardrails import DIET_RANK
from app.models import UserPreference, UserProfile
from app.schemas.auth import ProfileChanges, ProfilePatch, ProfileResponse, budget_to_paise
from app.schemas.cart import CartResponse
from app.schemas.profile import PreferencesResponse
from app.services.cart import invalidate_cart_previews, load_cart, summarize_cart


def safe_profile(identity: Identity) -> ProfileResponse:
    user, profile = identity.user, identity.profile
    return ProfileResponse(
        user_id=user.id, name=user.name, email=user.email, city=profile.city,
        address=profile.address, lat=profile.lat, lng=profile.lng, diet=profile.diet,
        allergens=profile.allergens, budget=None if profile.default_budget_paise is None else profile.default_budget_paise / 100,
        default_budget_paise=profile.default_budget_paise, favorite_cuisines=profile.favorite_cuisines,
        preferred_spice=profile.preferred_spice, version=profile.version, updated_at=profile.updated_at,
    )


async def get_preferences(session: AsyncSession, user_id: UUID) -> PreferencesResponse:
    preferences = await session.get(UserPreference, user_id)
    if preferences is None:
        raise api_error(404, "PREFERENCES_NOT_FOUND", "Preferences not found")
    return PreferencesResponse(learning_enabled=preferences.learning_enabled,
                               learned_preferences=preferences.learned_preferences if preferences.learning_enabled else {},
                               orders_analyzed=preferences.orders_analyzed, reset_at=preferences.reset_at,
                               updated_at=preferences.updated_at)


def relaxes_constraints(profile: UserProfile, changes: dict) -> bool:
    if "diet" in changes and DIET_RANK[changes["diet"]] > DIET_RANK[profile.diet]:
        return True
    if "allergens" in changes and not set(profile.allergens).issubset(changes["allergens"]):
        return True
    if "default_budget_paise" in changes and profile.default_budget_paise is not None:
        new_budget = changes["default_budget_paise"]
        return new_budget is None or new_budget > profile.default_budget_paise
    return False


async def update_profile(session: AsyncSession, identity: Identity, form: ProfileChanges) -> tuple[UserProfile, CartResponse]:
    try:
        state = await load_cart(session, identity.user.id, write=True)
        profile = state.profile
        if form.expected_version is not None and form.expected_version != profile.version:
            raise api_error(409, "PROFILE_VERSION_CONFLICT", "Profile changed; fetch the current version")

        changes = form.model_dump(exclude_unset=True, exclude={"expected_version", "current_password"})
        if "budget" in changes:
            changes["default_budget_paise"] = budget_to_paise(changes.pop("budget"))
        if "lat" not in changes and any(field in changes and changes[field] != getattr(profile, field) for field in ("city", "address")):
            # Old coordinates no longer describe a changed delivery address.
            changes.update(lat=None, lng=None)
        changes = {field: value for field, value in changes.items() if value != getattr(profile, field)}
        if relaxes_constraints(profile, changes):
            if not isinstance(form, ProfilePatch):
                raise api_error(403, "PROFILE_RELAXATION_REQUIRES_PASSWORD", "Use authenticated profile settings to authorize this relaxation")
            if form.current_password is None or identity.user.password_hash is None:
                raise api_error(403, "PROFILE_RELAXATION_REQUIRES_PASSWORD", "Confirm the relaxation with your account password")
            if not await verify_password(identity.user.password_hash, form.current_password):
                raise api_error(403, "PROFILE_RELAXATION_REQUIRES_PASSWORD", "Account password confirmation failed")

        if changes:
            for field, value in changes.items():
                setattr(profile, field, value)
            profile.version += 1
            profile.updated_at = datetime.now(timezone.utc)

        # Validate using the new profile, while retaining any incompatible items for correction.
        cart = await summarize_cart(session, state, state.lines, state.active, state.cart.restaurant_id, state.cart.version)
        if changes:
            await invalidate_cart_previews(session, state.cart, profile.updated_at)
        await session.commit()
        return profile, cart
    except Exception:
        await session.rollback()
        raise
