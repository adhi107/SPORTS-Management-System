from types import SimpleNamespace

import pytest
from fastapi import HTTPException, Request
from test_booking_engine import prepare, request, selection

from app.core.database import new_id
from app.modules.booking_engine import StaffReservation, quote, submit, transition
from app.modules.bookings import (
    RefundInput,
    collect_payment,
    create_invoice,
    customer_invoice,
    owner_overview,
    record_refund,
)
from app.modules.management import VenueInput, add_venue
from app.repositories.tenant import TenantRepository

pytestmark = pytest.mark.replica


def api_request(db):
    return Request({"type": "http", "app": SimpleNamespace(state=SimpleNamespace(db=db))})


async def test_offline_payment_invoice_and_refund_are_scoped_and_idempotent(db):
    venue_id = "smash-sports-club"
    slot = selection(venue_id, "badminton")
    venue, signed = await prepare(db, venue_id, slot)
    booking = await request(db, venue, slot, signed)
    owner = await db.users.find_one({"_id": "owner-smash-sports"})
    tenant, booking_id = venue["tenant_id"], booking["_id"]
    req = api_request(db)
    collected = await collect_payment(tenant, booking_id, req, owner)
    assert collected["amount"] == booking["pricing"]["total"]
    assert await collect_payment(tenant, booking_id, req, owner) == collected

    invoice = await create_invoice(tenant, booking_id, req, owner)
    assert (await create_invoice(tenant, booking_id, req, owner))["_id"] == invoice["_id"]
    pdf = await customer_invoice(tenant, booking_id, req, booking["identity"])
    assert pdf.body.startswith(b"%PDF")
    with pytest.raises(HTTPException) as wrong:
        await customer_invoice(tenant, booking_id, req, "other@example.com")
    assert wrong.value.status_code == 404

    proof = RefundInput(reason="Cancelled by customer", reference="Venue receipt 42")
    refund = await record_refund(tenant, booking_id, proof, req, owner)
    assert (await record_refund(tenant, booking_id, proof, req, owner))["_id"] == refund["_id"]
    repo = TenantRepository(db, tenant)
    assert await repo.count("slot_locks", {"booking_id": booking_id}) == 0
    assert await repo.count("payments", {"booking_id": booking_id}) == 1
    assert await repo.count("refunds", {"booking_id": booking_id}) == 1
    assert await repo.count("invoices", {"booking_id": booking_id}) == 1
    restored = await repo.one("bookings", _id=booking_id)
    assert restored["status"] == "CANCELLED" and restored["payment_status"] == "REFUNDED"
    overview = await owner_overview(tenant, req, owner)
    assert overview["collected"] == refund["amount"] == overview["refunded"]


async def test_resource_quota_is_consumed_transactionally(db):
    import asyncio

    tenant = "smash-sports"
    owner = await db.users.find_one({"_id": "owner-smash-sports"})
    repo = TenantRepository(db, tenant)
    maximum = await repo.count("resources") + 1
    await db.tenants.update_one({"_id": tenant}, {"$set": {"max_resources": maximum}})
    body = VenueInput(
        name="Provisioned Courts",
        city="Bengaluru",
        area="Indiranagar",
        address="Main Road",
        sport="badminton",
        resource_name="Court 1",
        description="Indoor badminton facility",
        hourly_rate=60000,
        mode="instant",
        opens="06:00",
        closes="22:00",
    )
    results = await asyncio.gather(
        *(add_venue(tenant, body, api_request(db), owner) for _ in range(2)), return_exceptions=True
    )
    assert len([item for item in results if isinstance(item, dict)]) == 1
    assert [item.detail["code"] for item in results if isinstance(item, HTTPException)] == ["RESOURCE_QUOTA"]
    assert await repo.count("resources") == maximum


async def test_unentitled_staff_cannot_collect_even_with_booking_visibility(db):
    slot = selection("green-arena-turf", "cricket")
    venue, signed = await prepare(db, "green-arena-turf", slot)
    booking = await request(db, venue, slot, signed)
    tenant = venue["tenant_id"]
    owner = await db.users.find_one({"_id": "owner-green-arena"})
    await transition(db, tenant, booking["_id"], "accept", user=owner)
    await db.roles.update_one({"_id": f"{tenant}:owner"}, {"$pull": {"permissions": "payments.manage"}})
    with pytest.raises(HTTPException) as forbidden:
        await collect_payment(tenant, booking["_id"], api_request(db), owner)
    assert forbidden.value.status_code == 403


async def test_maintenance_wins_against_pending_approval_and_walk_ins_use_same_locks(db):
    venue_id = "green-arena-turf"
    slot = selection(venue_id, "cricket")
    tenant = "green-arena"
    venue, signed = await prepare(db, venue_id, slot)
    pending = await request(db, venue, slot, signed)
    owner = await db.users.find_one({"_id": "owner-green-arena"})
    actor = f"staff:{tenant}:{owner['_id']}"
    maintenance = StaffReservation(
        **slot.model_dump(), name="Turf equipment maintenance", request_key=new_id(), purpose="maintenance"
    )
    reserved = await submit(db, venue, maintenance, actor, user=owner)
    assert reserved["status"] == "BLOCKED"
    repo = TenantRepository(db, tenant)
    assert await repo.count("slot_locks", {"lock_type": "BLOCKED"}) == 4
    with pytest.raises(HTTPException) as conflict:
        await transition(db, tenant, pending["_id"], "accept", user=owner)
    assert conflict.value.status_code == 409
    await transition(db, tenant, reserved["_id"], "unblock", user=owner)

    walk_in = StaffReservation(
        **slot.model_dump(), name="Walk-in party", request_key=new_id(), purpose="walk-in"
    )
    confirmed = await submit(db, venue, walk_in, actor, user=owner)
    assert confirmed["status"] == "CONFIRMED"
    with pytest.raises(HTTPException) as hidden:
        await quote(db, venue, slot)
    assert hidden.value.status_code == 409
