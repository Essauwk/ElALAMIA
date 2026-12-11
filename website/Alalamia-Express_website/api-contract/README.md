# API contract

[OpenAPI 3.1 JSON](openapi.json) describes the local endpoints and planned rider mobile endpoints. Operations with `x-implementation-status: planned` are handoff proposals. The current mobile behavior is exercised through the development-only admin simulator.

Version 0.3 uses decimal `lat` and `lng` for restaurant positions, rider fixes and zone vertices. Restaurant writes include `position`, `formattedAddress` and `positionSource`. The source distinguishes an operator-selected position from synthetic Cairo data.

Version 0.4 adds asynchronous OCR. Upload an authorized image to `POST /restaurant/receipts`, poll `GET /restaurant/receipts/{receiptId}/status`, then fetch details or the image from the corresponding scoped endpoints. Submit approval before posting `receiptId` to `/restaurant/orders`. A repeated order request returns the original order. The summary history and aggregates require admin access. Identifiable review and customer lookup require both admin access and the separate reviewer credential.

Dates are Unix epoch milliseconds, durations are milliseconds, and money is in EGP. A mobile offer expires 30 seconds after issuance. The location, heartbeat, presence and WebSocket endpoints are available for local testing. Production rider login, push delivery and authenticated offer/pickup/delivery commands remain planned. See the [mobile integration guide](../docs/mobile-tracking.md) for examples and reconnect behavior.
