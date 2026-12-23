# Testing

## Backend

```powershell
Set-Location backend
$env:SPORTIVA_TEST_MONGO='mongodb://127.0.0.1:27028/?replicaSet=rs0'
uv run --locked ruff check app tests
uv run --locked pytest -q
```

The tests create uniquely named disposable MongoDB databases. They verify concurrent exclusive requests, competing approvals across sports, hold reclamation before cleanup, overlapping booking rollback, reschedule rollback, conflict units, fixed capacity, idempotency, mutable prices with preserved historical values, isolation, entitlements, and extension pricing.

## Web

Start the seeded API and the Next.js server with Node 22. Playwright uses installed Edge on Windows if present, or the supplied Playwright Chromium. Then run `npm run lint`, `npm run typecheck`, `npm run build`, and `npm test` from `apps/web`. Browser tests cover real API data, responsive layout, automated accessibility, and guest-to-owner booking flow.

The standalone production build was also exercised in a browser with a controlled offline transition. The install manifest and network-failure fallback loaded from the packaged app.

## Further acceptance work

| Areas from the acceptance brief | Evidence |
| --- | --- |
| Concurrent exclusive requests, owner approval races, overlapping bookings, hold expiry, rejection and cancellation | MongoDB replica-set tests |
| Shared capacity, cross-sport conflicts, full-field and half-field conflicts, failed reschedule rollback | MongoDB replica-set tests |
| Cross-tenant isolation and aggregation, staff finance restrictions, disabled entitlements, concurrent resource limits | MongoDB replica-set tests |
| Booking idempotency, invalidated pricing quotes, repeat invoice or offline refund operations, invoice ownership | MongoDB replica-set tests |
| Guest-to-account linking, refresh rotation and replay revocation | HTTP smoke checks |
| Maintenance versus a pending request | MongoDB replica-set test |
| Mid-acquisition fault injection, extension conflicts, multitenant suspension and entitlement transition scenarios | Further verification needed |
| Primary election, payment gateway duplicate and late events, connection loss during online payment, private WebSocket authorization | Pending implementation or verification |

Exercise date and timezone edge cases, reliability under Redis or mail-provider failures, sustained load, and production disaster recovery before release. See PROJECT_STATUS.md for the current scope.
