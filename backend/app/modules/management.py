import re
from datetime import time
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, EmailStr, Field
from pymongo.errors import DuplicateKeyError

from ..core.database import new_id, transaction, utcnow
from ..core.errors import error
from ..core.security import platform_permission, require_user, tenant_context
from ..repositories.tenant import TenantRepository
from ..seeds.development import OWNER_PERMISSIONS
from .catalog import PUBLIC_VENUE_KEYS, select

router = APIRouter(tags=["management"])
User = Annotated[dict, Depends(require_user)]
Module = Literal["bookings", "resources", "payments", "invoices"]
Mode = Literal["approval", "hold", "instant"]


class TenantInput(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    slug: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", min_length=2, max_length=60)
    owner_email: EmailStr
    modules: list[Module] = Field(min_length=1, max_length=4)
    booking_modes: list[Mode] = Field(min_length=1, max_length=3)


class TenantUpdate(BaseModel):
    active: bool
    modules: list[Module] = Field(max_length=4)
    booking_modes: list[Mode] = Field(max_length=3)
    plan_id: str | None = Field(default=None, max_length=60)
    persona_id: str | None = Field(default=None, max_length=60)


class PresetInput(BaseModel):
    key: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", min_length=2, max_length=60)
    name: str = Field(min_length=2, max_length=80)
    modules: list[Module] = Field(min_length=1, max_length=4)
    booking_modes: list[Mode] = Field(min_length=1, max_length=3)
    max_resources: int | None = Field(default=None, ge=1, le=100000)
    monthly_amount: int = Field(default=0, ge=0, le=100000000)


class PriceRule(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    days: list[int] = Field(min_length=1, max_length=7)
    opens: int = Field(ge=0, lt=1440)
    closes: int = Field(gt=0, le=1440)
    hourly_rate: int = Field(ge=0, le=100000000)


class PricingInput(BaseModel):
    hourly_rate: int = Field(ge=0, le=100000000)
    rules: list[PriceRule] = Field(default_factory=list, max_length=30)


class BrandInput(BaseModel):
    name: str = Field(min_length=2, max_length=40)
    tagline: str = Field(min_length=2, max_length=100)
    primary: str = Field(pattern=r"^#[a-fA-F0-9]{6}$")


class VenueInput(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    city: str = Field(min_length=2, max_length=80)
    area: str = Field(min_length=2, max_length=80)
    address: str = Field(min_length=2, max_length=180)
    sport: str = Field(pattern=r"^[a-z0-9-]{2,50}$")
    resource_name: str = Field(min_length=2, max_length=80)
    description: str = Field(min_length=2, max_length=600)
    hourly_rate: int = Field(ge=0, le=100000000)
    mode: Mode
    opens: time
    closes: time
    indoors: bool = False
    published: bool = False


class PublicationInput(BaseModel):
    published: bool


@router.get("/admin/tenants")
async def list_tenants(
    request: Request,
    user: User,
    q: str = Query("", max_length=80),
    active: bool | None = None,
    page: int = Query(1, ge=1, le=1000),
    limit: int = Query(200, ge=1, le=200),
):
    platform_permission(user, "platform.manage")
    filters = {}
    if active is not None:
        filters["active"] = active
    if term := q.strip():
        expression = {"$regex": re.escape(term), "$options": "i"}
        filters["$or"] = [{"name": expression}, {"slug": expression}]
    rows = (
        await request.app.state.db.tenants.find(filters, {"booking_revision": 0})
        .sort(
            [("name", 1), ("_id", 1)],
        )
        .skip((page - 1) * limit)
        .limit(limit + 1)
        .to_list(limit + 1)
    )
    return {
        "items": rows[:limit],
        "has_more": len(rows) > limit,
        "total": await request.app.state.db.tenants.count_documents(filters),
    }


@router.get("/admin/venues")
async def platform_venues(request: Request, user: User, organization: str = Query("", max_length=80)):
    platform_permission(user, "platform.manage")
    match = {"tenant_id": organization} if organization else {}
    rows = (
        await request.app.state.db.venues.find(match, {"name": 1, "tenant_id": 1})
        .sort(
            [("name", 1), ("_id", 1)],
        )
        .limit(200)
        .to_list(200)
    )
    return {"items": rows}


@router.get("/admin/tenants/{tenant_id}")
async def tenant_detail(tenant_id: str, request: Request, user: User):
    platform_permission(user, "platform.manage")
    tenant = await request.app.state.db.tenants.find_one({"_id": tenant_id}, {"booking_revision": 0})
    if not tenant:
        raise error(404, "TENANT_NOT_FOUND", "Organization not found.")
    return tenant


@router.post("/admin/tenants", status_code=201)
async def create_tenant(body: TenantInput, request: Request, user: User):
    platform_permission(user, "platform.manage")
    db = request.app.state.db
    tenant_id = new_id()
    result = {
        "_id": tenant_id,
        "name": body.name.strip(),
        "slug": body.slug,
        "active": True,
        "modules": list(dict.fromkeys(body.modules)),
        "booking_modes": list(dict.fromkeys(body.booking_modes)),
        "created_at": utcnow(),
    }

    async def work(session):
        owner = await db.users.find_one(
            {"email": body.owner_email.casefold(), "active": True, "email_verified": True}, session=session
        )
        if not owner:
            raise error(422, "OWNER_NOT_FOUND", "The owner must have a verified account.")
        repo = TenantRepository(db, tenant_id, session)
        await db.tenants.insert_one(result, session=session)
        role_id = new_id()
        await repo.insert("roles", {"_id": role_id, "name": "Tenant owner", "permissions": OWNER_PERMISSIONS})
        await repo.insert(
            "memberships", {"_id": new_id(), "user_id": owner["_id"], "role_id": role_id, "active": True}
        )
        await repo.insert(
            "audit_logs",
            {"_id": new_id(), "type": "tenant.created", "actor": user["_id"], "created_at": utcnow()},
        )
        return result

    try:
        return await transaction(db, work)
    except DuplicateKeyError:
        raise error(409, "TENANT_SLUG_TAKEN", "That organization slug is already in use.") from None


@router.put("/admin/tenants/{tenant_id}")
async def update_tenant(tenant_id: str, body: TenantUpdate, request: Request, user: User):
    platform_permission(user, "platform.manage")
    db = request.app.state.db
    changes = body.model_dump()

    async def work(session):
        if body.persona_id is not None and not await db.personas.find_one(
            {"_id": body.persona_id}, session=session
        ):
            raise error(422, "INVALID_PERSONA", "Choose an existing owner persona.")
        if body.plan_id is not None:
            plan = await db.plans.find_one({"_id": body.plan_id}, session=session)
            if not plan:
                raise error(422, "INVALID_PLAN", "Choose an existing subscription plan.")
            if set(body.modules) - set(plan["modules"]) or set(body.booking_modes) - set(
                plan["booking_modes"]
            ):
                raise error(
                    422, "PLAN_ENTITLEMENT", "Enable only the modules and booking modes included in the plan."
                )
            changes["max_resources"] = plan.get("max_resources")
        else:
            changes["max_resources"] = None
        outcome = await db.tenants.update_one({"_id": tenant_id}, {"$set": changes}, session=session)
        if not outcome.matched_count:
            raise error(404, "TENANT_NOT_FOUND", "Organization not found.")
        await TenantRepository(db, tenant_id, session).insert(
            "audit_logs",
            {
                "_id": new_id(),
                "type": "tenant.configuration",
                "actor": user["_id"],
                "created_at": utcnow(),
                "changes": changes,
            },
        )
        return changes

    return await transaction(db, work)


@router.get("/admin/presets/{kind}")
async def list_presets(kind: Literal["plans", "personas"], request: Request, user: User):
    platform_permission(user, "platform.manage")
    return {"items": await request.app.state.db[kind].find().sort("name").to_list(200)}


@router.post("/admin/presets/{kind}", status_code=201)
async def add_preset(kind: Literal["plans", "personas"], body: PresetInput, request: Request, user: User):
    platform_permission(user, "platform.manage")
    db = request.app.state.db
    if len(body.name.strip()) < 2:
        raise error(422, "PRESET_NAME", "Enter a name for this preset.")
    data = {
        "_id": body.key,
        "name": body.name.strip(),
        "modules": list(dict.fromkeys(body.modules)),
        "booking_modes": list(dict.fromkeys(body.booking_modes)),
        "created_at": utcnow(),
    }
    if kind == "plans":
        data.update(
            {"monthly_amount": body.monthly_amount, "currency": "INR", "max_resources": body.max_resources}
        )

    async def work(session):
        await db[kind].insert_one(data, session=session)
        await db.platform_audit.insert_one(
            {"type": f"{kind}.created", "actor": user["_id"], "subject": body.key, "created_at": utcnow()},
            session=session,
        )
        return data

    try:
        return await transaction(db, work)
    except DuplicateKeyError:
        raise error(409, "PRESET_KEY_TAKEN", "That key already exists.") from None


@router.put("/admin/branding")
async def branding(body: BrandInput, request: Request, user: User):
    platform_permission(user, "platform.manage")
    db = request.app.state.db

    async def work(session):
        await db.platform_config.update_one(
            {"_id": "branding"}, {"$set": body.model_dump()}, upsert=True, session=session
        )
        await db.platform_audit.insert_one(
            {"type": "branding.updated", "actor": user["_id"], "created_at": utcnow()}, session=session
        )
        return body

    return await transaction(db, work)


@router.get("/owner/{tenant_id}/resources")
async def list_resources(tenant_id: str, request: Request, user: User):
    db = request.app.state.db
    context = await tenant_context(db, tenant_id, user)
    context.require("resources.manage", "resources")
    repo = TenantRepository(db, tenant_id)
    venues = await repo.find(
        "venues", {key: {"$in": context.scope[key]} for key in ("branch_id",) if key in context.scope}
    ).to_list(200)
    ids = {venue["_id"]: venue["name"] for venue in venues}
    rows = await repo.find("resources", {"venue_id": {"$in": list(ids)}}).sort("name").to_list(200)
    return {
        "items": [
            {**row, "venue_name": ids[row["venue_id"]]}
            for row in rows
            if context.permits_booking(
                {
                    "venue_id": row["venue_id"],
                    "resource_id": row["_id"],
                    "branch_id": next(
                        venue.get("branch_id") for venue in venues if venue["_id"] == row["venue_id"]
                    ),
                }
            )
        ]
    }


@router.get("/owner/{tenant_id}/resources/{resource_id}/pricing")
async def resource_pricing(tenant_id: str, resource_id: str, request: Request, user: User):
    db = request.app.state.db
    context = await tenant_context(db, tenant_id, user)
    context.require("resources.manage", "resources")
    repo = TenantRepository(db, tenant_id)
    resource = await repo.one("resources", _id=resource_id)
    venue = await repo.one("venues", _id=resource["venue_id"]) if resource else None
    if not venue or not context.permits_booking(
        {
            "venue_id": venue["_id"],
            "branch_id": venue.get("branch_id"),
            "resource_id": resource_id,
        }
    ):
        raise error(404, "RESOURCE_NOT_FOUND", "Resource not found.")
    return {**resource, "venue_name": venue["name"]}


@router.put("/owner/{tenant_id}/resources/{resource_id}/pricing")
async def update_pricing(tenant_id: str, resource_id: str, body: PricingInput, request: Request, user: User):
    db = request.app.state.db
    if any(rule.opens >= rule.closes or any(day not in range(7) for day in rule.days) for rule in body.rules):
        raise error(422, "PRICING_RULE", "Set a valid day and opening range for each rate.")

    async def work(session):
        context = await tenant_context(db, tenant_id, user, session)
        context.require("resources.manage", "resources")
        repo = TenantRepository(db, tenant_id, session)
        resource = await repo.one("resources", _id=resource_id)
        venue = await repo.one("venues", _id=resource["venue_id"]) if resource else None
        if (
            not resource
            or not venue
            or not context.permits_booking(
                {
                    "resource_id": resource_id,
                    "venue_id": resource["venue_id"],
                    "branch_id": venue.get("branch_id"),
                },
            )
        ):
            raise error(404, "RESOURCE_NOT_FOUND", "This resource is unavailable.")
        changes = {"hourly_rate": body.hourly_rate, "price_rules": [rule.model_dump() for rule in body.rules]}
        await repo.patch("resources", {"_id": resource_id}, changes, increment={"version": 1})
        active = await repo.find("resources", {"venue_id": venue["_id"], "active": True}).to_list(500)
        rates = [
            rate
            for entry in active
            for rate in [
                entry["hourly_rate"],
                *(rule["hourly_rate"] for rule in entry.get("price_rules", [])),
            ]
        ]
        if rates:
            await repo.patch("venues", {"_id": venue["_id"]}, {"price_from": min(rates)})
        await repo.insert(
            "audit_logs",
            {
                "_id": new_id(),
                "type": "pricing.updated",
                "actor": user["_id"],
                "resource_id": resource_id,
                "created_at": utcnow(),
                "changes": changes,
            },
        )
        return changes

    return await transaction(db, work)


async def managed_venue_scope(repo, context):
    filters = {}
    for field, key in [("branch_id", "branch_id"), ("venue_id", "_id")]:
        if field in context.scope:
            filters[key] = {"$in": context.scope[field]}
    if "resource_id" in context.scope:
        venue_ids = await repo.find(
            "resources",
            {"_id": {"$in": context.scope["resource_id"]}},
        ).to_list(200)
        filters["$and"] = [{"_id": {"$in": [venue["venue_id"] for venue in venue_ids]}}]
    return filters


@router.get("/owner/{tenant_id}/venues")
async def list_venues(tenant_id: str, request: Request, user: User):
    db = request.app.state.db
    context = await tenant_context(db, tenant_id, user)
    context.require("resources.manage", "resources")
    repo = TenantRepository(db, tenant_id)
    rows = await repo.find("venues", await managed_venue_scope(repo, context)).sort("name").to_list(200)
    return {"items": [{**select(row, PUBLIC_VENUE_KEYS), "published": row["published"]} for row in rows]}


@router.get("/owner/{tenant_id}/venues/{venue_id}")
async def managed_venue_detail(tenant_id: str, venue_id: str, request: Request, user: User):
    db = request.app.state.db
    context = await tenant_context(db, tenant_id, user)
    context.require("resources.manage", "resources")
    repo = TenantRepository(db, tenant_id)
    filters = await managed_venue_scope(repo, context)
    venue = await repo.one("venues", **{"$and": [filters, {"_id": venue_id}]})
    if not venue:
        raise error(404, "VENUE_NOT_FOUND", "This venue is unavailable.")
    resources = (
        await repo.find(
            "resources",
            {
                "venue_id": venue_id,
                **({"_id": {"$in": context.scope["resource_id"]}} if "resource_id" in context.scope else {}),
            },
        )
        .sort("name")
        .to_list(200)
    )
    return {
        **select(venue, PUBLIC_VENUE_KEYS),
        "published": venue["published"],
        "resources": [
            {
                key: entry[key]
                for key in (
                    "_id",
                    "name",
                    "sports",
                    "mode",
                    "capacity",
                    "hourly_rate",
                    "min_minutes",
                    "max_minutes",
                )
            }
            for entry in resources
        ],
    }


@router.put("/owner/{tenant_id}/venues/{venue_id}/publication")
async def venue_publication(
    tenant_id: str,
    venue_id: str,
    body: PublicationInput,
    request: Request,
    user: User,
):
    db = request.app.state.db

    async def work(session):
        context = await tenant_context(db, tenant_id, user, session)
        context.require("resources.manage", "resources")
        repo = TenantRepository(db, tenant_id, session)
        venue = await repo.one("venues", _id=venue_id)
        if not venue or not context.permits_booking(
            {"venue_id": venue_id, "branch_id": venue.get("branch_id")}
        ):
            raise error(404, "VENUE_NOT_FOUND", "This venue is unavailable.")
        if venue["published"] != body.published:
            await db.tenants.update_one(
                {"_id": tenant_id, "active": True, "modules": "resources"},
                {"$inc": {"booking_revision": 1}},
                session=session,
            )
            await repo.patch("venues", {"_id": venue_id}, {"published": body.published})
            await repo.insert(
                "audit_logs",
                {
                    "_id": new_id(),
                    "type": "venue.publication",
                    "actor": user["_id"],
                    "venue_id": venue_id,
                    "published": body.published,
                    "created_at": utcnow(),
                },
            )
        return {"published": body.published}

    return await transaction(db, work)


@router.post("/owner/{tenant_id}/venues", status_code=201)
async def add_venue(tenant_id: str, body: VenueInput, request: Request, user: User):
    db = request.app.state.db
    if (
        any(
            value.minute % 15 or value.second or value.microsecond or value.tzinfo
            for value in (body.opens, body.closes)
        )
        or body.opens == body.closes
    ):
        raise error(
            422, "OPERATING_HOURS", "Choose different opening and closing times aligned to 15 minutes."
        )
    if any(
        len(value.strip()) < 2
        for value in (body.name, body.area, body.address, body.city, body.resource_name, body.description)
    ):
        raise error(422, "VENUE_DETAILS", "Complete all venue and resource details.")
    venue_id, resource = new_id(), new_id()

    async def work(session):
        context = await tenant_context(db, tenant_id, user, session)
        context.require("resources.manage", "resources")
        if context.scope or body.mode not in context.tenant["booking_modes"]:
            raise error(403, "VENUE_CONFIG_ACCESS", "You cannot provision resources in this booking mode.")
        if not await db.sports.find_one({"slug": body.sport, "active": True}, session=session):
            raise error(422, "SPORT_UNAVAILABLE", "Choose an active sport.")
        result = await db.tenants.update_one(
            {"_id": tenant_id, "active": True, "modules": "resources", "booking_modes": body.mode},
            {"$inc": {"booking_revision": 1}},
            session=session,
        )
        if result.modified_count != 1:
            raise error(409, "TENANT_CHANGED", "Organization configuration changed. Try again.")
        repo = TenantRepository(db, tenant_id, session)
        maximum = context.tenant.get("max_resources")
        if maximum is not None and await repo.count("resources") >= maximum:
            raise error(409, "RESOURCE_QUOTA", "This organization has reached its resource quota.")
        branch_id = f"{tenant_id}:main"
        if not await repo.one("branches", _id=branch_id):
            await repo.insert("branches", {"_id": branch_id, "name": "Main branch", "active": True})
        timezone = context.tenant.get("timezone", "Asia/Kolkata")
        venue = {
            "_id": venue_id,
            "tenant_id": tenant_id,
            "branch_id": branch_id,
            "slug": venue_id,
            "name": body.name.strip(),
            "city": body.city.strip(),
            "area": body.area.strip(),
            "address": body.address.strip(),
            "sports": [body.sport],
            "image": "",
            "amenities": [],
            "description": body.description.strip(),
            "indoors": body.indoors,
            "published": body.published,
            "featured": 0,
            "timezone": timezone,
            "price_from": body.hourly_rate,
        }
        await repo.insert("venues", venue)
        await repo.insert(
            "resources",
            {
                "_id": resource,
                "venue_id": venue_id,
                "name": body.resource_name.strip(),
                "sports": [body.sport],
                "mode": body.mode,
                "timezone": timezone,
                "capacity": 24,
                "exclusive": True,
                "units": [resource],
                "hourly_rate": body.hourly_rate,
                "min_minutes": 15,
                "max_minutes": 120,
                "lead_minutes": 15,
                "hours": {
                    str(day): [[body.opens.strftime("%H:%M"), body.closes.strftime("%H:%M")]]
                    for day in range(7)
                },
                "active": True,
                "version": 1,
            },
        )
        await repo.insert(
            "audit_logs",
            {
                "_id": new_id(),
                "type": "venue.created",
                "actor": user["_id"],
                "venue_id": venue_id,
                "created_at": utcnow(),
            },
        )
        return select(venue, PUBLIC_VENUE_KEYS)

    return await transaction(db, work)
