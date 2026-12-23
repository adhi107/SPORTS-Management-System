# Database migrations

The API starts with the idempotent initial migration in `backend/app/migrations/schema.py`. It initializes validators for new tenant collections, indexes, and a version record. Existing validators require an explicit `collMod` migration if a subsequent version changes their rules.

For future migrations, start with a backup in staging. Add forward-safe fields, backfill in restartable batches, verify counts and document shapes, and update application reads before tightening validators. Test the migration against both a clean replica set and a previous-version copy. Run authoritative production schema changes with controlled credentials during deployment.
