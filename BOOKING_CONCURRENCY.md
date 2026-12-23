# Booking concurrency

Each 15-minute quantum acquires a unique lock for every physical unit used by the reservation. A whole field uses both half-field units. Two half-field reservations can coexist when they use distinct units. A shared activity assigns one physical seat unit per participant across the full interval. Different sports can map to the same resource units.

A transaction verifies entitlement and booking mode, guards tenant and resource configuration, checks live occupancy, reclaims expired holds, reserves units, updates the booking, and writes an outbox and audit entry. Availability treats expired holds as inactive immediately. Worker cleanup verifies current status and releases locks by booking ownership. Rescheduling releases and acquires locks in one transaction so conflicts roll back to the original booking.

```mermaid
stateDiagram-v2
  [*] --> PendingApproval
  [*] --> Held
  [*] --> Confirmed
  PendingApproval --> Confirmed
  Held --> Confirmed
  PendingApproval --> Rejected
  Held --> Rejected
  Held --> Expired
  PendingApproval --> Expired
  Confirmed --> Cancelled
  Confirmed --> CheckedIn
  Confirmed --> NoShow
  CheckedIn --> InProgress
  InProgress --> Completed
```

Driver transaction retries handle transient errors and unknown commit results. A duplicate lock returns HTTP 409. Booking request keys are scoped to the tenant and verified identity. The conservative tenant configuration guard serializes reservation mutations within a tenant. Measure write contention before weakening that guarantee. Shared seat assignment favors simple accounting and may reject a multi-quantum request if there are no seats continuously available across the interval.
