import re
from collections import Counter
from datetime import UTC, datetime, time, timedelta
from datetime import date as calendar_date
from io import BytesIO
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen.canvas import Canvas

from ..core.database import new_id, transaction, utcnow
from ..core.errors import error
from ..core.security import platform_permission, require_user, tenant_context, token, verified_identity
from ..repositories.tenant import TenantRepository
from .auth import throttle
from .booking_engine import (
    ActionInput,
    BookingInput,
    MoveInput,
    SlotInput,
    StaffReservation,
    availability,
    boundaries,
    event,
    find_units,
    move,
    price,
    public_booking,
    quote,
    signature,
    submit,
    transition,
    venue_resource,
)
from .catalog import public_venue

router = APIRouter(tags=["bookings"])
User = Annotated[dict, Depends(require_user)]
Identity = Annotated[str, Depends(verified_identity)]


class BookingFilters(BaseModel):
    page: int = Field(default=1, ge=1, le=1000)
    status: str = Field(default="", max_length=40)
    q: str = Field(default="", max_length=80)
    venue: str = Field(default="", max_length=80)
    sport: str = Field(default="", max_length=50)
    payment: str = Field(default="", max_length=30)
    organization: str = Field(default="", max_length=80)
    date: calendar_date | None = None
    start: calendar_date | None = None
    end: calendar_date | None = None
    sort: Literal["latest", "soonest"] = "latest"
    upcoming: bool = False
    reservations_only: bool = False
    scheduled: bool = False

    def match(self, timezone, *, owner=False):
        filters = {
            key: value
            for key, value in (
                ("venue_id", self.venue),
                ("sport", self.sport),
                ("payment_status", self.payment),
            )
            if value
        }
        if self.status:
            filters["status"] = (
                {"$in": ["PENDING_APPROVAL", "HELD"]} if self.status == "PENDING" else self.status
            )
        start = self.date or self.start
        end = self.date or self.end
        if start and end and end < start:
            raise error(422, "BOOKING_DATES", "The end date must be on or after the start date.")
        if start:
            lower = datetime.combine(start, time.min, timezone).astimezone(UTC)
            if self.scheduled:
                filters["start"] = {"$gte": lower}
            else:
                filters["end"] = {"$gt": lower}
        if end:
            upper = datetime.combine(end, time.max, timezone).astimezone(UTC)
            filters.setdefault("start", {})["$lte"] = upper
        if self.upcoming:
            bounds = filters.setdefault("start", {})
            now = utcnow()
            bounds["$gte"] = max(now, bounds.get("$gte", now))
        if self.reservations_only:
            filters["source"] = {"$ne": "maintenance"}
        if term := self.q.strip():
            query = {"$regex": re.escape(term), "$options": "i"}
            fields = ["reference", "venue_name", "resource_name"]
            if owner:
                fields.append("name")
            filters["$or"] = [{field: query} for field in fields]
        return filters

    async def page_of(self, cursor):
        order = 1 if self.sort == "soonest" else -1
        rows = (
            await cursor.sort([("start", order), ("_id", order)])
            .skip((self.page - 1) * 50)
            .limit(51)
            .to_list(51)
        )
        return {"items": [public_booking(row) for row in rows[:50]], "has_more": len(rows) > 50}


@router.get("/public/venues/{venue_id}/availability")
async def slots(
    venue_id: str,
    request: Request,
    date: calendar_date,
    resource_id: str,
    sport: str,
    minutes: int = Query(60, ge=15, le=480, multiple_of=15),
    players: int = Query(1, ge=1, le=40),
):
    db = request.app.state.db
    venue = await public_venue(db, venue_id)
    return {"items": await availability(db, venue, resource_id, date, sport, minutes, players)}


@router.post("/public/venues/{venue_id}/quotes")
async def pricing_quote(venue_id: str, request: Request, body: SlotInput):
    db = request.app.state.db
    return await quote(db, await public_venue(db, venue_id), body)


@router.post("/public/venues/{venue_id}/bookings", status_code=201)
async def create_booking(venue_id: str, request: Request, body: BookingInput, identity: Identity):
    db = request.app.state.db
    if not body.name.strip() or len(body.name.strip()) < 2:
        raise error(422, "NAME_REQUIRED", "Enter the booking contact's name.")
    await throttle(request, f"sportiva:booking:ip:{request.client.host}", 160, 600)
    booking = await submit(db, await public_venue(db, venue_id), body, identity)
    return public_booking(booking)


@router.get("/customer/bookings")
async def customer_bookings(
    request: Request, identity: Identity, filters: Annotated[BookingFilters, Query()]
):
    match = filters.match(ZoneInfo("Asia/Kolkata"))
    return await filters.page_of(request.app.state.db.bookings.find({"identity": identity, **match}))


@router.post("/customer/{tenant_id}/bookings/{booking_id}/cancel")
async def customer_cancel(tenant_id: str, booking_id: str, request: Request, identity: Identity):
    return public_booking(
        await transition(request.app.state.db, tenant_id, booking_id, "cancel", identity=identity)
    )


def booking_scope(context):
    return {key: {"$in": values} for key, values in context.scope.items()}


@router.get("/owner/{tenant_id}/bookings")
async def owner_bookings(
    tenant_id: str,
    request: Request,
    user: User,
    filters: Annotated[BookingFilters, Query()],
):
    db = request.app.state.db
    context = await tenant_context(db, tenant_id, user)
    context.require("bookings.view", "bookings")
    timezone = ZoneInfo(context.tenant.get("timezone", "Asia/Kolkata"))
    match = {"$and": [booking_scope(context), filters.match(timezone, owner=True)]}
    repo = TenantRepository(db, tenant_id)
    return await filters.page_of(repo.find("bookings", match))


@router.get("/admin/bookings")
async def platform_bookings(request: Request, filters: Annotated[BookingFilters, Query()], user: User):
    platform_permission(user, "platform.manage")
    match = filters.match(ZoneInfo("Asia/Kolkata"), owner=True)
    if filters.organization:
        match["tenant_id"] = filters.organization
    return await filters.page_of(request.app.state.db.bookings.find(match))


@router.post("/owner/{tenant_id}/venues/{venue_id}/reservations", status_code=201)
async def staff_reservation(
    tenant_id: str, venue_id: str, body: StaffReservation, request: Request, user: User
):
    identity = f"staff:{tenant_id}:{user['_id']}"
    booking = await submit(
        request.app.state.db, {"_id": venue_id, "tenant_id": tenant_id}, body, identity, user=user
    )
    return public_booking(booking)


@router.get("/owner/{tenant_id}/overview")
async def owner_overview(tenant_id: str, request: Request, user: User):
    db = request.app.state.db
    context = await tenant_context(db, tenant_id, user)
    context.require("bookings.view", "bookings")
    repo = TenantRepository(db, tenant_id)
    match = {**booking_scope(context), "source": {"$ne": "maintenance"}}
    stages = [{"$match": repo.scope(match)}, {"$group": {"_id": "$status", "count": {"$sum": 1}}}]
    counts = Counter({row["_id"]: row["count"] async for row in await db.bookings.aggregate(stages)})
    total = sum(counts.values())
    upcoming = await repo.count("bookings", {**match, "status": "CONFIRMED", "start": {"$gte": utcnow()}})
    result = {
        "booking_count": total,
        "upcoming": upcoming,
        "pending": counts["PENDING_APPROVAL"] + counts["HELD"],
    }
    if (
        "payments" in context.tenant["modules"]
        and "payments.manage" in context.abilities
        and not context.scope
    ):
        stages = [
            {"$match": repo.scope({"method": "at_venue"})},
            {"$group": {"_id": None, "total": {"$sum": "$amount"}}},
        ]
        revenue = await (await db.payments.aggregate(stages)).to_list(1)
        result["collected"] = revenue[0]["total"] if revenue else 0
        stages = [
            {"$match": repo.scope({"status": "RECORDED"})},
            {"$group": {"_id": None, "total": {"$sum": "$amount"}}},
        ]
        refunds = await (await db.refunds.aggregate(stages)).to_list(1)
        result["refunded"] = refunds[0]["total"] if refunds else 0
    return result


@router.post("/owner/{tenant_id}/bookings/{booking_id}/actions")
async def owner_action(tenant_id: str, booking_id: str, body: ActionInput, request: Request, user: User):
    return public_booking(
        await transition(request.app.state.db, tenant_id, booking_id, body.action, body.reason, user=user)
    )


async def get_booking(
    db,
    tenant_id,
    booking_id,
    *,
    user=None,
    identity=None,
    permission="bookings.view",
    module="bookings",
    session=None,
):
    repo = TenantRepository(db, tenant_id, session)
    context = None
    if user:
        context = await tenant_context(db, tenant_id, user, session)
        context.require(permission, module)
    booking = await repo.one("bookings", _id=booking_id, **({"identity": identity} if identity else {}))
    if not booking or (context and not context.permits_booking(booking)):
        raise error(404, "BOOKING_NOT_FOUND", "This booking could not be found.")
    return repo, booking


@router.get("/owner/{tenant_id}/bookings/{booking_id}")
async def owner_booking_detail(tenant_id: str, booking_id: str, request: Request, user: User):
    _, booking = await get_booking(request.app.state.db, tenant_id, booking_id, user=user)
    return public_booking(booking)


@router.get("/customer/{tenant_id}/bookings/{booking_id}")
async def customer_booking_detail(tenant_id: str, booking_id: str, request: Request, identity: Identity):
    _, booking = await get_booking(request.app.state.db, tenant_id, booking_id, identity=identity)
    return public_booking(booking)


@router.get("/admin/bookings/{tenant_id}/{booking_id}")
async def platform_booking_detail(tenant_id: str, booking_id: str, request: Request, user: User):
    platform_permission(user, "platform.manage")
    repo = TenantRepository(request.app.state.db, tenant_id)
    booking = await repo.one("bookings", _id=booking_id)
    if not booking:
        raise error(404, "BOOKING_NOT_FOUND", "This booking could not be found.")
    return public_booking(booking)


async def move_quote(db, tenant_id, booking_id, body, **actor):
    repo, booking = await get_booking(db, tenant_id, booking_id, **actor)
    _, resource = await venue_resource(repo, booking["venue_id"], booking["resource_id"])
    if (body.sport, body.players, body.resource_id) != (
        booking["sport"],
        booking["players"],
        booking["resource_id"],
    ):
        raise error(422, "MOVE_SELECTION", "Choose a new time for the existing reservation.")
    start, end = boundaries(body, resource, utcnow())
    if not await find_units(repo, resource, start, end, booking["players"], utcnow(), booking["_id"]):
        raise error(409, "SLOT_CONFLICT", "This time is no longer available.")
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
    return {
        "pricing": pricing,
        "token": token(
            "quote",
            resource["_id"],
            timedelta(minutes=10),
            selection=signature(body, booking["venue_id"], start, end, pricing),
        ),
    }


@router.post("/owner/{tenant_id}/bookings/{booking_id}/move-quote")
async def owner_move_quote(tenant_id: str, booking_id: str, body: SlotInput, request: Request, user: User):
    return await move_quote(
        request.app.state.db, tenant_id, booking_id, body, user=user, permission="bookings.reschedule"
    )


@router.post("/owner/{tenant_id}/bookings/{booking_id}/move")
async def owner_move(tenant_id: str, booking_id: str, body: MoveInput, request: Request, user: User):
    return public_booking(await move(request.app.state.db, tenant_id, booking_id, body, user=user))


@router.post("/customer/{tenant_id}/bookings/{booking_id}/move-quote")
async def customer_move_quote(
    tenant_id: str, booking_id: str, body: SlotInput, request: Request, identity: Identity
):
    return await move_quote(request.app.state.db, tenant_id, booking_id, body, identity=identity)


@router.post("/customer/{tenant_id}/bookings/{booking_id}/move")
async def customer_move(
    tenant_id: str, booking_id: str, body: MoveInput, request: Request, identity: Identity
):
    return public_booking(await move(request.app.state.db, tenant_id, booking_id, body, identity=identity))


@router.post("/owner/{tenant_id}/bookings/{booking_id}/collect")
async def collect_payment(tenant_id: str, booking_id: str, request: Request, user: User):
    db = request.app.state.db

    async def work(session):
        repo, booking = await get_booking(
            db,
            tenant_id,
            booking_id,
            user=user,
            permission="payments.manage",
            module="payments",
            session=session,
        )
        existing = await repo.one("payments", _id=f"offline:{booking_id}")
        if existing:
            return {"payment_status": "PAID", "amount": existing["amount"]}
        if booking["status"] not in {"CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"}:
            raise error(409, "BOOKING_STATE", "Payment can only be recorded for an accepted booking.")
        if booking["payment_status"] != "UNPAID":
            raise error(409, "PAYMENT_STATE", "This booking already has a payment record.")
        amount = booking["pricing"]["total"]
        await repo.insert(
            "payments",
            {
                "_id": f"offline:{booking_id}",
                "booking_id": booking_id,
                "amount": amount,
                "currency": "INR",
                "method": "at_venue",
                "created_at": utcnow(),
                "recorded_by": user["_id"],
            },
        )
        await repo.patch(
            "bookings", {"_id": booking_id}, {"payment_status": "PAID"}, increment={"version": 1}
        )
        await event(repo, booking, "payment.collected", user["_id"], previous=booking["status"])
        return {"payment_status": "PAID", "amount": amount}

    return await transaction(db, work)


class RefundInput(BaseModel):
    reason: str = Field(min_length=3, max_length=300)
    reference: str = Field(min_length=3, max_length=100)


@router.post("/owner/{tenant_id}/bookings/{booking_id}/refund")
async def record_refund(tenant_id: str, booking_id: str, body: RefundInput, request: Request, user: User):
    db = request.app.state.db
    if len(body.reason.strip()) < 3 or len(body.reference.strip()) < 3:
        raise error(422, "REFUND_DETAILS", "Enter a refund reason and an external reference.")

    async def work(session):
        repo, booking = await get_booking(
            db,
            tenant_id,
            booking_id,
            user=user,
            permission="payments.manage",
            module="payments",
            session=session,
        )
        existing = await repo.one("refunds", booking_id=booking_id)
        if existing:
            if existing["reference"] != body.reference.strip() or existing["reason"] != body.reason.strip():
                raise error(409, "ALREADY_REFUNDED", "A refund has already been recorded for this booking.")
            return existing
        payment = await repo.one("payments", _id=f"offline:{booking_id}", booking_id=booking_id)
        if booking["payment_status"] != "PAID" or not payment:
            raise error(409, "REFUND_UNAVAILABLE", "This booking has no eligible at-venue payment.")
        if booking["status"] in {"CHECKED_IN", "IN_PROGRESS"}:
            raise error(409, "SESSION_ACTIVE", "Complete the active session before recording a refund.")
        now = utcnow()
        refund = {
            "_id": new_id(),
            "booking_id": booking_id,
            "payment_id": payment["_id"],
            "amount": payment["amount"],
            "currency": payment["currency"],
            "reason": body.reason.strip(),
            "reference": body.reference.strip(),
            "status": "RECORDED",
            "method": "at_venue",
            "created_at": now,
            "recorded_by": user["_id"],
        }
        updates = {"payment_status": "REFUNDED", "updated_at": now}
        if booking["status"] == "CONFIRMED" and booking["start"] > now:
            updates["status"] = "CANCELLED"
            await repo.remove("slot_locks", {"booking_id": booking_id})
        await repo.patch("bookings", {"_id": booking_id}, updates, increment={"version": 1})
        await repo.insert("refunds", refund)
        await event(
            repo,
            {**booking, **updates},
            "payment.refund_recorded",
            user["_id"],
            previous=booking["status"],
            reason=body.reason.strip(),
        )
        return refund

    return await transaction(db, work)


@router.post("/owner/{tenant_id}/bookings/{booking_id}/invoice")
async def create_invoice(tenant_id: str, booking_id: str, request: Request, user: User):
    db = request.app.state.db

    async def work(session):
        repo, booking = await get_booking(
            db,
            tenant_id,
            booking_id,
            user=user,
            permission="invoices.manage",
            module="invoices",
            session=session,
        )
        invoice = await repo.one("invoices", booking_id=booking_id)
        if invoice:
            return invoice
        if booking["payment_status"] != "PAID":
            raise error(409, "PAYMENT_REQUIRED", "Record payment before issuing an invoice.")
        identifier = new_id()
        invoice = {
            "_id": identifier,
            "booking_id": booking_id,
            "number": "INV-" + identifier[:12].upper(),
            "pricing": booking["pricing"],
            "name": booking["name"],
            "venue": booking["venue_name"],
            "resource": booking["resource_name"],
            "booking_reference": booking["reference"],
            "created_at": utcnow(),
        }
        await repo.patch(
            "bookings", {"_id": booking_id}, {"invoice_number": invoice["number"]}, increment={"version": 1}
        )
        await repo.insert("invoices", invoice)
        await event(repo, booking, "invoice.issued", user["_id"], previous=booking["status"])
        return invoice

    return await transaction(db, work)


def invoice_document(invoice):
    stream = BytesIO()
    canvas = Canvas(stream, pagesize=A4)
    width, height = A4
    canvas.setTitle(invoice["number"])
    canvas.setFillColor(HexColor("#14392E"))
    canvas.rect(0, height - 155, width, 155, fill=1, stroke=0)
    canvas.setFillColor(HexColor("#FFFFFF"))
    canvas.setFont("Helvetica-Bold", 29)
    canvas.drawString(48, height - 70, "Booking invoice")
    canvas.setFont("Helvetica", 12)
    canvas.drawString(50, height - 104, invoice["number"])
    canvas.setFillColor(HexColor("#14211B"))
    canvas.setFont("Helvetica", 12)
    lines = [
        invoice["venue"],
        invoice["resource"],
        f"Billed to {invoice['name']}",
        f"Booking {invoice['booking_reference']}",
        f"Issued {invoice['created_at'].date().isoformat()}",
    ]
    for position, line in enumerate(lines):
        canvas.drawString(50, height - 215 - position * 25, line[:90])
    major, minor = divmod(invoice["pricing"]["total"], 100)
    canvas.setFont("Helvetica-Bold", 18)
    canvas.drawString(50, height - 375, f"Total paid   INR {major:,}.{minor:02d}")
    canvas.save()
    return Response(
        stream.getvalue(),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{invoice["number"]}.pdf"',
            "Cache-Control": "private, no-store",
        },
    )


@router.get("/customer/{tenant_id}/bookings/{booking_id}/invoice")
async def customer_invoice(tenant_id: str, booking_id: str, request: Request, identity: Identity):
    repo, _ = await get_booking(request.app.state.db, tenant_id, booking_id, identity=identity)
    invoice = await repo.one("invoices", booking_id=booking_id)
    if not invoice:
        raise error(404, "INVOICE_NOT_FOUND", "An invoice has not been issued for this booking.")
    return invoice_document(invoice)


@router.get("/owner/{tenant_id}/bookings/{booking_id}/invoice")
async def owner_invoice(tenant_id: str, booking_id: str, request: Request, user: User):
    repo, _ = await get_booking(
        request.app.state.db,
        tenant_id,
        booking_id,
        user=user,
        permission="invoices.manage",
        module="invoices",
    )
    invoice = await repo.one("invoices", booking_id=booking_id)
    if not invoice:
        raise error(404, "INVOICE_NOT_FOUND", "An invoice has not been issued for this booking.")
    return invoice_document(invoice)
