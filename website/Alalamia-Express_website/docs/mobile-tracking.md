# Rider mobile tracking

Base HTTP URL for the local backend is `http://127.0.0.1:4170/api`. The backend is bound to loopback. Use a same-host mobile emulator or a separately configured development gateway. Production requires TLS and a rider identity provider.

## Authentication

For local integration, set `ALALAMIA_RIDER_TOKENS` in the ignored root `.env.local` and restart `npm.cmd run dev`. The value is a JSON mapping from rider IDs to distinct random bearer tokens of at least 16 characters. The backend resolves Rider ID from the token and ignores IDs in incoming payloads. Use `Authorization: Bearer <rider token>` for HTTP and for native WebSocket requests. Replace the configured local mapping with a real identity provider before deployment.

## HTTP

`PUT /api/rider/location` receives a GPS fix. `lat` and `lng` are decimal degrees, `accuracy` is meters, `heading` is clockwise degrees from north, `speed` is m/s, and `timestamp` is Unix milliseconds. Replace the sample timestamp with the current fix time.

```json
{"lat":30.0444,"lng":31.2357,"accuracy":12,"heading":90,"speed":4.2,"timestamp":1796065200000}
```

`POST /api/rider/heartbeat` takes the current GPS permission and availability state. Publish heartbeats or fixes approximately every 10 seconds while tracking. Heartbeats without a new fix do not refresh location freshness. Fixes older than 30 seconds, over 5 seconds in the future, out of order, or outside supported coordinate and accuracy ranges return HTTP 400.

```json
{"gpsEnabled":true}
```

`GET /api/rider/tracking` and both writes return an object with the rider and their tracking events. This abbreviated example shows fields to use for alerts and presence.

```json
{
  "rider":{"id":"R-101","presence":"online","zoneState":"outside","outsideSince":1796065200000},
  "events":[{"id":"event-1","riderId":"R-101","zoneId":"Z-01","kind":"zone_exit","at":1796065200000,"orderId":"ORD-example"}]
}
```

Presence on an active shift is `online`, `offline`, or `stale`. A missing `presence` indicates no active tracking shift or a suspended rider. `zoneState` is omitted before the first decision for the shift. It represents the last observed fix when GPS becomes stale. `zone_entry` can include `duration` in milliseconds when it closes an outside episode.

## WebSocket

Connect to `ws://127.0.0.1:4170/api/rider/live` and offer subprotocol `alalamia.v1` with the bearer header. A browser client that cannot send headers can offer `auth.<token>` as a second subprotocol, using a WebSocket-token-safe credential. The server selects only `alalamia.v1`. Configure production gateways to avoid logging credentials in headers.

Client payloads use the same fields as HTTP plus `action: "location"` or `action: "heartbeat"`.

```json
{"action":"location","lat":30.0444,"lng":31.2357,"accuracy":12,"heading":90,"speed":4.2,"timestamp":1796065200000}
```

```json
{"action":"heartbeat","gpsEnabled":false}
```

The server sends `{"type":"snapshot","data":{...}}` on connect and when data changes. Snapshot events have stable IDs. Replace local snapshot state on reconnect and deduplicate alerts by event ID. Retry transient closure with capped exponential backoff and refresh a fix after reconnecting. WebSocket ping/pong tests the transport. A tracking heartbeat or fix is still required to update rider presence.

```json
{"type":"error","message":"Invalid, stale or out-of-order location"}
```

Events include `assigned`, `pickup` and `delivery`. Each includes `orderId` and can include a fresh `location` with source `gps` or `simulation`. The rider snapshot additionally includes current offers, shift, availability, delivery timestamps, history and wallet. The WebSocket sends the current snapshot on reconnect.

## Rider delivery commands

The development-only simulator on port 5175 obtains a per-tab bearer from its own loopback proxy. Its roster and session endpoints are disabled with `NODE_ENV=production`. A simulator bearer stamps location reports with source `simulation`. A separately configured local rider bearer uses source `gps`. A future production identity provider must issue real rider credentials. The browser simulator is for development and must remain outside production deployments.

All actions use the rider identity resolved from the bearer. `POST /api/rider/shifts` takes `{"action":"start"}` or `{"action":"end"}`. `POST /api/rider/presence` takes `{"online":false}` or `{"online":true}`. Going online still requires a fresh location. An active delivery must finish before the rider can end the shift.

An incoming snapshot contains `offers`. Each item includes `id` (the offer identifier), `orderId`, `expires` (Unix milliseconds), `pickup` (name, address and position), and `distanceMeters`. Use the offer identifier from the snapshot for `POST /api/rider/offers/{id}/accept` or `/reject`. A new offer after an expiry can have a different identifier for the same order. The backend rejects expired or superseded offers with HTTP 409. Reconnecting streams replay any still-live offer with the original expiry. Queued orders are re-evaluated as rider eligibility changes.

Use the following authenticated POST actions under `/api/rider/orders/{id}/`, in sequence. Arrival and confirmation times come from the server.

1. `arrive-restaurant` when within 250 metres of pickup.
2. `pickup` after restaurant arrival.
3. `arrive-customer` after pickup. The simulator only accepts arrival near its synthetic marker.
4. `delivery` after customer arrival.

After pickup, a separate `GET /api/rider/orders/{id}/contact` can provide the approved receipt's retained name, phone and address to the active assigned rider. It returns `null` if the linked contact was purged or is unavailable and returns 404 outside the assigned picked-up stage. Contact fields are excluded from snapshots, offers and history. See the [OpenAPI contract](../api-contract/openapi.json) for request and response schemas.

Restaurant clients use their own scope at `/api/restaurant/live`. They receive only their restaurant and order statuses, the approximate pickup arrival after acceptance, and a fresh assigned-rider location until delivery. The backend excludes other riders and customers' personal data from that feed.
# Cash collection and ledger

After customer arrival, read `delivery.cashDueMinor` from the rider snapshot. If positive, confirm collection using `POST /api/rider/orders/{id}/collect-cash` and then confirm delivery. A retry returns the recorded result without duplicating cash or earnings. The wallet snapshot includes `finances` and recent `journal` entries. `GET /api/rider/wallet/ledger` returns the same scoped financial data. Amounts in these fields are integer EGP piastres.
