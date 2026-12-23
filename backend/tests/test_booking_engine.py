import asyncio
from datetime import timedelta

import pytest
from fastapi import HTTPException

from app.core.database import new_id, utcnow
from app.core.security import tenant_context
from app.modules.booking_engine import (
    BookingInput,
    MoveInput,
    SlotInput,
    availability,
    boundaries,
    move,
    price,
    quote,
    submit,
    transition,
)
from app.modules.bookings import move_quote
from app.modules.catalog import public_venue
from app.repositories.tenant import TenantRepository

pytestmark = pytest.mark.replica


def selection(venue, sport, *, offset=0, minutes=60, players=1):
    point = (utcnow() + timedelta(days=2)).replace(hour=10, minute=0, second=0, microsecond=0)
    return SlotInput(
        resource_id=f"{venue}-1",
        sport=sport,
        start=point + timedelta(minutes=offset),
        minutes=minutes,
        players=players,
    )


async def prepare(db, venue_id, body):
    venue = await public_venue(db, venue_id)
    offer = await quote(db, venue, body)
    return venue, offer["token"]


async def request(db, venue, slot, token, index=0, key=None):
    return await submit(
        db,
        venue,
        BookingInput(**slot.model_dump(), quote=token, name=f"Player {index}", request_key=key or new_id()),
        f"player-{index}@sportiva.test",
    )


def outcomes(results):
    return [result for result in results if isinstance(result, dict)], [
        item.status_code if isinstance(item, HTTPException) else item
        for item in results
        if not isinstance(item, dict)
    ]


async def test_one_hundred_requests_confirm_only_one_exclusive_slot(db):
    slot = selection("smash-sports-club", "badminton")
    venue, signed = await prepare(db, "smash-sports-club", slot)
    results = await asyncio.gather(
        *(request(db, venue, slot, signed, index) for index in range(100)), return_exceptions=True
    )
    success, failed = outcomes(results)
    assert len(success) == 1
    assert failed == [409] * 99
    repo = TenantRepository(db, venue["tenant_id"])
    assert await repo.count("slot_locks") == 4
    assert await repo.count("bookings", {"status": "CONFIRMED"}) == 1


async def test_conflicting_owner_approvals_cross_sport_and_cancellation(db):
    slot = selection("green-arena-turf", "cricket")
    alternative = selection("green-arena-turf", "football", offset=45)
    venue, signed = await prepare(db, "green-arena-turf", slot)
    left = await request(db, venue, slot, signed, 1)
    _, signed = await prepare(db, venue["_id"], alternative)
    right = await request(db, venue, alternative, signed, 2)
    assert left["status"] == right["status"] == "PENDING_APPROVAL"
    repo = TenantRepository(db, venue["tenant_id"])
    assert await repo.count("slot_locks") == 0
    owner = await db.users.find_one({"_id": "owner-green-arena"})
    results = await asyncio.gather(
        *[
            transition(db, venue["tenant_id"], booking["_id"], "accept", user=owner)
            for booking in (left, right)
        ],
        return_exceptions=True,
    )
    confirmed, failed = outcomes(results)
    assert len(confirmed) == 1
    assert failed == [409]
    await transition(db, venue["tenant_id"], confirmed[0]["_id"], "cancel", user=owner)
    assert await repo.count("slot_locks") == 0
    rejected_id = (right if confirmed[0]["_id"] == left["_id"] else left)["_id"]
    assert (await transition(db, venue["tenant_id"], rejected_id, "reject", user=owner))[
        "status"
    ] == "REJECTED"


async def test_expired_holds_reclaimed_before_cleanup(db):
    slot = selection("victory-tennis-academy", "tennis")
    venue, signed = await prepare(db, "victory-tennis-academy", slot)
    first = await request(db, venue, slot, signed, 1)
    repo = TenantRepository(db, venue["tenant_id"])
    assert first["status"] == "HELD"
    with pytest.raises(HTTPException, match="SLOT_CONFLICT"):
        await quote(db, venue, slot)
    expired = utcnow() - timedelta(seconds=1)
    await db.slot_locks.update_many(
        repo.scope({"booking_id": first["_id"]}), {"$set": {"expires_at": expired}}
    )
    await repo.patch("bookings", {"_id": first["_id"]}, {"expires_at": expired})
    second = await request(db, venue, slot, signed, 2)
    await transition(db, venue["tenant_id"], first["_id"], "expire")
    assert await repo.count("slot_locks", {"booking_id": second["_id"]}) == 4
    assert (await repo.one("bookings", _id=first["_id"]))["status"] == "EXPIRED"


async def test_partial_overlap_and_failed_reschedule_keep_original_locks(db):
    slot = selection("smash-sports-club", "badminton")
    other = selection("smash-sports-club", "badminton", offset=60)
    target = selection("smash-sports-club", "badminton", offset=30)
    venue, signed = await prepare(db, "smash-sports-club", slot)
    _, other_token = await prepare(db, venue["_id"], other)
    _, target_token = await prepare(db, venue["_id"], target)
    first = await request(db, venue, slot, signed, 1)
    offer = await move_quote(db, venue["tenant_id"], first["_id"], target, identity=first["identity"])
    await request(db, venue, other, other_token, 2)
    with pytest.raises(HTTPException) as overlap:
        await request(db, venue, target, target_token, 3)
    assert overlap.value.status_code == 409
    with pytest.raises(HTTPException) as conflict:
        await move(
            db,
            venue["tenant_id"],
            first["_id"],
            MoveInput(start=target.start, minutes=60, quote=offer["token"]),
            identity=first["identity"],
        )
    assert conflict.value.status_code == 409
    repo = TenantRepository(db, venue["tenant_id"])
    original = await repo.one("bookings", _id=first["_id"])
    assert original["start"] == slot.start
    assert await repo.count("slot_locks", {"booking_id": first["_id"]}) == 4
    assert await repo.count("slot_locks") == 8


async def test_shared_capacity_and_conflicting_parent_child(db):
    slot = selection("smash-sports-club", "badminton", players=2)
    venue = await public_venue(db, "smash-sports-club")
    repo = TenantRepository(db, venue["tenant_id"])
    await repo.patch(
        "resources",
        {"_id": slot.resource_id},
        {"units": ["seat-a", "seat-b", "seat-c"], "exclusive": False, "capacity": 3},
    )
    _, signed = await prepare(db, venue["_id"], slot)
    single = selection(venue["_id"], "badminton")
    _, single_token = await prepare(db, venue["_id"], single)
    await request(db, venue, slot, signed, 1)
    await request(db, venue, single, single_token, 2)
    with pytest.raises(HTTPException) as capacity:
        await request(db, venue, single, single_token, 3)
    assert capacity.value.status_code == 409
    assert await repo.count("slot_locks") == 12

    full = selection(venue["_id"], "badminton", offset=120)
    half = full.model_copy(update={"resource_id": f"{venue['_id']}-2"})
    await repo.patch(
        "resources", {"_id": full.resource_id}, {"units": ["pitch-a", "pitch-b"], "exclusive": True}
    )
    await repo.patch("resources", {"_id": half.resource_id}, {"units": ["pitch-a"]})
    _, full_token = await prepare(db, venue["_id"], full)
    _, half_token = await prepare(db, venue["_id"], half)
    choices = await asyncio.gather(
        request(db, venue, full, full_token, 4),
        request(db, venue, half, half_token, 5),
        return_exceptions=True,
    )
    accepted, rejected = outcomes(choices)
    assert len(accepted) == 1 and rejected == [409]


async def test_price_version_quote_and_idempotency(db):
    slot = selection("smash-sports-club", "badminton")
    venue, signed = await prepare(db, "smash-sports-club", slot)
    repo = TenantRepository(db, venue["tenant_id"])
    await repo.patch("resources", {"_id": slot.resource_id}, {"hourly_rate": 60000}, increment={"version": 1})
    with pytest.raises(HTTPException) as invalid:
        await request(db, venue, slot, signed)
    assert invalid.value.detail["code"] == "QUOTE_CHANGED"
    _, fresh = await prepare(db, venue["_id"], slot)
    key = new_id()
    first, second = await asyncio.gather(
        request(db, venue, slot, fresh, key=key),
        request(db, venue, slot, fresh, key=key),
    )
    assert first["_id"] == second["_id"]
    assert first["pricing"]["total"] == 60000
    assert await repo.count("bookings") == 1
    await repo.patch("resources", {"_id": slot.resource_id}, {"hourly_rate": 85000}, increment={"version": 1})
    assert (await repo.one("bookings", _id=first["_id"]))["pricing"]["total"] == 60000


async def test_tenant_entitlements_and_customer_ownership(db):
    slot = selection("green-arena-turf", "cricket")
    venue, signed = await prepare(db, "green-arena-turf", slot)
    booking = await request(db, venue, slot, signed)
    wrong_owner = await db.users.find_one({"_id": "owner-smash-sports"})
    with pytest.raises(HTTPException) as wrong_tenant:
        await transition(db, venue["tenant_id"], booking["_id"], "accept", user=wrong_owner)
    assert wrong_tenant.value.status_code == 403
    wrong_repo = TenantRepository(db, "smash-sports")
    assert await wrong_repo.one("bookings", _id=booking["_id"]) is None
    assert not await (
        await db.bookings.aggregate([{"$match": wrong_repo.scope({"_id": booking["_id"]})}])
    ).to_list(1)
    with pytest.raises(HTTPException) as wrong_guest:
        await transition(db, venue["tenant_id"], booking["_id"], "cancel", identity="other@sportiva.test")
    assert wrong_guest.value.status_code == 404
    owner = await db.users.find_one({"_id": "owner-green-arena"})
    await db.tenants.update_one({"_id": venue["tenant_id"]}, {"$pull": {"modules": "bookings"}})
    context = await tenant_context(db, venue["tenant_id"], owner)
    with pytest.raises(HTTPException) as disabled:
        context.require("bookings.accept", "bookings")
    assert disabled.value.status_code == 403


async def test_availability_filters_and_extension_keeps_initial_price(db):
    slot = selection("smash-sports-club", "badminton")
    venue, signed = await prepare(db, "smash-sports-club", slot)
    booking = await request(db, venue, slot, signed)
    entries = await availability(db, venue, slot.resource_id, slot.start.date(), slot.sport, 60, 1)
    assert slot.start not in [entry["start"] for entry in entries]
    repo = TenantRepository(db, venue["tenant_id"])
    await repo.patch("resources", {"_id": slot.resource_id}, {"hourly_rate": 80000}, increment={"version": 1})
    extension = slot.model_copy(update={"minutes": 90})
    resource = await repo.one("resources", _id=slot.resource_id)
    start, end = boundaries(extension, resource, utcnow())
    assert price(resource, start, end)["total"] == 120000
    new_quote = await move_quote(
        db, venue["tenant_id"], booking["_id"], extension, identity=booking["identity"]
    )
    assert new_quote["pricing"]["total"] == 95000
    moved = await move(
        db,
        venue["tenant_id"],
        booking["_id"],
        MoveInput(start=extension.start, minutes=90, quote=new_quote["token"]),
        identity=booking["identity"],
    )
    assert moved["pricing"]["total"] == 95000
    assert await repo.count("slot_locks", {"booking_id": booking["_id"]}) == 6
