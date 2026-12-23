import asyncio
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field

from ..core.database import utcnow
from ..core.errors import error
from ..core.security import platform_permission, require_user, tenant_context
from .bookings import booking_scope

router = APIRouter(tags=["analytics"])
User = Annotated[dict, Depends(require_user)]
ACTIVE_RESERVATIONS = ["CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED", "NO_SHOW"]
BUCKET_LIMITS = {"hour": 31, "day": 366, "month": 1830}


class ReportFilters(BaseModel):
    start: date | None = None
    end: date | None = None
    interval: Literal["hour", "day", "month"] = "day"
    venue: str = Field(default="", max_length=80)
    sport: str = Field(default="", max_length=50)
    organization: str = Field(default="", max_length=80)


@dataclass(frozen=True)
class ReportPeriod:
    start: date
    end: date
    timezone: ZoneInfo
    interval: str

    def midnight(self, day):
        return datetime.combine(day, time.min, self.timezone).astimezone(UTC)

    @property
    def first(self):
        return self.midnight(self.start)

    @property
    def stop(self):
        return self.midnight(self.end + timedelta(days=1))

    @property
    def previous(self):
        return self.midnight(self.start - timedelta(days=(self.end - self.start).days + 1))

    def buckets(self):
        if self.interval == "hour":
            bucket = self.first
            while bucket < self.stop:
                yield bucket
                bucket += timedelta(hours=1)
            return
        day = self.start if self.interval == "day" else self.start.replace(day=1)
        while day <= self.end:
            yield self.midnight(day)
            if self.interval == "day":
                day += timedelta(days=1)
            else:
                day = (day.replace(day=28) + timedelta(days=4)).replace(day=1)


def report_period(filters, timezone):
    today = utcnow().astimezone(timezone).date()
    end = filters.end or today
    if end.year < 2 or end.year >= 9999:
        raise error(422, "REPORT_DATES", "Choose dates within the supported calendar range.")
    start = filters.start or end - timedelta(days=29)
    days = (end - start).days + 1
    limit = BUCKET_LIMITS[filters.interval]
    if days < 1 or days > limit:
        raise error(422, "REPORT_DATES", f"Choose a date range of 1 to {limit} days for this interval.")
    if start.year < 2 or start.toordinal() <= days:
        raise error(422, "REPORT_DATES", "Choose dates within the supported calendar range.")
    return ReportPeriod(start, end, timezone, filters.interval)


def dimensions(filters):
    return {key: value for key, value in (("venue_id", filters.venue), ("sport", filters.sport)) if value}


def comparison(field, period):
    return {"$cond": [{"$lt": [f"${field}", period.first]}, "previous", "current"]}


def date_bucket(field, period):
    return {
        "$dateTrunc": {
            "date": f"${field}",
            "unit": period.interval,
            "timezone": period.timezone.key,
        },
    }


def ranking(key, label=None):
    return [
        {"$group": {"_id": f"${key}", "label": {"$last": f"${label or key}"}, "bookings": {"$sum": 1}}},
        {"$sort": {"bookings": -1, "_id": 1}},
        {"$limit": 8},
        {"$project": {"_id": 0, "id": "$_id", "label": 1, "bookings": 1}},
    ]


async def booking_metrics(db, scope, filters, period, platform):
    recent = {"$match": {"start": {"$gte": period.first}}}
    timezone = period.timezone.key
    facets = {
        "totals": [
            {
                "$group": {
                    "_id": comparison("start", period),
                    "bookings": {"$sum": 1},
                    "reserved": {"$sum": {"$cond": [{"$in": ["$status", ACTIVE_RESERVATIONS]}, 1, 0]}},
                    "cancelled": {"$sum": {"$cond": [{"$eq": ["$status", "CANCELLED"]}, 1, 0]}},
                }
            },
        ],
        "trend": [
            recent,
            {
                "$group": {
                    "_id": date_bucket("start", period),
                    "bookings": {"$sum": 1},
                    "reserved": {"$sum": {"$cond": [{"$in": ["$status", ACTIVE_RESERVATIONS]}, 1, 0]}},
                    "cancelled": {"$sum": {"$cond": [{"$eq": ["$status", "CANCELLED"]}, 1, 0]}},
                }
            },
        ],
        "status": [
            recent,
            {"$group": {"_id": "$status", "bookings": {"$sum": 1}}},
            {"$sort": {"bookings": -1}},
        ],
        "venues": [recent, *ranking("venue_id", "venue_name")],
        "sports": [recent, *ranking("sport")],
        "hours": [
            recent,
            {"$group": {"_id": {"$hour": {"date": "$start", "timezone": timezone}}, "bookings": {"$sum": 1}}},
        ],
    }
    if platform:
        facets["organizations"] = [recent, *ranking("tenant_id")]
    match = {
        **dimensions(filters),
        "source": {"$ne": "maintenance"},
        "start": {"$gte": period.previous, "$lt": period.stop},
    }
    pipeline = [{"$match": {"$and": [scope, match]}}, {"$facet": facets}]
    return (await (await db.bookings.aggregate(pipeline)).to_list(1))[0]


async def money_metrics(db, collection, scope, filters, period, platform):
    match = {
        "currency": "INR",
        "method": "at_venue",
        "created_at": {"$gte": period.previous, "$lt": period.stop},
    }
    if collection == "refunds":
        match["status"] = "RECORDED"
    pipeline = [{"$match": {"$and": [scope, match]}}]
    booking_filters = dimensions(filters)
    if booking_filters or (not platform and collection == "payments"):
        pipeline += [
            {
                "$lookup": {
                    "from": "bookings",
                    "localField": "booking_id",
                    "foreignField": "_id",
                    "as": "booking",
                }
            },
            {"$unwind": {"path": "$booking", "preserveNullAndEmptyArrays": not booking_filters}},
        ]
        if booking_filters:
            pipeline.append(
                {
                    "$match": {
                        "$expr": {"$eq": ["$booking.tenant_id", "$tenant_id"]},
                        **{f"booking.{key}": value for key, value in booking_filters.items()},
                    }
                }
            )
    dimension = (
        "$tenant_id"
        if platform
        else {
            "$cond": [{"$eq": ["$booking.tenant_id", "$tenant_id"]}, "$booking.venue_id", None],
        }
    )
    facets = {
        "totals": [{"$group": {"_id": comparison("created_at", period), "amount": {"$sum": "$amount"}}}],
        "trend": [
            {"$match": {"created_at": {"$gte": period.first}}},
            {"$group": {"_id": date_bucket("created_at", period), "amount": {"$sum": "$amount"}}},
        ],
    }
    if collection == "payments":
        facets["by_entity"] = [
            {"$match": {"created_at": {"$gte": period.first}}},
            {"$group": {"_id": dimension, "amount": {"$sum": "$amount"}}},
            {"$match": {"_id": {"$ne": None}}},
            {"$sort": {"amount": -1, "_id": 1}},
            {"$limit": 8},
        ]
    pipeline.append({"$facet": facets})
    return (await (await db[collection].aggregate(pipeline)).to_list(1))[0]


async def report(db, scope, filters, timezone, *, finance, tenant_id=None):
    platform = tenant_id is None
    period = report_period(filters, timezone)
    tasks = [booking_metrics(db, scope, filters, period, platform)]
    if finance:
        tasks.extend(
            money_metrics(db, collection, scope, filters, period, platform)
            for collection in ("payments", "refunds")
        )
    bookings, *financial_data = await asyncio.gather(*tasks)
    counts = {record["_id"]: record for record in bookings["totals"]}
    booking_buckets = {record["_id"]: record for record in bookings["trend"]}
    result = {
        "start": period.start,
        "end": period.end,
        "timezone": timezone.key,
        "interval": period.interval,
        "current": {
            key: counts.get("current", {}).get(key, 0) for key in ("bookings", "reserved", "cancelled")
        },
        "previous": {
            key: counts.get("previous", {}).get(key, 0) for key in ("bookings", "reserved", "cancelled")
        },
        "statuses": [{"status": row["_id"], "bookings": row["bookings"]} for row in bookings["status"]],
        "venues": bookings["venues"],
        "sports": bookings["sports"],
        "hours": [
            {"hour": hour, "bookings": count}
            for hour, count in sorted((record["_id"], record["bookings"]) for record in bookings["hours"])
        ],
    }
    buckets = list(period.buckets())
    result["trend"] = [
        {
            "bucket": bucket,
            **{
                key: booking_buckets.get(bucket, {}).get(key, 0)
                for key in ("bookings", "reserved", "cancelled")
            },
        }
        for bucket in buckets
    ]
    if platform:
        organizations = bookings["organizations"]
        names = {
            row["_id"]: row["name"]
            async for row in db.tenants.find(
                {"_id": {"$in": [item["id"] for item in organizations]}},
                {"name": 1},
            )
        }
        result["organizations"] = [
            {**item, "label": names.get(item["id"], item["id"])} for item in organizations
        ]
    if finance:
        collected, refunds = financial_data
        totals = [{row["_id"]: row["amount"] for row in ledger["totals"]} for ledger in (collected, refunds)]
        amounts = [{row["_id"]: row["amount"] for row in ledger["trend"]} for ledger in (collected, refunds)]

        def summary(key, ledgers):
            gross, returned = (ledger.get(key, 0) for ledger in ledgers)
            return {"collected": gross, "refunded": returned, "net": gross - returned}

        result["finance"] = {
            "currency": "INR",
            "current": summary("current", totals),
            "previous": summary("previous", totals),
            "trend": [{"bucket": bucket, **summary(bucket, amounts)} for bucket in buckets],
        }
        ranked = collected["by_entity"]
        ids = [row["_id"] for row in ranked]
        if ids:
            collection = db.tenants if platform else db.venues
            match = {"_id": {"$in": ids}}
            if tenant_id:
                match["tenant_id"] = tenant_id
            names = {row["_id"]: row["name"] async for row in collection.find(match, {"name": 1})}
        else:
            names = {}
        result["finance"]["top_collections"] = [
            {"id": row["_id"], "label": names.get(row["_id"], row["_id"]), "collected": row["amount"]}
            for row in ranked
        ]
    return result


@router.get("/owner/{tenant_id}/analytics")
async def owner_analytics(
    tenant_id: str, request: Request, filters: Annotated[ReportFilters, Query()], user: User
):
    db = request.app.state.db
    context = await tenant_context(db, tenant_id, user)
    context.require("bookings.view", "bookings")
    finance = (
        "payments" in context.tenant["modules"]
        and "payments.manage" in context.abilities
        and not context.scope
    )
    scope = {"$and": [{"tenant_id": tenant_id}, booking_scope(context)]}
    return await report(
        db,
        scope,
        filters,
        ZoneInfo(context.tenant.get("timezone", "Asia/Kolkata")),
        finance=finance,
        tenant_id=tenant_id,
    )


@router.get("/admin/analytics")
async def platform_analytics(request: Request, filters: Annotated[ReportFilters, Query()], user: User):
    platform_permission(user, "platform.manage")
    scope = {"tenant_id": filters.organization} if filters.organization else {}
    return await report(request.app.state.db, scope, filters, ZoneInfo("Asia/Kolkata"), finance=True)
