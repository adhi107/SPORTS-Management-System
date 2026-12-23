import re
from datetime import UTC, date, datetime
from types import SimpleNamespace

import pytest
from fastapi import HTTPException, Request

from app.modules.analytics import ReportFilters, owner_analytics, platform_analytics
from app.modules.bookings import BookingFilters

pytestmark = pytest.mark.replica


async def test_analytics_honors_local_periods_and_finance_permissions(db):
    req = Request({"type": "http", "app": SimpleNamespace(state=SimpleNamespace(db=db))})
    owner = await db.users.find_one({"_id": "owner-green-arena"})
    platform = await db.users.find_one({"platform_permissions": "platform.manage"})
    tenant = "green-arena"
    # 18:30 UTC is midnight in the report timezone.
    current = datetime(2026, 9, 30, 18, 30, tzinfo=UTC)
    previous = datetime(2026, 9, 30, 18, 29, tzinfo=UTC)
    other = datetime(2026, 10, 1, 12, tzinfo=UTC)
    common = {
        "venue_id": "green-arena-turf",
        "venue_name": "Green Arena Turf",
        "sport": "cricket",
        "status": "CONFIRMED",
    }
    await db.bookings.insert_many(
        [
            {**common, "_id": "current", "request_key": "current", "tenant_id": tenant, "start": current},
            {
                **common,
                "_id": "previous",
                "request_key": "previous",
                "tenant_id": tenant,
                "start": previous,
                "status": "CANCELLED",
            },
            {
                **common,
                "_id": "block",
                "request_key": "block",
                "tenant_id": tenant,
                "start": current,
                "source": "maintenance",
            },
            {**common, "_id": "other", "tenant_id": "smash-sports", "start": other, "sport": "badminton"},
        ]
    )
    ledger = {"currency": "INR", "method": "at_venue"}
    await db.payments.insert_many(
        [
            {
                **ledger,
                "_id": "payment",
                "booking_id": "current",
                "tenant_id": tenant,
                "amount": 98000,
                "created_at": current,
            },
            {
                **ledger,
                "_id": "other-payment",
                "booking_id": "other",
                "tenant_id": "smash-sports",
                "amount": 71000,
                "created_at": other,
            },
        ]
    )
    await db.refunds.insert_one(
        {
            **ledger,
            "_id": "refund",
            "booking_id": "current",
            "tenant_id": tenant,
            "amount": 25000,
            "created_at": other,
            "status": "RECORDED",
        }
    )
    day = date(2026, 10, 1)
    hourly = ReportFilters(start=day, end=day, interval="hour", sport="cricket")
    report = await owner_analytics(tenant, req, hourly, owner)
    assert report["current"] == {"bookings": 1, "reserved": 1, "cancelled": 0}
    assert report["previous"] == {"bookings": 1, "reserved": 0, "cancelled": 1}
    assert len(report["trend"]) == 24
    assert report["trend"][0] == {"bucket": current, "bookings": 1, "reserved": 1, "cancelled": 0}
    assert report["hours"] == [{"hour": 0, "bookings": 1}]
    assert report["finance"]["current"] == {"collected": 98000, "refunded": 25000, "net": 73000}
    assert report["finance"]["trend"][0]["collected"] == 98000
    assert report["finance"]["trend"][17]["net"] == -25000
    assert report["finance"]["top_collections"][0]["id"] == "green-arena-turf"
    month = await platform_analytics(
        req, ReportFilters(start=day, end=date(2026, 11, 30), interval="month"), platform
    )
    assert [row["bookings"] for row in month["trend"]] == [2, 0]
    assert month["finance"]["trend"][0]["collected"] == 169000
    assert month["finance"]["top_collections"][0]["id"] == tenant
    scoped = await platform_analytics(
        req, ReportFilters(start=day, end=day, organization="smash-sports"), platform
    )
    assert scoped["current"]["bookings"] == 1 and scoped["finance"]["current"]["collected"] == 71000
    with pytest.raises(HTTPException) as forbidden:
        await platform_analytics(req, hourly, owner)
    assert forbidden.value.status_code == 403
    await db.roles.update_one({"_id": f"{tenant}:owner"}, {"$pull": {"permissions": "payments.manage"}})
    assert "finance" not in await owner_analytics(tenant, req, hourly, owner)


async def test_booking_drilldown_uses_scheduled_start_and_literal_search():
    from zoneinfo import ZoneInfo

    filters = BookingFilters(
        q="SP-.*", start=date(2026, 10, 1), end=date(2026, 10, 1), scheduled=True, reservations_only=True
    )
    match = filters.match(ZoneInfo("Asia/Kolkata"))
    assert match["start"]["$gte"] == datetime(2026, 9, 30, 18, 30, tzinfo=UTC)
    assert "end" not in match
    assert match["source"] == {"$ne": "maintenance"}
    literal = match["$or"][0]["reference"]["$regex"]
    assert re.fullmatch(literal, "SP-.*") and not re.fullmatch(literal, "SP-ABC")
    future = BookingFilters(start=date(2099, 1, 1), scheduled=True, upcoming=True)
    assert future.match(ZoneInfo("Asia/Kolkata"))["start"]["$gte"] == datetime(2098, 12, 31, 18, 30, tzinfo=UTC)
