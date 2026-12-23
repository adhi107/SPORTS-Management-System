# Tenant isolation

Tenant-owned reads and writes add `tenant_id` through `TenantRepository`. Mutations ignore client ownership fields and require a DB-backed membership and role. Permission checks also consider the module entitlement and scope restrictions. The public marketplace intentionally projects published active venues across tenants. Customer history intentionally queries by the verified identity, with no staff-only or unrelated identity fields.

Platform administration uses explicit authorization and audits account or configuration changes. The WebSocket publishes a generic availability-change signal for a public venue. The Redis topic derives its tenant and venue values from the published venue record, and the event contains no booking reference or customer PII.

The first report uses a scoped MongoDB match before grouping. Integration tests cover cross-tenant reads and commands, disabled modules, and unauthorized customer mutations. Dedicated database routing and a formal audit of all requested advanced workflows remain open.
