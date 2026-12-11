# Controlled deployment

Use Node 24. The ordinary Windows startup is npm.cmd run dev and uses SQLite unless ALALAMIA_DATABASE_URL is supplied. Set NODE_ENV to production for controlled deployment. Dev impersonation and synthetic finance are disabled in production.

## PostgreSQL operations

Set ALALAMIA_DATABASE_URL to your provisioned PostgreSQL database URL. The adapter verifies TLS and accepts a private CA PEM path through ALALAMIA_POSTGRES_CA. Disposable local tests may opt into plaintext with ALALAMIA_POSTGRES_LOCAL_PLAINTEXT=1 and a loopback database. The runtime uses one writer lock and a revision check. Keep one backend per operations database. The startup migration in backend/migrations/001_operations.sql creates the JSONB operations aggregate. Orders, sessions, journals, and audit records are committed together. The receipt service retains its own SQLite database and private files. Keep its runtime directory on persistent protected storage.

For a cutover, stop the old backend, make and verify a runtime backup, and restore the receipt and attachment files to an unused runtime directory. Set the PostgreSQL URL for the empty target database and run the import explicitly before starting the backend.

    node scripts/runtime-backup.mjs backup .runtime/production .runtime/production-backup
    node scripts/runtime-backup.mjs restore .runtime/production-backup .runtime/production-restored
    node scripts/postgres-import.mjs .runtime/production-backup

The import refuses a target that already has operations. Verify aggregate totals and journal reports during a dry run using a synthetic copy before any live cutover. Take PostgreSQL-native backups in addition to protecting the receipt and attachment volume. Test restore to a fresh database before replacing any live configuration.

The local PostgreSQL verification uses a private disposable instance and runs the operations adapter and isolated finance HTTP smoke. To repeat it, install embedded-postgres under .runtime/pg-test-deps and run node scripts/postgres-smoke.mjs. The production dependency is the node-postgres driver. [Driver configuration](https://node-postgres.com/apis/client) and [disposable test runtime](https://github.com/leinelissen/embedded-postgres).

## Backend container

Build with docker build -f Dockerfile.backend -t alalamia-backend . from the repository root. Use a protected environment file and private runtime volume with write access for the container’s application user. Publish only to a host loopback port and terminate HTTPS at the reverse proxy.

    docker run --name alalamia-backend --env-file <protected-env-file> -p 127.0.0.1:4170:4170 -v alalamia-runtime:/app/runtime alalamia-backend

Proxy HTTP and WebSocket requests under the frontend origin. Set ALALAMIA_ADMIN_ORIGIN to that exact HTTPS origin and restrict staff and worker paths to management networks. Host the three build outputs separately. The simulator identity endpoint is disabled in production. Docker configuration has not been run against a Docker engine in this workspace.

## Operations checklist

- Confirm /api/health and /api/ready, HTTPS, WebSocket upgrades, and isolated admin access before enrolling pilot riders.
- Configure ALALAMIA_REQUEST_LOG=1 for structured request IDs, timings and response codes. Collect logs in your monitoring service. Logs exclude request bodies and credentials.
- Provision named staff identities. An owner issues or rotates a one-time code using POST /api/admin/staff-enrollment/{staffId} with a role. Use POST /api/admin/auth/enroll with staffId, deviceId, enrollmentCode and password. The Admin sign-in screen supports staff ID and password. The API supports refresh and logout. DELETE /api/admin/staff-enrollment/{staffId} revokes the account. Keep the environment owner bootstrap credentials protected, and follow your approved identity verification process before recovery.
- Configure separate Google browser map and server Routes credentials as applicable. Verify real road results in the pilot.
- Deploy the push worker after configuring its key and provider credentials. The worker reads candidates and acknowledges provider acceptance. Verify provider delivery and retry behavior on the actual app before field use.
- Exercise a restore and reconcile trial balance, restaurant payables and rider wallets before enabling live finance.
