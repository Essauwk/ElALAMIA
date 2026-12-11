# Isolated physical pilot

From the repository root, start a fresh runtime in PowerShell.

    $env:ALALAMIA_DATA_DIR = ".runtime/pilot-$([guid]::NewGuid())"
    $env:ALALAMIA_DEV_PORTS = "14170,15173,15174,15175"
    $env:ALALAMIA_STAFF_TOKENS = (@{([guid]::NewGuid().ToString('N'))='owner';([guid]::NewGuid().ToString('N'))='finance-manager'} | ConvertTo-Json -Compress)
    npm.cmd run dev

Keep the token map private. Use the seeded restaurant and zone. Enroll only the two nominated synthetic riders, R-101 and R-102. Leave the extra simulator riders off shift. Enter management-approved test pricing and set up a cash and a prepaid synthetic receipt. Use the staff enrollment endpoint to issue a one-use code for each rider. Postman desktop uses http://127.0.0.1:14170/api.

For two pre-provisioned password accounts, run these commands from the repository root. The helper always creates a new runtime containing just R-101 and R-102. Give each rider only their own credential. Keep the private credential file outside the handoff archive.

    $pilot = node scripts/prepare-mobile-pilot.mjs
    $private = Get-Content (Join-Path $pilot 'private-credentials.json') -Raw | ConvertFrom-Json
    $env:ALALAMIA_DATA_DIR = $pilot
    $env:ALALAMIA_DEV_PORTS = '14170,15173,15174,15175'
    $env:ALALAMIA_DATABASE_URL = ''
    $env:ALALAMIA_STAFF_TOKENS = (@{($private.ownerToken)='owner';($private.financeToken)='finance-manager'} | ConvertTo-Json -Compress)
    npm.cmd run dev

For each rider, call the normal login endpoint with the assigned ID, password, and a unique device ID. The pregenerated accounts do not require a one-time code unless reset by the owner.

On a physical phone, 127.0.0.1 refers to the phone. Before launch, set ALALAMIA_MOBILE_TLS_HOST to the development computer’s private IPv4 address, set ALALAMIA_MOBILE_TLS_PORT to 8443, and set ALALAMIA_MOBILE_TLS_CERT and ALALAMIA_MOBILE_TLS_KEY to absolute PEM file paths. Use a certificate with an IP subject alternative name and a CA trusted by the test devices. Keep certificate validation enabled. Restrict inbound TCP 8443 to pilot devices on the test network. Leave router port forwarding disabled. The device then connects to https://<private-ip>:8443/api and wss://<private-ip>:8443/api/v1/rider/live. Only rider v1 reaches this listener. Management, restaurant, worker and simulator routes remain on the existing ports.

Production uses HTTPS and WebSocket forwarding, with management and worker routes restricted to trusted networks. See the [deployment guide](../deployment.md) for PostgreSQL configuration and cutover. Managed staff identity integration remains pending.

## Field checklist

1. Provision the actual Android or iOS build and register its push token.
2. Upload a synthetic receipt from the restaurant. Confirm notification to the eligible rider and verify the second rider cannot accept the same offer.
3. Accept, publish actual GPS, and confirm tracking shows the rider approaching. Record restaurant arrival and pickup.
4. Navigate to the agreed synthetic destination and confirm delivery. Run both prepaid and cash. Record cash collection for the cash run.
5. Reconcile the rider wallet, restaurant balance, and company journal. Post the rider settlement and verify availability when the rider is in-zone.
6. Exercise GPS permission loss, background resume, disconnect, token refresh, offer expiry and return to the restaurant. Record timestamps and order IDs.

Physical verification requires the actual integration build, provider credentials, a trusted certificate and a controlled route.

## Runtime backup and restore

Stop the backend for the runtime you are copying. Use new sibling directories so the original remains available.

    node scripts/runtime-backup.mjs backup .runtime/pilot-instance .runtime/pilot-backup
    node scripts/runtime-backup.mjs restore .runtime/pilot-backup .runtime/pilot-restored

The copy covers operations, receipt data and private expense attachments. Verification checks file hashes and SQLite integrity. Store backups in protected storage because they contain credentials and business records. Start an isolated instance against the restored directory before selecting it for cutover.
