# API, GPS, WebSocket and wallet

These HTTP endpoints are relative to /api/v1/rider.

| Task | Endpoint and input |
| --- | --- |
| Recover after sign-in, backgrounding, reconnect or timeout | GET /sync returns serverTime, profile, zone, shift, offers, active delivery and wallet |
| Shift | POST /shifts with {"action":"start"} or {"action":"end"} |
| GPS | PUT /location with lat, lng, accuracy, heading, speed and timestamp |
| Permission loss | POST /heartbeat with {"gpsEnabled":false} |
| Go offline | POST /presence with {"online":false} |
| Offers | GET /offers and POST /offers/{offerId}/accept or reject |
| Contact and destination | GET /orders/{orderId}/contact after pickup for the assigned rider |
| Route estimate | GET /orders/{orderId}/route for the active assignment. Check source before displaying road distance. |
| Order progress | POST /orders/{orderId}/arrive-restaurant, pickup, arrive-customer, collect-cash, or delivery |
| Failed delivery | POST /orders/{orderId}/fail with {"reason":"Customer declined delivery"}, then POST /orders/{orderId}/confirm-return |
| Wallet | GET /wallet/ledger for balances and posted journal, GET /settlements for requests |
| Notifications | GET /notifications for rider-scoped tracking events |

Use a unique Idempotency-Key header for offer, order, and shift POSTs. Reuse the same key only for the same path and JSON body during the 24-hour window. A successful repeat returns a fresh snapshot without applying the operation again. Heartbeats and presence updates are live signals and do not use replay keys. Use serverTime to estimate clock offset for the offer countdown. Server-side expiry determines whether acceptance succeeds.

## GPS

    {"lat":30.0444,"lng":31.2357,"accuracy":12,"heading":0,"speed":0,"timestamp":1796750000000}

Replace the example timestamp with the actual fix time in epoch milliseconds. Accuracy is metres, heading is degrees in the range 0 to less than 360, and speed is metres per second. The server rejects non-increasing timestamps, accuracy greater than 200 m, speed greater than 100 m/s, timestamps at least 30 seconds old and timestamps more than five seconds ahead. A heartbeat cannot freshen stale coordinates. Navigate to pickup.position and use authorized customer coordinates after pickup when available. Escalate ambiguous addresses to the dispatcher or reviewer. Route estimates use a fresh location and return a labeled straight-line fallback. To enable road data, configure a server-side ALALAMIA_GOOGLE_ROUTES_KEY with Routes API enabled. The provider path requires credentialed verification. Browser map credentials remain separate.

## WebSocket

Connect to /api/v1/rider/live with subprotocol alalamia.v1 and bearer authorization. Clients without upgrade header support may offer auth.<accessToken> as a second subprotocol. Exclude it from logs. The server sends objects with type snapshot and data containing the scoped rider snapshot. Client location messages use action location and the HTTP location fields. Heartbeats use action heartbeat and gpsEnabled. Errors have type error and message. Respond to ping, use reconnect backoff, and refresh over HTTP after network interruption. Close code 1008 indicates access was revoked or expired.

## Wallet and client errors

All journal amounts are integer EGP piastres. Show cashMinor, earningsMinor, liabilityMinor and remainingMinor separately. Pending requests are not posted journal entries. The legacy /wallet/transactions feed contains legacy entries. Read /wallet/ledger for the current financial journal. Use available for eligibility after a posting or reversal.

| HTTP status | Handling |
| --- | --- |
| 400 | Correct the payload or publish a fresh fix |
| 401 | Refresh once, then request sign-in |
| 403 | Display the permission restriction |
| 404 | Drop the unavailable resource and resync |
| 409 | Resync before retrying the operation |
| 413 | Reduce the upload or request size |
| 429 | Back off |
| 503 | Back off briefly and retry with the same idempotency key |

JSON errors contain an error string. Use HTTP status and the recovered state for client control flow.
