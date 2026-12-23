# Project status

Sportiva is a runnable development build with a complete public-booking-to-owner-approval workflow. The commercial production review remains open.

## Implemented and connected

- Next.js marketplace with city and sport discovery, venue details, reservation checkout, sign-in and registration, and customer booking history.
- Email challenge verification and mock delivery restricted to development. HTTP-only access and rotating refresh sessions, Argon2id, and per-identity rate limiting.
- Tenant-scoped owner access, module entitlement checks, platform tenant controls, persona and plan creation, and per-plan resource limits.
- MongoDB transaction booking with exclusive locks, shared seat units and physical conflict groups, temporary holds, approvals, instant at-venue bookings, walk-ins, and maintenance blocks.
- Pricing snapshots, timed rate rules, protected booking changes, at-venue payment and refund ledgers, and customer and owner PDF invoices.
- FastAPI, MongoDB replica-set setup, Redis, Celery and Beat, outbox-to-WebSocket delivery, Nginx, container definitions, and CI configuration.
- PWA manifest and offline screen. Separate packaged Capacitor client for venue browsing, customer booking, history, and owner approvals. Android project, adaptive icons, splash screen, network detection, native back handling and sharing.

## Database and verification

- Migration `001_initial` initializes validators and indexes. Development seed creates four sample organizations and six venues. Data lives in an isolated local MongoDB 8.2 replica set during development.
- All 12 MongoDB replica-set tests passed. The suite confirmed exactly one winner from 100 competing requests for the same exclusive slot and covers isolation, finance, capacity, approvals, configuration races, and rollback. See TESTING.md.
- An HTTP smoke test exercised guest verification, owner sign-in and approval, live slot removal, customer booking history, and cancellation through the local Next.js proxy.
- An independently verified customer account recovered reservations made as a guest with the same email. A separate session check verified refresh rotation and token-family revocation after replay.
- A MongoDB backup and restore exercise preserved a confirmed reservation, its four slot locks, and the unique index in a separate database.
- All four Playwright tests passed. They cover catalog filters, a 320 px viewport, automated marketplace accessibility, and the guest request through owner approval and customer cancellation. Next.js production builds, ESLint, and TypeScript checks ran locally.
- The standalone production web server displayed the catalog, exposed the install manifest, and served the offline fallback when the browser disconnected.
- The Capacitor client, Android debug APK, and unsigned release AAB built successfully. The debug APK targets the local API through the Android emulator. The release build check uses the example HTTPS API origin. Device-level flows and signed distribution remain unverified.
- Docker Compose is defined in source. This Windows environment has a Docker CLI but lacks a running engine and Compose plugin, so verification uses native local services.

## Remaining work

- Production identity and privacy features, including privileged MFA, individual session controls, deletion, and exports.
- Credentialed Razorpay/UPI, payment reconciliation and online refund execution, commission and settlement, recurring subscriptions, and nation-specific invoice requirements.
- Full venue configuration and calendar grid, configurable regions and domains, native push notifications and invoice handling, and automated booking lifecycle notifications beyond the WebSocket.
- Advanced modules, including coaching, full CRM, teams, tournaments, memberships, equipment, operations, loyalty and waitlists.
- Security review, infrastructure monitoring, production recovery exercises, realistic performance measurement, multi-node failover tests, and Android signed distribution.
- Production credentials, deployment, Play Store submission and approval remain outside the verified development build.

## Resume here

Start from the verified core and implement privileged MFA and administrator bootstrap. Then add a credentialed payment order and webhook reconciliation path with late-payment tests against the existing MongoDB lock engine. Continue from FEATURE_MATRIX.md and IMPLEMENTATION_PLAN.md.
