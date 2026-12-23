# Security

The application uses Argon2id, short-lived signed access tokens, rotation of hashed refresh tokens, HTTP-only cookies, session revocation, expiring hashed OTPs, per-IP and per-email rate limiting, exact unsafe-request origin checks, structured errors, and a content security policy. Production mode rejects development seed settings, development verification codes, and HTTP public origins.

All owner mutations check server-side memberships and entitlements. Booking identities derive from verified session or guest credentials. Invoice access uses tenant plus verified customer or owner scope. Database filters are constructed from validated fields. TLS, private network routes, MongoDB least-privilege credentials, an audited secret store, and a supported Redis deployment are production deployment requirements.

Privileged MFA, production identity seeding, user-facing session history and account-deletion and export workflows still need implementation or verification. Schedule a security and privacy review before public onboarding.
