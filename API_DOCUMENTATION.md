# API documentation

The OpenAPI definition is available at `/api/openapi.json` and interactive docs at `/api/docs`. API routes use `/api/v1`.

| Prefix | Workflow |
| --- | --- |
| `/auth` | Email/password, email challenges, verification, refresh, logout, account identity |
| `/public` | Branding, sports, locations, catalog, availability, quotes, booking requests, availability events |
| `/customer` | Verified booking history, cancellation, quote for a time change, rescheduling, invoice download |
| `/owner/{tenant_id}` | Bookings, approvals, walk-ins, maintenance blocks, overview metrics, venue publication, resource prices, at-venue payments, refunds and invoices |
| `/admin` | Organization listing, creation and configuration, platform branding, plan and persona presets |

Public booking submission includes a short-lived signed quote and a request key. Reusing the same key with the same selection returns the original reservation. A new overlapping exclusive booking returns 409. Protected calls use the browser session cookies and return 401 for missing authentication and 403 for denied entitlements. Responses carry `X-Request-ID`. See OpenAPI for request fields.
