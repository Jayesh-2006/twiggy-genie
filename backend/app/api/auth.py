from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Request
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import (
    CurrentIdentity, Identity, Session, api_error, hash_password, issue_token, verify_password,
)
from app.guardrails import DIET_RANK
from app.models import Cart, User, UserPreference, UserProfile
from app.schemas.auth import (
    AuthResponse, EvalTokenRequest, LoginRequest, ProfilePatch, ProfileResponse,
    SignupRequest, TokenResponse, budget_to_paise,
)
from app.schemas.common import ApiErrorResponse

router = APIRouter(prefix="/api", tags=["authentication and profile"])


def safe_profile(identity: Identity) -> ProfileResponse:
    user, profile = identity.user, identity.profile
    return ProfileResponse(
        user_id=user.id, name=user.name, email=user.email, city=profile.city,
        address=profile.address, lat=profile.lat, lng=profile.lng, diet=profile.diet,
        allergens=profile.allergens, budget=None if profile.default_budget_paise is None else profile.default_budget_paise / 100,
        default_budget_paise=profile.default_budget_paise, favorite_cuisines=profile.favorite_cuisines,
        preferred_spice=profile.preferred_spice, version=profile.version, updated_at=profile.updated_at,
    )


async def create_identity(
    session: AsyncSession, form: EvalTokenRequest, *,
    name: str, email: str | None = None, password_hash: str | None = None,
) -> Identity:
    user_id = uuid4()
    async with session.begin():
        statement = (
            insert(User).values(id=user_id, name=name, email=email, password_hash=password_hash)
            .on_conflict_do_nothing(index_elements=[User.email]).returning(User)
        )
        user = (await session.execute(statement)).scalar_one_or_none()
        if user is None:
            raise api_error(409, "EMAIL_ALREADY_REGISTERED", "An account with that email already exists")
        profile = UserProfile(
            user_id=user_id, city=form.city, diet=form.diet, allergens=form.allergens,
            default_budget_paise=budget_to_paise(form.budget),
        )
        if isinstance(form, SignupRequest):
            profile.address = form.address
            profile.lat = form.lat
            profile.lng = form.lng
            profile.favorite_cuisines = form.favorite_cuisines
            profile.preferred_spice = form.preferred_spice
        session.add_all([profile, UserPreference(user_id=user_id), Cart(user_id=user_id)])
        await session.flush()
    return Identity(user=user, profile=profile)


@router.post("/auth/signup", response_model=AuthResponse, status_code=201, responses={
    409: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse},
})
async def signup(form: SignupRequest, request: Request, session: Session):
    identity = await create_identity(
        session, form, name=form.name, email=str(form.email).casefold(),
        password_hash=await hash_password(form.password),
    )
    return AuthResponse(token=issue_token(identity.user.id, request.app.state.settings), profile=safe_profile(identity))


@router.post("/auth/login", response_model=AuthResponse, responses={
    401: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse},
})
async def login(form: LoginRequest, request: Request, session: Session):
    result = await session.execute(
        select(User, UserProfile).join(UserProfile, UserProfile.user_id == User.id)
        .where(User.email == str(form.email).casefold())
    )
    row = result.one_or_none()
    if not await verify_password(row[0].password_hash if row else None, form.password):
        raise api_error(401, "INVALID_CREDENTIALS", "Invalid email or password")
    identity = Identity(user=row[0], profile=row[1])
    return AuthResponse(token=issue_token(identity.user.id, request.app.state.settings), profile=safe_profile(identity))


@router.post("/eval/token", response_model=TokenResponse, responses={422: {"model": ApiErrorResponse}})
async def evaluator_token(form: EvalTokenRequest, request: Request, session: Session):
    identity = await create_identity(session, form, name="Evaluator")
    return TokenResponse(token=issue_token(identity.user.id, request.app.state.settings))


@router.get("/profile", response_model=ProfileResponse, responses={401: {"model": ApiErrorResponse}})
async def get_profile(identity: CurrentIdentity):
    return safe_profile(identity)


def relaxes_constraints(profile: UserProfile, changes: dict) -> bool:
    if "diet" in changes and DIET_RANK[changes["diet"]] > DIET_RANK[profile.diet]:
        return True
    if "allergens" in changes and not set(profile.allergens).issubset(changes["allergens"]):
        return True
    if "default_budget_paise" in changes and profile.default_budget_paise is not None:
        new_budget = changes["default_budget_paise"]
        return new_budget is None or new_budget > profile.default_budget_paise
    return False


@router.patch("/profile", response_model=ProfileResponse, responses={
    401: {"model": ApiErrorResponse}, 403: {"model": ApiErrorResponse},
    409: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse},
})
async def patch_profile(form: ProfilePatch, identity: CurrentIdentity, session: Session):
    # Refresh after locking so concurrent patches cannot overwrite a newer profile version.
    profile = (await session.execute(
        select(UserProfile).where(UserProfile.user_id == identity.user.id).with_for_update()
        .execution_options(populate_existing=True)
    )).scalar_one()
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
        if form.current_password is None or identity.user.password_hash is None:
            raise api_error(403, "PROFILE_RELAXATION_REQUIRES_PASSWORD", "Confirm the relaxation with your account password")
        if not await verify_password(identity.user.password_hash, form.current_password):
            raise api_error(403, "PROFILE_RELAXATION_REQUIRES_PASSWORD", "Account password confirmation failed")

    if changes:
        for field, value in changes.items():
            setattr(profile, field, value)
        profile.version += 1
        profile.updated_at = datetime.now(timezone.utc)
    await session.commit()
    return safe_profile(Identity(user=identity.user, profile=profile))
