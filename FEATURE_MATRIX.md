# Feature matrix

| Capability | Current scope |
| --- | --- |
| Public marketplace | City and sport filters, area text and indoor/outdoor search within the loaded page, geospatial API, live availability |
| Booking | Manual approval, approval with a hold, instant pay-at-venue, cancellation, supported owner and customer time changes |
| Inventory of time | Deterministic 15-minute lock units, conflict unit support, exclusive and fixed seat capacity |
| Guest bookings | Verified email ownership, guest history, automatic access through a verified account with the same email |
| Owner | Organization switch, KPI counts, bookings and approval queue, date-filtered agenda, walk-ins, maintenance blocks, venue creation, base and timed prices |
| Platform | Tenant creation and suspension, persona templates, configurable plans and resource quotas, supported module and booking-mode toggles, name/tagline/accent branding |
| Billing | Offline payment and refund recording, downloadable PDF invoices, integer-paise snapshots |
| Notifications | Email challenge provider, expiry worker, outbox delivery to public availability WebSocket |
| Mobile | Responsive web, PWA manifest and offline page, separate Capacitor Android client |
| Business modules | CRM, memberships, coaching, tournaments, equipment inventory, marketing, help desk, loyalty and waitlists remain planned |

## Permission matrix

| Action | Verified customer | Tenant owner template | Platform administrator |
| --- | --- | --- | --- |
| View a booking | Own verified email | Tenant and any assigned scope | Uses explicit tenant membership |
| Change a booking | Eligible instant reservations | Permission plus entitlement | Uses explicit tenant membership |
| Approve or reject | | Permission plus entitlement | Uses explicit tenant membership |
| Record payment or refund | | Finance permission plus payments entitlement | Uses explicit tenant membership |
| Issue invoice | | Invoice permission plus entitlement | Uses explicit tenant membership |
| Create or suspend an organization | | | Explicit platform capability |

Seed personas identify basic, professional, academy and enterprise organizations. Administrators can create and assign persona templates and subscription plans. The plan caps organization resource creation, and commercial collection and renewal remain planned. The development tenants have four implemented modules enabled and different default resource modes.
