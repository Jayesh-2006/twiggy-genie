from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Annotated
from uuid import UUID

import jwt
from anyio import CapacityLimiter, to_thread
from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.db.session import get_session
from app.models import User, UserProfile

password_hasher = PasswordHasher(type=Type.ID)
password_limiter = CapacityLimiter(4)
bearer = HTTPBearer(auto_error=False)
Session = Annotated[AsyncSession, Depends(get_session)]


def api_error(status: int, code: str, message: str, details: dict | None = None) -> HTTPException:
    headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
    detail = {"code": code, "message": message}
    if details is not None:
        detail["details"] = details
    return HTTPException(status_code=status, detail=detail, headers=headers)


def unauthorized() -> HTTPException:
    return api_error(401, "INVALID_BEARER", "Missing or invalid bearer credentials")


async def hash_password(password: SecretStr) -> str:
    return await to_thread.run_sync(password_hasher.hash, password.get_secret_value(), limiter=password_limiter)


async def verify_password(password_hash: str | None, password: SecretStr) -> bool:
    if password_hash is None:
        # Spend comparable work for an unknown account without storing anything.
        await hash_password(password)
        return False
    try:
        return await to_thread.run_sync(
            password_hasher.verify, password_hash, password.get_secret_value(), limiter=password_limiter
        )
    except (VerificationError, InvalidHashError):
        return False


def issue_token(user_id: UUID, settings: Settings) -> str:
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {"sub": str(user_id), "iss": settings.jwt_issuer, "aud": settings.jwt_audience,
         "iat": now, "exp": now + timedelta(hours=24)},
        settings.signing_key(), algorithm="HS256",
    )


def verify_token(token: str, settings: Settings) -> UUID:
    try:
        claims = jwt.decode(
            token, settings.signing_key(), algorithms=["HS256"],
            issuer=settings.jwt_issuer, audience=settings.jwt_audience,
            options={"require": ["sub", "iss", "aud", "iat", "exp"], "strict_aud": True},
        )
        return UUID(claims["sub"])
    except (jwt.InvalidTokenError, ValueError, TypeError, AttributeError):
        raise unauthorized() from None


@dataclass
class Identity:
    user: User
    profile: UserProfile


async def authenticate_token(token: str, settings: Settings, session: AsyncSession) -> Identity:
    user_id = verify_token(token, settings)
    result = await session.execute(
        select(User, UserProfile).join(UserProfile, UserProfile.user_id == User.id).where(User.id == user_id)
    )
    row = result.one_or_none()
    if row is None:
        raise unauthorized()
    return Identity(user=row[0], profile=row[1])


async def get_identity(
    request: Request,
    session: Session,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> Identity:
    if credentials is None:
        raise unauthorized()
    return await authenticate_token(credentials.credentials, request.app.state.settings, session)


CurrentIdentity = Annotated[Identity, Depends(get_identity)]
