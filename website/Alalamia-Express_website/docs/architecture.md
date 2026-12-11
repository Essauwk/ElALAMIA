# Local architecture

The admin and restaurant apps are separate Vite entry points. Each proxies only its own API prefix. An internal per-launch key protects direct admin API calls, while the restaurant API selects the tenant from the bearer access code and scopes receipt and order operations on the server.

The HTTP API serializes synchronous state changes in a single process and writes operations snapshots through a temporary file and rename. The receipt module maintains its own files and exposes aggregate counts through a read-only interface. The local design does not provide multi-process persistence, distributed transactions, or production authentication.

Dispatch reserves a rider while an active offer exists. It ranks eligible on-shift riders with a fresh location inside an active restaurant zone by Haversine distance to the restaurant. A stale, offline, suspended, out-of-zone or over-limit rider cannot take a new assignment. Rejection and expiry exclude that rider for the current order. When no untried candidate is eligible, the order stays queued. Pickup ETA assumes straight-line travel at 7 m/s with a one-minute minimum. Actual delivery travel is measured from pickup to delivery.

The backend streams scoped WebSocket snapshots and also serves REST fallback. An active assigned rider position is available only to the order's restaurant and is removed when stale or delivered. Restaurant points, rider fixes and zone vertices share WGS84 decimal latitude and longitude as `{lat, lng}`.

On startup, the backend migrates legacy grid fields to labeled synthetic Cairo points and polygons, then saves the geographic model through the usual atomic snapshot write. It preserves saved geographic positions, GPS fixes, orders, wallets and identifiers. Migrated rider fixes remain stale until refreshed. An existing geographic restaurant with no saved address keeps its point and can have its address completed from the restaurant form.

The geofence records observed crossings while the rider is on shift. Its outside duration is elapsed wall-clock time between observed exit and return. Deliveries outside a zone produce alerts without financial consequences. The ETA provider and WhatsApp interface are available for later integration.

Local OCR runs in a Tesseract Node worker with bundled Arabic and English data. An independent receipt SQLite database owns extraction, history, tenant relationships and customers. It keeps receipt images separately from structured records and exposes aggregate and separately authenticated review operations. Dispatch stores only the receipt ID. The receipt-to-order link is repaired idempotently if the operations commit succeeds first.

Production integration needs individual authenticated identities, approved storage and backup policies, route-based ETAs and GPS, and a dispatch escalation path for exhausted orders. No external messages are sent by this MVP.
