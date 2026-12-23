from datetime import UTC, date, datetime, time, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import AwareDatetime, BaseModel, Field
from pymongo.errors import DuplicateKeyError

from ..core.database import new_id, transaction, utcnow
from ..core.errors import error
from ..core.security import decode, tenant_context, token
from ..repositories.tenant import TenantRepository

QUANTUM = timedelta(minutes=15)
PENDING = {"HELD", "PENDING_APPROVAL"}
CHANGEABLE = {"CONFIRMED", *PENDING}
CONFLICT = "This time is no longer available. Please choose another slot."


class SlotInput(BaseModel):
    resource_id: str = Field(min_length=1, max_length=80)
    sport: str = Field(min_length=1, max_length=50)
    start: AwareDatetime
    minutes: int = Field(ge=15, le=480, multiple_of=15)
    players: int = Field(default=1, ge=1, le=40)


class BookingInput(SlotInput):
    name: str = Field(min_length=2, max_length=80)
    request_key: str = Field(pattern=r"^[A-Za-z0-9_-]{16,80}$")
    quote: str = Field(max_length=4096)


class StaffReservation(SlotInput):
    name: str = Field(min_length=2, max_length=80)
    request_key: str = Field(pattern=r"^[A-Za-z0-9_-]{16,80}$")
    purpose: Literal["walk-in", "maintenance"]


class ActionInput(BaseModel):
    action: Literal["accept", "reject", "cancel", "check_in", "start", "complete", "no_show", "unblock"]
    reason: str = Field(default="", max_length=300)


class MoveInput(BaseModel):
    start: AwareDatetime
    minutes: int = Field(ge=15, le=480, multiple_of=15)
    quote: str = Field(max_length=4096)


def slot_times(start, end):
    return [start + step * QUANTUM for step in range((end - start) // QUANTUM)]


def opening_windows(resource, day: date, timezone):
    for opening_day in (day - timedelta(days=1), day):
        for opens, closes in resource.get("overrides", {}).get(
            opening_day.isoformat(),
            resource["hours"].get(str(opening_day.weekday()), []),
        ):
            start = datetime.combine(opening_day, time.fromisoformat(opens), timezone)
            finish_day = opening_day + timedelta(days=1) if closes <= opens else opening_day
            end = datetime.combine(finish_day, time.fromisoformat(closes), timezone)
            yield start.astimezone(UTC), end.astimezone(UTC)


def boundaries(body, resource, now):
    start = body.start.astimezone(UTC)
    end = start + timedelta(minutes=body.minutes)
    if start.minute % 15 or start.second or start.microsecond:
        raise error(422, "MISALIGNED_SLOT", "Choose a time on a 15-minute boundary.")
    if not resource["min_minutes"] <= body.minutes <= resource["max_minutes"]:
        raise error(422, "DURATION", "This duration is outside the resource's booking limits.")
    if body.sport not in resource["sports"] or body.players > resource["capacity"]:
        raise error(422, "RESOURCE_POLICY", "This resource does not support that sport or party size.")
    if start < now + timedelta(minutes=resource.get("lead_minutes", 0)) or end > now + timedelta(days=30):
        raise error(422, "BOOKING_WINDOW", "Choose a time within the next 30 days and respect the lead time.")
    timezone = ZoneInfo(resource["timezone"])
    day = start.astimezone(timezone).date()
    if not any(
        opens <= start and end <= closes for opens, closes in opening_windows(resource, day, timezone)
    ):
        raise error(422, "CLOSED", "This reservation falls outside venue hours.")
    return start, end


def occupied(now):
    return {
        "$or": [
            {"lock_type": {"$in": ["CONFIRMED", "BLOCKED"]}},
            {"lock_type": "HELD", "expires_at": {"$gt": now}},
        ]
    }


def price(resource, start, end):
    local_start = start.astimezone(ZoneInfo(resource["timezone"]))
    minutes = (end - start) // timedelta(minutes=1)
    rate = resource["hourly_rate"]
    matched_rule = None
    for rule in resource.get("price_rules", []):
        hour = local_start.hour * 60 + local_start.minute
        if local_start.weekday() in rule["days"] and rule["opens"] <= hour < rule["closes"]:
            rate, matched_rule = rule["hourly_rate"], rule["name"]
            break
    subtotal = (rate * minutes + 30) // 60
    return {
        "currency": "INR",
        "total": subtotal,
        "subtotal": subtotal,
        "hourly_rate": rate,
        "minutes": minutes,
        "rule": matched_rule,
    }


def signature(body, venue_id, start, end, pricing):
    return {
        "resource": body.resource_id,
        "venue": venue_id,
        "sport": body.sport,
        "players": body.players,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "pricing": pricing,
    }


def verify_quote(value, expected):
    claims = decode(value, "quote")
    if not claims or claims.get("selection") != expected:
        raise error(409, "QUOTE_CHANGED", "Your quote expired or the reservation changed. Refresh pricing.")


async def venue_resource(repo, venue_id, resource_id, *, public=True):
    venue = await repo.one("venues", _id=venue_id, **({"published": True} if public else {}))
    resource = await repo.one("resources", _id=resource_id, venue_id=venue_id, active=True)
    if not resource or not venue:
        raise error(404, "RESOURCE_NOT_FOUND", "This resource is unavailable.")
    return venue, resource


def select_units(resource, busy, players):
    units = resource["units"]
    if resource["capacity"] == 1 or resource.get("exclusive", True):
        return units if not busy.intersection(units) else []
    available = [unit for unit in units if unit not in busy]
    return available[:players] if len(available) >= players else []


async def find_units(repo, resource, start, end, players, now, booking_id=None):
    filters = {
        "resource_id": {"$in": resource["units"]},
        "slot_start": {"$gte": start, "$lt": end},
        **occupied(now),
    }
    if booking_id:
        filters["booking_id"] = {"$ne": booking_id}
    busy = {row["resource_id"] async for row in repo.find("slot_locks", filters)}
    return select_units(resource, busy, players)


async def guard_resource(repo, resource):
    result = await repo.patch(
        "resources",
        {"_id": resource["_id"], "version": resource["version"], "active": True},
        {},
        increment={"revision": 1},
    )
    if result.modified_count != 1:
        raise error(409, "RESOURCE_CHANGED", "The resource configuration changed. Please retry.")


async def guard_tenant(db, tenant_id, mode, session):
    result = await db.tenants.update_one(
        {"_id": tenant_id, "active": True, "modules": "bookings", "booking_modes": mode},
        {"$inc": {"booking_revision": 1}},
        session=session,
    )
    if result.modified_count != 1:
        raise error(403, "BOOKINGS_DISABLED", "This organization cannot accept bookings in this mode.")


async def reserve(repo, booking, resource, start, end, kind, now, expires_at=None, replacing=False):
    units = await find_units(
        repo, resource, start, end, booking["players"], now, booking["_id"] if replacing else None
    )
    if not units:
        raise error(409, "SLOT_CONFLICT", CONFLICT)
    if replacing:
        await repo.remove("slot_locks", {"booking_id": booking["_id"]})
    for unit in sorted(units):
        for point in slot_times(start, end):
            key = {"resource_id": unit, "slot_start": point}
            await repo.remove("slot_locks", {**key, "lock_type": "HELD", "expires_at": {"$lte": now}})
            await repo.insert(
                "slot_locks",
                {
                    **key,
                    "slot_end": point + QUANTUM,
                    "booking_id": booking["_id"],
                    "lock_type": kind,
                    "expires_at": expires_at,
                    "created_at": now,
                },
            )


async def event(repo, booking, kind, actor, *, previous=None, reason=""):
    data = {
        "_id": new_id(),
        "type": kind,
        "booking_id": booking["_id"],
        "venue_id": booking["venue_id"],
        "resource_id": booking["resource_id"],
        "created_at": utcnow(),
    }
    await repo.insert("outbox", {**data, "published_at": None})
    await repo.insert(
        "audit_logs", {**data, "actor": actor, "from": previous, "to": booking["status"], "reason": reason}
    )


async def quote(db, venue, body):
    repo = TenantRepository(db, venue["tenant_id"])
    _, resource = await venue_resource(repo, venue["_id"], body.resource_id)
    start, end = boundaries(body, resource, utcnow())
    if not await find_units(repo, resource, start, end, body.players, utcnow()):
        raise error(409, "SLOT_CONFLICT", CONFLICT)
    pricing = price(resource, start, end)
    return {
        "pricing": pricing,
        "token": token(
            "quote",
            resource["_id"],
            timedelta(minutes=10),
            selection=signature(body, venue["_id"], start, end, pricing),
        ),
    }


async def availability(db, venue, resource_id, day, sport, minutes, players):
    repo = TenantRepository(db, venue["tenant_id"])
    _, resource = await venue_resource(repo, venue["_id"], resource_id)
    if sport not in resource["sports"] or players > resource["capacity"]:
        return []
    now = utcnow()
    timezone = ZoneInfo(resource["timezone"])
    floor = datetime.combine(day, time.min, timezone).astimezone(UTC)
    if floor > now + timedelta(days=31) or floor < now - timedelta(days=2):
        return []
    busy = {}
    query = {
        "resource_id": {"$in": resource["units"]},
        "slot_start": {"$gte": floor, "$lt": floor + timedelta(days=2)},
        **occupied(now),
    }
    async for lock in repo.find("slot_locks", query):
        busy.setdefault(lock["slot_start"], set()).add(lock["resource_id"])
    result = {}
    for opens, closes in opening_windows(resource, day, timezone):
        point = max(opens, floor)
        while point.astimezone(timezone).date() == day and point + timedelta(minutes=minutes) <= closes:
            selection = SlotInput(
                resource_id=resource_id, sport=sport, start=point, minutes=minutes, players=players
            )
            try:
                start, end = boundaries(selection, resource, now)
            except Exception as exc:
                if getattr(exc, "status_code", None) != 422:
                    raise
                point += QUANTUM
                continue
            units = set().union(*(busy.get(slot, set()) for slot in slot_times(start, end)))
            if select_units(resource, units, players):
                result[start] = {"start": start, "end": end, "price": price(resource, start, end)["total"]}
            point += QUANTUM
    return [result[key] for key in sorted(result)]


def public_booking(booking):
    omit = {"request_key", "request_fingerprint", "identity", "actor", "version"}
    return {key: value for key, value in booking.items() if key not in omit}


async def submit(db, venue, body, identity, *, user=None):
    tenant_id = venue["tenant_id"]
    criteria = {"identity": identity, "request_key": body.request_key}
    fingerprint = body.model_dump(mode="json", exclude={"quote", "request_key"})
    internal = user is not None
    block = internal and body.purpose == "maintenance"
    if len(body.name.strip()) < 2:
        raise error(422, "NAME_REQUIRED", "Enter a booking contact name or block reason.")

    async def work(session):
        repo = TenantRepository(db, tenant_id, session)
        stored_venue, resource = await venue_resource(
            repo, venue["_id"], body.resource_id, public=not internal
        )
        if internal:
            context = await tenant_context(db, tenant_id, user, session)
            if block:
                context.require("resources.manage", "resources")
            else:
                context.require("bookings.accept", "bookings")
            if not context.permits_booking(
                {
                    "branch_id": stored_venue.get("branch_id"),
                    "venue_id": stored_venue["_id"],
                    "resource_id": resource["_id"],
                }
            ):
                raise error(404, "RESOURCE_NOT_FOUND", "This resource is unavailable.")
        previous = await repo.one("bookings", **criteria)
        if previous:
            if previous["request_fingerprint"] != fingerprint or previous["venue_id"] != venue["_id"]:
                raise error(409, "IDEMPOTENCY_REUSE", "That request key belongs to another reservation.")
            return previous
        now = utcnow()
        limits = {**resource, "lead_minutes": 0} if internal else resource
        if block:
            limits.update({"min_minutes": 15, "max_minutes": 480})
        start, end = boundaries(body, limits, now)
        pricing = price({**resource, "hourly_rate": 0, "price_rules": []} if block else resource, start, end)
        if not internal:
            verify_quote(body.quote, signature(body, venue["_id"], start, end, pricing))
        mode = resource["mode"]
        await guard_tenant(db, tenant_id, mode, session)
        await guard_resource(repo, resource)
        state = {"approval": "PENDING_APPROVAL", "hold": "HELD", "instant": "CONFIRMED"}[mode]
        expires_at = (
            min(start, now + timedelta(minutes=resource.get("hold_minutes", 15))) if mode == "hold" else None
        )
        if mode == "approval":
            expires_at = min(start, now + timedelta(minutes=resource.get("approval_minutes", 120)))
        if internal:
            state, expires_at = ("BLOCKED" if block else "CONFIRMED"), None
        booking_id = new_id()
        booking = {
            "_id": booking_id,
            "tenant_id": tenant_id,
            "reference": "SP-" + booking_id[:10].upper(),
            "venue_id": venue["_id"],
            "venue_name": stored_venue["name"],
            "resource_id": resource["_id"],
            "resource_name": resource["name"],
            "branch_id": stored_venue.get("branch_id"),
            "sport": body.sport,
            "players": body.players,
            "start": start,
            "end": end,
            "timezone": resource["timezone"],
            "status": state,
            "payment_status": "UNPAID",
            "pricing": pricing,
            "mode": mode,
            "identity": identity,
            "name": body.name.strip(),
            "created_at": now,
            "expires_at": expires_at,
            "version": 1,
            "request_fingerprint": fingerprint,
            "request_key": body.request_key,
            "source": body.purpose if internal else "marketplace",
        }
        if state == "PENDING_APPROVAL":
            if not await find_units(repo, resource, start, end, body.players, now):
                raise error(409, "SLOT_CONFLICT", CONFLICT)
        else:
            await reserve(
                repo,
                booking,
                {**resource, "exclusive": True} if block else resource,
                start,
                end,
                state,
                now,
                expires_at,
            )
        await repo.insert("bookings", booking)
        await event(
            repo,
            booking,
            "booking.blocked" if block else "booking.created",
            user["_id"] if internal else identity,
        )
        return booking

    try:
        return await transaction(db, work)
    except DuplicateKeyError:
        previous = await TenantRepository(db, tenant_id).one("bookings", **criteria)
        if (
            previous
            and previous["request_fingerprint"] == fingerprint
            and previous["venue_id"] == venue["_id"]
        ):
            return previous
        raise error(409, "SLOT_CONFLICT", CONFLICT) from None


STATE_ACTIONS = {
    "accept": (PENDING, "CONFIRMED"),
    "reject": (PENDING, "REJECTED"),
    "cancel": (CHANGEABLE, "CANCELLED"),
    "check_in": ({"CONFIRMED"}, "CHECKED_IN"),
    "start": ({"CHECKED_IN"}, "IN_PROGRESS"),
    "complete": ({"IN_PROGRESS"}, "COMPLETED"),
    "no_show": ({"CONFIRMED"}, "NO_SHOW"),
    "expire": (PENDING, "EXPIRED"),
    "unblock": ({"BLOCKED"}, "CANCELLED"),
}


async def transition(db, tenant_id, booking_id, action, reason="", *, user=None, identity=None):
    async def work(session):
        repo = TenantRepository(db, tenant_id, session)
        booking = await repo.one("bookings", _id=booking_id, **({"identity": identity} if identity else {}))
        if not booking:
            raise error(404, "BOOKING_NOT_FOUND", "This booking could not be found.")
        if user:
            context = await tenant_context(db, tenant_id, user, session, allow_suspended=action == "cancel")
            if action == "unblock":
                context.require("resources.manage", "resources")
            else:
                context.require(f"bookings.{action}", "bookings")
            if not context.permits_booking(booking):
                raise error(404, "BOOKING_NOT_FOUND", "This booking could not be found.")
        elif identity and action != "cancel":
            raise error(403, "FORBIDDEN", "You cannot perform this booking action.")
        elif not identity and not user and action != "expire":
            raise error(403, "FORBIDDEN", "This action requires an authorized actor.")
        previous = booking["status"]
        permitted, next_status = STATE_ACTIONS[action]
        if previous == next_status:
            return booking
        if previous not in permitted:
            if action == "expire":
                return booking
            raise error(409, "BOOKING_STATE", "This action is unavailable for the current booking status.")
        now = utcnow()
        expired = booking["expires_at"] and booking["expires_at"] <= now
        if action == "expire" and not expired:
            return booking
        if action == "accept":
            if expired:
                raise error(409, "BOOKING_EXPIRED", "The approval or hold deadline has passed.")
            _, resource = await venue_resource(repo, booking["venue_id"], booking["resource_id"])
            selection = SlotInput(
                resource_id=booking["resource_id"],
                sport=booking["sport"],
                start=booking["start"],
                minutes=booking["pricing"]["minutes"],
                players=booking["players"],
            )
            start, end = boundaries(selection, resource, now)
            await guard_tenant(db, tenant_id, booking["mode"], session)
            await guard_resource(repo, resource)
            await reserve(repo, booking, resource, start, end, "CONFIRMED", now, replacing=True)
        if action in {"cancel", "reject", "expire", "unblock"}:
            if action == "cancel" and (booking["start"] <= now or booking["payment_status"] != "UNPAID"):
                raise error(409, "CANCELLATION_POLICY", "This reservation needs assistance to cancel.")
            await repo.remove("slot_locks", {"booking_id": booking_id})
        if action in {"check_in", "no_show", "start", "complete"}:
            earliest = booking["start"] - timedelta(minutes=30) if action == "check_in" else booking["start"]
            if now < earliest:
                raise error(409, "TOO_EARLY", "This action is unavailable until the scheduled session.")
        changes = {"status": next_status, "expires_at": None, "updated_at": now}
        await repo.patch("bookings", {"_id": booking_id}, changes, increment={"version": 1})
        updated = {**booking, **changes}
        await event(
            repo,
            updated,
            f"booking.{action}",
            user["_id"] if user else identity or "system",
            previous=previous,
            reason=reason,
        )
        return updated

    try:
        return await transaction(db, work)
    except DuplicateKeyError:
        raise error(409, "SLOT_CONFLICT", CONFLICT) from None


async def move(db, tenant_id, booking_id, body, *, user=None, identity=None):
    async def work(session):
        repo = TenantRepository(db, tenant_id, session)
        booking = await repo.one("bookings", _id=booking_id, **({"identity": identity} if identity else {}))
        if not booking:
            raise error(404, "BOOKING_NOT_FOUND", "This booking could not be found.")
        if user:
            context = await tenant_context(db, tenant_id, user, session)
            context.require("bookings.reschedule", "bookings")
            if not context.permits_booking(booking):
                raise error(404, "BOOKING_NOT_FOUND", "This booking could not be found.")
        now = utcnow()
        if (
            booking["status"] != "CONFIRMED"
            or booking["start"] <= now
            or booking["payment_status"] != "UNPAID"
        ):
            raise error(409, "BOOKING_STATE", "Only future unpaid confirmed reservations can be changed.")
        if identity and booking["mode"] != "instant":
            raise error(
                403, "OWNER_APPROVAL_REQUIRED", "Ask the venue to change an owner-approved reservation."
            )
        if await repo.one("invoices", booking_id=booking_id):
            raise error(409, "INVOICED_BOOKING", "Contact the venue to change an invoiced reservation.")
        _, resource = await venue_resource(repo, booking["venue_id"], booking["resource_id"])
        selection = SlotInput(
            resource_id=resource["_id"],
            sport=booking["sport"],
            start=body.start,
            minutes=body.minutes,
            players=booking["players"],
        )
        start, end = boundaries(selection, resource, now)
        extending = start == booking["start"] and end > booking["end"]
        pricing = price(resource, booking["end"], end) if extending else price(resource, start, end)
        if extending:
            pricing = {
                **pricing,
                "total": pricing["total"] + booking["pricing"]["total"],
                "subtotal": pricing["subtotal"] + booking["pricing"]["subtotal"],
                "minutes": body.minutes,
                "extension_total": pricing["total"],
            }
        verify_quote(body.quote, signature(selection, booking["venue_id"], start, end, pricing))
        await guard_tenant(db, tenant_id, booking["mode"], session)
        await guard_resource(repo, resource)
        await reserve(repo, booking, resource, start, end, "CONFIRMED", now, replacing=True)
        changes = {
            "start": start,
            "end": end,
            "pricing": pricing,
            "updated_at": now,
            "pricing_history": [*booking.get("pricing_history", []), booking["pricing"]],
        }
        await repo.patch("bookings", {"_id": booking_id}, changes, increment={"version": 1})
        result = {**booking, **changes}
        await event(
            repo,
            result,
            "booking.extended" if extending else "booking.rescheduled",
            user["_id"] if user else identity,
            previous=booking["status"],
        )
        return result

    try:
        return await transaction(db, work)
    except DuplicateKeyError:
        raise error(409, "SLOT_CONFLICT", CONFLICT) from None
