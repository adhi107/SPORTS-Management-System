# Deployment

Development on Windows uses the root setup script. Compose uses an isolated MongoDB replica set, Redis, FastAPI, Next.js, a worker, Beat, and Nginx. Keep the local Compose file limited to trusted development environments. It binds the published ports to loopback and uses unauthenticated local MongoDB.

For a staging deployment, run the backend and worker containers with an authenticated replica set, supported Redis, a secret-managed environment based on `.env.production.example`, an HTTPS gateway, service health probes, and restricted MongoDB/Redis network access. Use one active Celery Beat scheduler. Route public HTTP and WebSocket endpoints through the same origin. Verify the readiness probe, production-safe authentication configuration and mail delivery before onboarding.

The Docker build and topology are defined in source. Production deployments, observability dashboards, alerting, load testing, backup drills, and credentialed provider tests remain pending.
