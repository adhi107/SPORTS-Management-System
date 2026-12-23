# Database backup and restore

Use a managed MongoDB snapshot or a replica-set compatible database-tools installation. Store backups in an encrypted, access-controlled destination. Keep application keys and deployment configuration in the corresponding secret backup procedure. Redis state is reconstructable from MongoDB except for in-flight queue delivery and rate counters.

For a quiesced local replica set, use the URI for the intended environment and a named archive.

```powershell
mongodump --uri "$env:MONGODB_URI" --db sportiva --gzip --archive=sportiva.archive.gz
mongorestore --uri "$env:SPORTIVA_RESTORE_URI" --gzip --archive=sportiva.archive.gz --nsFrom 'sportiva.*' --nsTo 'sportiva_restore.*'
```

Use a separate restore target and verify venue, booking, lock, invoice, and audit counts before routing traffic. Check a future confirmed booking against restored availability.

A local backup and restore exercise used MongoDB Database Tools with the development replica set. The restored database preserved a confirmed future booking, its four 15-minute slot locks, and the unique slot index. Restored public availability continued to exclude the booked time. Production snapshot scheduling and recovery objectives remain pending.
