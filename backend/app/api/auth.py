from uuid import uuid4

from fastapi import APIRouter, Request
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import (
    CurrentIdentity, Identity, Session, api_error, hash_password, issue_token, verify_password,
)
from app.models import Cart, User, UserPreference, UserProfile
from app.schemas.auth import (
    AuthResponse, EvalTokenRequest, LoginRequest, ProfilePatch, ProfileResponse,
    SignupRequest, TokenResponse, budget_to_paise,
)
from app.schemas.cart import CartResponse
from app.schemas.common import ApiErrorResponse
from app.services.profile import update_profile

router = APIRouter(prefix="/api", tags=["authentication and profile"])


class ProfileUpdateResponse(ProfileResponse):
    cart: CartResponse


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


@router.patch("/profile", response_model=ProfileUpdateResponse, responses={
    401: {"model": ApiErrorResponse}, 403: {"model": ApiErrorResponse},
    409: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse},
})
async def patch_profile(form: ProfilePatch, identity: CurrentIdentity, session: Session):
    profile, cart = await update_profile(session, identity, form)
    return ProfileUpdateResponse(**safe_profile(Identity(user=identity.user, profile=profile)).model_dump(), cart=cart)
