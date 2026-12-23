import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import timedelta
from typing import Annotated

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import Depends, Request, Response

from ..repositories.tenant import TenantRepository
from .config import settings
from .database import new_id, utcnow
from .errors import error

hasher = PasswordHasher()
ALGORITHM = "HS256"


def digest(value: str):
    return hmac.new(settings().jwt_secret.encode(), value.encode(), hashlib.sha256).hexdigest()


def token(kind: str, subject: str, duration: timedelta, **claims):
    return jwt.encode(
        {
            "iss": "sportiva",
            "aud": "sportiva-api",
            "typ": kind,
            "sub": subject,
            "iat": utcnow(),
            "exp": utcnow() + duration,
            **claims,
        },
        settings().jwt_secret,
        algorithm=ALGORITHM,
    )


def decode(value: str | None, kind: str):
    if not value:
        return None
    try:
        data = jwt.decode(
            value,
            settings().jwt_secret,
            algorithms=[ALGORITHM],
            audience="sportiva-api",
            issuer="sportiva",
            options={"require": ["exp", "iat", "sub", "typ"]},
        )
        return data if data["typ"] == kind else None
    except jwt.InvalidTokenError:
        return None


def verify_password(encoded: str, password: str):
    try:
        return hasher.verify(encoded, password)
    except VerificationError:
        return False


def cookie(response: Response, key: str, value: str, max_age: int, path: str = "/"):
    response.set_cookie(
        key,
        value,
        max_age=max_age,
        httponly=True,
        secure=settings().secure_cookies,
        samesite="lax",
        path=path,
    )


async def issue_session(db, response, user, lifespan: int, *, family=None, session=None):
    session_id = new_id()
    family = family or session_id
    refresh = f"{session_id}.{secrets.token_urlsafe(48)}"
    expires_at = utcnow() + timedelta(seconds=lifespan)
    await db.sessions.insert_one(
        {
            "_id": session_id,
            "family": family,
            "user_id": user["_id"],
            "digest": digest(refresh),
            "expires_at": expires_at,
            "issued_at": utcnow(),
            "revoked": False,
            "rotated": False,
            "lifespan": lifespan,
        },
        session=session,
    )
    access_age = settings().access_minutes * 60
    cookie(
        response,
        "sportiva_access",
        token("access", user["_id"], timedelta(seconds=access_age), sid=session_id),
        access_age,
    )
    cookie(response, "sportiva_refresh", refresh, lifespan, "/api/v1/auth")


async def current_user(request: Request):
    db = request.app.state.db
    claims = decode(request.cookies.get("sportiva_access"), "access")
    if not claims:
        return None
    session = await db.sessions.find_one(
        {
            "_id": claims.get("sid"),
            "user_id": claims["sub"],
            "revoked": False,
            "expires_at": {"$gt": utcnow()},
        }
    )
    if not session:
        return None
    return await db.users.find_one(active_user_filter(_id=claims["sub"]))


def active_user_filter(**identity):
    filters = {**identity, "active": True}
    if not settings().development_seed:
        filters["demo_persona"] = {"$ne": True}
    return filters


async def require_user(user: Annotated[dict | None, Depends(current_user)]):
    if not user:
        raise error(401, "AUTH_REQUIRED", "Sign in to continue.")
    return user


async def verified_identity(request: Request, user: Annotated[dict | None, Depends(current_user)]):
    if user and user.get("email_verified"):
        return user["email"]
    guest = decode(request.cookies.get("sportiva_guest"), "guest")
    if guest:
        return guest["sub"]
    raise error(401, "VERIFICATION_REQUIRED", "Verify your email before booking.")


@dataclass(frozen=True)
class TenantContext:
    tenant: dict
    user_id: str
    abilities: frozenset
    scope: dict

    def require(self, permission: str, module: str):
        if permission not in self.abilities or module not in self.tenant["modules"]:
            raise error(403, "NOT_ENTITLED", "Your organization does not permit this action.")

    def permits_booking(self, booking: dict):
        return all(booking.get(field) in allowed for field, allowed in self.scope.items())


async def tenant_context(db, tenant_id, user, session=None, *, allow_suspended=False):
    tenant = await db.tenants.find_one({"_id": tenant_id}, session=session)
    if not tenant:
        raise error(403, "TENANT_ACCESS", "This organization is unavailable.")
    repo = TenantRepository(db, tenant_id, session)
    membership = await repo.one("memberships", user_id=user["_id"], active=True)
    if not membership or (not allow_suspended and not tenant["active"]):
        raise error(403, "TENANT_ACCESS", "You do not have access to this organization.")
    role = await repo.one("roles", _id=membership["role_id"])
    return TenantContext(
        tenant, user["_id"], frozenset(role["permissions"] if role else ()), membership.get("scope", {})
    )


def platform_permission(user, permission):
    if permission not in user.get("platform_permissions", []):
        raise error(403, "PLATFORM_ACCESS", "This platform action requires administrator access.")
