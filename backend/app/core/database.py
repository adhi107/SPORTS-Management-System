from datetime import UTC, datetime
from uuid import uuid4

from pymongo import AsyncMongoClient, ReadPreference
from pymongo.read_concern import ReadConcern
from pymongo.write_concern import WriteConcern
from redis.asyncio import Redis

from .config import settings


def utcnow():
    return datetime.now(UTC)


def new_id():
    return uuid4().hex


def clients():
    cfg = settings()
    mongo = AsyncMongoClient(cfg.mongodb_uri, tz_aware=True, serverSelectionTimeoutMS=5000)
    return mongo, mongo[cfg.mongodb_database], Redis.from_url(cfg.redis_url, decode_responses=True)


async def transaction(db, callback):
    async with db.client.start_session() as session:
        return await session.with_transaction(
            callback,
            read_concern=ReadConcern("snapshot"),
            write_concern=WriteConcern("majority"),
            read_preference=ReadPreference.PRIMARY,
        )
