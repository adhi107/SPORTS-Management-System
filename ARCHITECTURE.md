# Sportiva architecture

Sportiva uses a Next.js marketplace and role-based workspaces, a modular FastAPI application, MongoDB as the booking and business system of record, and Redis for coordination. Celery handles time-based expiry and outbox delivery.

```mermaid
flowchart LR
  Browser --> Nginx
  Nginx --> NextJS[Next.js]
  Nginx --> API[FastAPI]
  API --> MongoDB[(MongoDB replica set)]
  API --> Redis[(Redis)]
  Beat[Celery Beat] --> Redis
  Redis --> Worker[Celery worker]
  Worker --> MongoDB
  Worker --> Redis
```

A user has platform capabilities or tenant memberships. A tenant has venue and resource records. The public catalog projects published venues for active organizations. Tenant writes use explicit tenant scope. A booking links to one venue and resource and can occupy several physical units, depending on configuration.

Booking, slot ownership, state history, tenant guards, and event outbox records commit together. Shared capacity uses preassigned physical seat units. Public availability treats an expired hold as reclaimable regardless of the cleanup schedule.

The default operating timezone for development venues is Asia/Kolkata. MongoDB stores UTC BSON dates and amounts in paise. Browser requests use the same public origin through Nginx or the development rewrite.
