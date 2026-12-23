from pymongo.errors import CollectionInvalid

TENANT_COLLECTIONS = (
    "memberships",
    "roles",
    "branches",
    "venues",
    "resources",
    "bookings",
    "slot_locks",
    "outbox",
    "invoices",
    "payments",
    "refunds",
    "audit_logs",
    "pricing_rules",
)


async def migrate(db):
    for collection in TENANT_COLLECTIONS:
        required = ["tenant_id"]
        properties = {"tenant_id": {"bsonType": "string", "minLength": 1}}
        if collection == "slot_locks":
            required += ["resource_id", "booking_id", "slot_start", "slot_end", "lock_type"]
            properties.update(
                {
                    "resource_id": {"bsonType": "string"},
                    "booking_id": {"bsonType": "string"},
                    "slot_start": {"bsonType": "date"},
                    "slot_end": {"bsonType": "date"},
                    "lock_type": {"enum": ["HELD", "CONFIRMED", "BLOCKED"]},
                    "expires_at": {"bsonType": ["date", "null"]},
                }
            )
        validator = {"$jsonSchema": {"bsonType": "object", "required": required, "properties": properties}}
        if collection in await db.list_collection_names(filter={"name": collection}):
            continue
        try:
            await db.create_collection(collection, validator=validator)
        except CollectionInvalid:
            pass

    await db.tenants.create_index("slug", unique=True)
    await db.sports.create_index("slug", unique=True)
    await db.users.create_index("email", unique=True)
    await db.memberships.create_index([("tenant_id", 1), ("user_id", 1)], unique=True)
    await db.memberships.create_index([("user_id", 1), ("tenant_id", 1)])
    await db.venues.create_index([("tenant_id", 1), ("slug", 1)], unique=True)
    await db.venues.create_index([("location", "2dsphere")], name="venue_geospatial")
    await db.venues.create_index([("published", 1), ("city", 1), ("sports", 1)])
    await db.resources.create_index([("tenant_id", 1), ("venue_id", 1), ("active", 1)])
    await db.slot_locks.create_index(
        [("tenant_id", 1), ("resource_id", 1), ("slot_start", 1)],
        unique=True,
        name="unique_resource_slot",
    )
    await db.slot_locks.create_index([("tenant_id", 1), ("booking_id", 1)])
    await db.bookings.create_index([("tenant_id", 1), ("status", 1), ("expires_at", 1)])
    await db.bookings.create_index([("tenant_id", 1), ("start", 1)])
    await db.bookings.create_index("start")
    await db.bookings.create_index([("tenant_id", 1), ("identity", 1), ("request_key", 1)], unique=True)
    await db.bookings.create_index([("identity", 1), ("start", -1)])
    await db.invoices.create_index([("tenant_id", 1), ("booking_id", 1)], unique=True)
    await db.refunds.create_index([("tenant_id", 1), ("booking_id", 1)], unique=True)
    for collection in ("payments", "refunds"):
        await db[collection].create_index([("tenant_id", 1), ("created_at", 1)])
        await db[collection].create_index("created_at")
    await db.outbox.create_index([("published_at", 1), ("lease_until", 1)])
    await db.sessions.create_index("expires_at", expireAfterSeconds=0)
    await db.sessions.create_index([("user_id", 1), ("family", 1)])
    await db.challenges.create_index("expires_at", expireAfterSeconds=0)
    await db.migrations.update_one({"_id": "001_initial"}, {"$setOnInsert": {"version": 1}}, upsert=True)
