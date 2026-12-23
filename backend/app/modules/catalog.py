import re
from typing import Literal

from fastapi import APIRouter, Query

from ..core.errors import error
from ..repositories.tenant import TenantRepository

router = APIRouter(prefix="/public", tags=["marketplace"])
PUBLIC_VENUE_KEYS = (
    "_id",
    "tenant_id",
    "slug",
    "name",
    "city",
    "area",
    "address",
    "sports",
    "image",
    "description",
    "amenities",
    "price_from",
    "indoors",
    "location",
    "timezone",
    "featured",
    "development",
)
PUBLIC_RESOURCE_KEYS = (
    "_id",
    "name",
    "sports",
    "mode",
    "capacity",
    "hourly_rate",
    "min_minutes",
    "max_minutes",
)


def select(record, keys):
    return {key: record[key] for key in keys if key in record}


async def public_venue(db, venue_id):
    venues = await db.venues.find({"_id": venue_id, "published": True}).to_list(1)
    venue = venues[0] if venues else None
    if not venue or not await db.tenants.find_one({"_id": venue["tenant_id"], "active": True}):
        raise error(404, "VENUE_NOT_FOUND", "This venue is unavailable.")
    return venue


def routes(request_type):
    @router.get("/branding")
    async def branding(request: request_type):
        brand = await request.app.state.db.platform_config.find_one({"_id": "branding"})
        return brand or {
            "name": "Sportiva",
            "tagline": "Your Game. Your Time. Your Arena.",
            "primary": "#0B7A53",
        }

    @router.get("/sports")
    async def sports(request: request_type):
        return (
            await request.app.state.db.sports.find({"active": True})
            .sort([("order", 1), ("name", 1)])
            .to_list(100)
        )

    @router.get("/locations")
    async def locations(request: request_type):
        db = request.app.state.db
        active = await db.tenants.distinct("_id", {"active": True})
        return sorted(await db.venues.distinct("city", {"published": True, "tenant_id": {"$in": active}}))

    @router.get("/venues")
    async def venues(
        request: request_type,
        city: str = Query("", max_length=80),
        sport: str = Query("", max_length=50),
        area: str = Query("", max_length=80),
        q: str = Query("", max_length=80),
        type: Literal["", "indoor", "outdoor"] = "",
        sort: Literal["featured", "price_low", "price_high"] = "featured",
        max_rate: int | None = Query(None, ge=0),
        longitude: float | None = Query(None, ge=-180, le=180),
        latitude: float | None = Query(None, ge=-90, le=90),
        distance_km: int = Query(20, ge=1, le=100),
        page: int = Query(1, ge=1, le=1000),
        limit: int = Query(24, ge=1, le=50),
    ):
        db = request.app.state.db
        active = await db.tenants.distinct("_id", {"active": True})
        filters = {"tenant_id": {"$in": active}, "published": True}
        for key, value in (("city", city), ("sports", sport), ("area", area)):
            if value:
                filters[key] = value
        if term := q.strip():
            match = {"$regex": re.escape(term), "$options": "i"}
            filters["$or"] = [{field: match} for field in ("name", "area", "city")]
        if type:
            filters["indoors"] = type == "indoor"
        if max_rate is not None:
            filters["price_from"] = {"$lte": max_rate}
        if (longitude is None) != (latitude is None):
            raise error(422, "LOCATION_PAIR_REQUIRED", "Provide both longitude and latitude.")
        if longitude is not None:
            filters["location"] = {
                "$near": {
                    "$geometry": {"type": "Point", "coordinates": [longitude, latitude]},
                    "$maxDistance": distance_km * 1000,
                }
            }
        cursor = db.venues.find(filters)
        if sort != "featured":
            cursor = cursor.sort([("price_from", 1 if sort == "price_low" else -1), ("name", 1), ("_id", 1)])
        elif longitude is None:
            cursor = cursor.sort([("featured", -1), ("name", 1), ("_id", 1)])
        rows = await cursor.skip((page - 1) * limit).limit(limit + 1).to_list(limit + 1)
        return {
            "items": [select(row, PUBLIC_VENUE_KEYS) for row in rows[:limit]],
            "has_more": len(rows) > limit,
        }

    @router.get("/venues/{venue_id}")
    async def venue_detail(venue_id: str, request: request_type):
        db = request.app.state.db
        venue = await public_venue(db, venue_id)
        entries = (
            await TenantRepository(db, venue["tenant_id"])
            .find(
                "resources",
                {"venue_id": venue_id, "active": True},
            )
            .sort("name", 1)
            .to_list(100)
        )
        return {
            **select(venue, PUBLIC_VENUE_KEYS),
            "resources": [select(item, PUBLIC_RESOURCE_KEYS) for item in entries],
        }
