# Index strategy

| Query or guarantee | Index |
| --- | --- |
| Exclusive ownership per physical unit | Unique `slot_locks(tenant_id, resource_id, slot_start)` |
| Release by booking ID | `slot_locks(tenant_id, booking_id)` |
| Booking submission idempotency | Unique `bookings(tenant_id, identity, request_key)` |
| Identity history | `bookings(identity, start desc)` |
| Tenant browsing and expiration | `bookings(tenant_id, start)` and `bookings(tenant_id, status, expires_at)` |
| Venue publication and city/sport | `venues(published, city, sports)` |
| Nearby search | `venues.location` 2dsphere |
| Invoice and offline full refund uniqueness | Unique respective `(tenant_id, booking_id)` keys |
| Auxiliary expiry | TTL on `sessions.expires_at` and `challenges.expires_at` |
| Outbox delivery | `outbox(published_at, lease_until)` |

Index definitions live in the initial migration. Examine execution plans before introducing high-cardinality search or additional reporting indexes.
