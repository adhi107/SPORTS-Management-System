import asyncio
import hmac
import secrets
import smtplib
from datetime import timedelta
from email.message import EmailMessage
from typing import Annotated, Literal

from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field, field_validator
from pymongo.errors import DuplicateKeyError

from ..core.config import settings
from ..core.database import new_id, transaction, utcnow
from ..core.errors import error
from ..core.security import (
    active_user_filter,
    cookie,
    current_user,
    decode,
    digest,
    hasher,
    issue_session,
    require_user,
    token,
    verify_password,
)
from ..seeds.development import DEMO_PERSONA_EMAILS

router = APIRouter(prefix="/auth", tags=["authentication"])
User = Annotated[dict, Depends(require_user)]
DUMMY_HASH = hasher.hash(secrets.token_urlsafe(32))


class EmailInput(BaseModel):
    email: str = Field(max_length=254)

    @field_validator("email")
    @classmethod
    def validate_address(cls, value: str) -> str:
        try:
            return validate_email(
                value,
                check_deliverability=False,
                test_environment=settings().app_env == "development",
            ).normalized
        except EmailNotValidError as exc:
            raise ValueError("Enter a valid email address.") from exc


class ChallengeInput(EmailInput):
    purpose: Literal["guest", "register", "login", "reset"] = "guest"


class VerifyInput(ChallengeInput):
    challenge_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    code: str = Field(pattern=r"^\d{6}$")
    name: str = Field(default="", max_length=80)
    password: str = Field(default="", max_length=128)


class LoginInput(EmailInput):
    password: str = Field(min_length=1, max_length=128)
    remember: bool = False

    @field_validator("email")
    @classmethod
    def validate_address(cls, value: str) -> str:
        if settings().development_seed:
            demo_email = DEMO_PERSONA_EMAILS.get(value.strip().casefold())
            if demo_email:
                return demo_email
        return super().validate_address(value)


def normalize(email):
    return email.strip().casefold()


async def throttle(request, key, limit, ttl):
    cache = request.app.state.redis
    count = await cache.eval(
        "local count = redis.call('INCR', KEYS[1]); "
        "if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]); end; return count",
        1,
        key,
        ttl,
    )
    if count > limit:
        raise error(429, "RATE_LIMIT", "Too many attempts. Please try again later.")


def send_email(recipient, code):
    cfg = settings()
    message = EmailMessage()
    message["From"], message["To"] = cfg.smtp_from, recipient
    message["Subject"] = "Your Sportiva verification code"
    message.set_content(f"Your verification code is {code}. It expires in 10 minutes.")
    with smtplib.SMTP(cfg.smtp_host, cfg.smtp_port, timeout=12) as smtp:
        smtp.starttls()
        if cfg.smtp_user:
            smtp.login(cfg.smtp_user, cfg.smtp_password)
        smtp.send_message(message)


@router.post("/challenge", status_code=201)
async def challenge(body: ChallengeInput, request: Request):
    cfg = settings()
    if cfg.email_provider == "disabled":
        raise error(503, "EMAIL_UNAVAILABLE", "Email verification is currently unavailable.")
    email = normalize(body.email)
    await throttle(request, f"sportiva:otp:client:{request.client.host}", 25, 600)
    await throttle(request, f"sportiva:otp:email:{digest(email)}", 5, 600)
    code = f"{secrets.randbelow(1_000_000):06d}"
    challenge_id = new_id()
    db = request.app.state.db
    await db.challenges.insert_one(
        {
            "_id": challenge_id,
            "email": email,
            "purpose": body.purpose,
            "hash": digest(f"{challenge_id}:{code}"),
            "attempts": 0,
            "used": False,
            "expires_at": utcnow() + timedelta(minutes=10),
        }
    )
    result = {"challenge_id": challenge_id}
    if cfg.email_provider == "mock":
        result["development_code"] = code
    else:
        try:
            await asyncio.to_thread(send_email, email, code)
        except (smtplib.SMTPException, OSError):
            await db.challenges.delete_one({"_id": challenge_id})
            raise error(503, "EMAIL_UNAVAILABLE", "Verification email could not be sent.") from None
    return result


@router.post("/verify")
async def verify(body: VerifyInput, request: Request, response: Response):
    db = request.app.state.db
    email = normalize(body.email)
    if body.purpose in {"reset", "register"} and len(body.password) < 12:
        raise error(422, "PASSWORD_LENGTH", "Use a password of at least 12 characters.")
    if body.purpose == "register" and not body.name.strip():
        raise error(422, "NAME_REQUIRED", "Enter your name.")
    criteria = {
        "_id": body.challenge_id,
        "email": email,
        "purpose": body.purpose,
        "used": False,
        "attempts": {"$lt": 5},
        "expires_at": {"$gt": utcnow()},
    }
    record = await db.challenges.find_one_and_update(criteria, {"$inc": {"attempts": 1}})
    if not record or not hmac.compare_digest(record["hash"], digest(f"{body.challenge_id}:{body.code}")):
        raise error(400, "INVALID_CODE", "The verification code is invalid or expired.")
    # Consume exactly once before issuing identity credentials.
    result = await db.challenges.update_one(
        {"_id": body.challenge_id, "used": False}, {"$set": {"used": True}}
    )
    if result.modified_count != 1:
        raise error(400, "INVALID_CODE", "The verification code has already been used.")
    if body.purpose == "guest":
        cookie(response, "sportiva_guest", token("guest", email, timedelta(hours=2)), 7200)
        return {"email": email, "verified": True}
    if body.purpose == "register":
        user = {
            "_id": new_id(),
            "email": email,
            "email_verified": True,
            "name": body.name.strip(),
            "password": await asyncio.to_thread(hasher.hash, body.password),
            "active": True,
            "platform_permissions": [],
            "created_at": utcnow(),
        }
        try:
            await db.users.insert_one(user)
        except DuplicateKeyError:
            raise error(
                409, "ACCOUNT_EXISTS", "This email already has an account. Sign in instead."
            ) from None
        await issue_session(db, response, user, 86400)
        return {"email": email, "verified": True}
    user = await db.users.find_one(active_user_filter(email=email))
    if not user:
        raise error(404, "ACCOUNT_UNAVAILABLE", "No active account is available for this email.")
    if body.purpose == "reset":
        password_hash = await asyncio.to_thread(hasher.hash, body.password)

        async def reset(session):
            await db.users.update_one(
                {"_id": user["_id"]}, {"$set": {"password": password_hash}}, session=session
            )
            await db.sessions.update_many(
                {"user_id": user["_id"]}, {"$set": {"revoked": True}}, session=session
            )

        await transaction(db, reset)
    else:
        if user.get("platform_permissions") or await db.memberships.find_one(
            {"user_id": user["_id"], "active": True}
        ):
            raise error(403, "PASSWORD_REQUIRED", "Use your password to sign in to a business account.")
        await issue_session(db, response, user, 86400)
    return {"email": email, "verified": True}


@router.post("/login")
async def login(body: LoginInput, request: Request, response: Response):
    email = normalize(body.email)
    await throttle(request, f"sportiva:login:ip:{request.client.host}", 80, 900)
    await throttle(request, f"sportiva:login:email:{digest(email)}", 12, 900)
    db = request.app.state.db
    user = await db.users.find_one(active_user_filter(email=email))
    valid = await asyncio.to_thread(verify_password, user["password"] if user else DUMMY_HASH, body.password)
    if not (user and valid):
        raise error(401, "INVALID_CREDENTIALS", "The email or password is incorrect.")
    await issue_session(db, response, user, 30 * 86400 if body.remember else 86400)
    return {"name": user["name"], "email": email}


@router.post("/refresh")
async def refresh(request: Request, response: Response):
    db = request.app.state.db
    refresh_value = request.cookies.get("sportiva_refresh", "")
    session_id = refresh_value.partition(".")[0]
    if len(session_id) != 32:
        raise error(401, "SESSION_EXPIRED", "Sign in again to continue.")

    async def rotate(session):
        record = await db.sessions.find_one(
            {"_id": session_id, "digest": digest(refresh_value), "expires_at": {"$gt": utcnow()}},
            session=session,
        )
        if not record:
            return False
        if record["rotated"]:
            await db.sessions.update_many(
                {"family": record["family"]}, {"$set": {"revoked": True}}, session=session
            )
            return False
        if record["revoked"]:
            return False
        user = await db.users.find_one(active_user_filter(_id=record["user_id"]), session=session)
        if not user:
            return False
        await db.sessions.update_one(
            {"_id": session_id}, {"$set": {"revoked": True, "rotated": True}}, session=session
        )
        seconds = max(1, int((record["expires_at"] - utcnow()).total_seconds()))
        await issue_session(db, response, user, seconds, family=record["family"], session=session)
        return True

    if not await transaction(db, rotate):
        raise error(401, "SESSION_EXPIRED", "Sign in again to continue.")
    return {"refreshed": True}


@router.post("/logout")
async def logout(request: Request, response: Response, all_devices: bool = False):
    db = request.app.state.db
    user = await current_user(request)
    if all_devices:
        if not user:
            raise error(401, "AUTH_REQUIRED", "Sign in to continue.")
        await db.sessions.update_many({"user_id": user["_id"]}, {"$set": {"revoked": True}})
    else:
        value = request.cookies.get("sportiva_refresh", "")
        record = await db.sessions.find_one({"_id": value.partition(".")[0], "digest": digest(value)})
        if record:
            await db.sessions.update_many({"family": record["family"]}, {"$set": {"revoked": True}})
    response.delete_cookie("sportiva_access")
    response.delete_cookie("sportiva_guest")
    response.delete_cookie("sportiva_refresh", path="/api/v1/auth")
    return {"signed_out": True}


@router.get("/me")
async def me(request: Request, user: User):
    db = request.app.state.db
    memberships = await db.memberships.find({"user_id": user["_id"], "active": True}).to_list(100)
    tenants = await db.tenants.find(
        {"_id": {"$in": [item["tenant_id"] for item in memberships]}, "active": True},
        {"name": 1, "slug": 1, "modules": 1, "booking_modes": 1, "active": 1},
    ).to_list(100)
    return {
        "name": user["name"],
        "email": user["email"],
        "tenants": tenants,
        "platform_access": "platform.manage" in user.get("platform_permissions", []),
    }


@router.get("/identity")
async def identity(request: Request):
    user = await current_user(request)
    guest = decode(request.cookies.get("sportiva_guest"), "guest")
    return {"email": user["email"] if user and user["email_verified"] else guest["sub"] if guest else None}
