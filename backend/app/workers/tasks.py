import asyncio
from datetime import timedelta

from celery import Celery
from pymongo import ReturnDocument

from ..core.config import settings
from ..core.database import clients, new_id, utcnow
from ..modules.booking_engine import transition

celery = Celery("sportiva", broker=settings().redis_url)
celery.conf.update(
    task_ignore_result=True,
    worker_enable_remote_control=False,
    broker_transport_options={"global_keyprefix": "sportiva:"},
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    beat_schedule={
        "expire-holds": {"task": "sportiva.expire_holds", "schedule": 15.0},
        "publish-events": {"task": "sportiva.publish_events", "schedule": 3.0},
    },
)


async def expire():
    mongo, db, cache = clients()
    try:
        async for record in db.bookings.find(
            {"status": {"$in": ["HELD", "PENDING_APPROVAL"]}, "expires_at": {"$lte": utcnow()}},
            {"tenant_id": 1},
        ).limit(250):
            await transition(db, record["tenant_id"], record["_id"], "expire")
    finally:
        await mongo.close()
        await cache.aclose()


async def publish():
    mongo, db, cache = clients()
    try:
        for _ in range(200):
            now = utcnow()
            lease = new_id()
            record = await db.outbox.find_one_and_update(
                {"published_at": None, "$or": [{"lease_until": None}, {"lease_until": {"$lt": now}}]},
                {"$set": {"lease": lease, "lease_until": now + timedelta(minutes=2)}},
                return_document=ReturnDocument.AFTER,
            )
            if not record:
                break
            await cache.publish(
                f"sportiva:availability:{record['tenant_id']}:{record['venue_id']}", record["_id"]
            )
            await db.outbox.update_one(
                {"_id": record["_id"], "tenant_id": record["tenant_id"], "lease": lease},
                {"$set": {"published_at": utcnow()}, "$unset": {"lease": "", "lease_until": ""}},
            )
    finally:
        await mongo.close()
        await cache.aclose()


@celery.task(name="sportiva.expire_holds")
def expire_holds():
    asyncio.run(expire())


@celery.task(name="sportiva.publish_events")
def publish_events():
    asyncio.run(publish())
