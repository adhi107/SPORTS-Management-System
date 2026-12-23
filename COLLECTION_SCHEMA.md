# Collection schema

Every tenant-owned operational record contains an immutable string `tenant_id` at the repository boundary.

| Collection | Important fields |
| --- | --- |
| `tenants` | ID, slug, name, active status, enabled modules, booking modes, configuration revision |
| `users` | Verified normalized email, password hash, account status, platform permissions |
| `memberships`, `roles` | User and role IDs, tenant ID, permission strings, optional scope constraints |
| `branches`, `venues` | Branch ownership, venue details, GeoJSON point, publication status, timezone |
| `sports` | Slug, name, icon, image and activity |
| `resources` | Venue, modes, sports, hours, dated overrides, physical units, exclusivity, capacity, prices, version |
| `bookings` | Public reference, verified email, interval, status, payment state, immutable original price or audited revisions, request key |
| `slot_locks` | Physical unit, UTC quantum start and end, booking owner, confirmed or held state, optional expiry |
| `payments`, `refunds`, `invoices` | Booking reference, minor currency units, actor, durable time and issuing details |
| `outbox`, `audit_logs` | Booking lifecycle actions, actor, scoped resource and delivery bookkeeping |
| `sessions`, `challenges` | Hashed tokens or codes, actor or email, expiry, attempts and revocation state |
| `platform_config`, `platform_audit` | Public branding and audited platform changes |
| `plans`, `personas` | Reusable platform presets, available modules and booking modes, with monthly price and quotas on plans |

All actual times are BSON dates. Price rules use integer paise. TTL applies to auxiliary sessions and OTP records.
