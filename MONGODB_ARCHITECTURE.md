# MongoDB architecture

The API and Celery jobs use the official PyMongo Async driver. Startup checks for a writable replica set. The app uses snapshot reads and majority writes for multi-document transactions. All development data uses the `sportiva` database by default, and integration tests create and remove unique `sportiva_test_*` databases.

```mermaid
erDiagram
  TENANT ||--o{ BRANCH : manages
  TENANT ||--o{ MEMBERSHIP : has
  USER ||--o{ MEMBERSHIP : joins
  BRANCH ||--o{ VENUE : contains
  VENUE ||--o{ RESOURCE : offers
  RESOURCE ||--o{ BOOKING : receives
  BOOKING ||--o{ SLOT_LOCK : occupies
  BOOKING ||--o{ AUDIT_LOG : records
  BOOKING ||--o{ OUTBOX : emits
  BOOKING ||--o| PAYMENT : collects
  PAYMENT ||--o| REFUND : reverses
  BOOKING ||--o| INVOICE : documents
```

MongoDB Atlas replica sets are compatible with the application URI settings. The existing implementation uses shared collections and one database. Dedicated tenant database routing and multi-region distribution remain planned.
