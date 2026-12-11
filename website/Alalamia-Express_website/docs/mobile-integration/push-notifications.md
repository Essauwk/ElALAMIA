# Offer push integration

Register with PUT /api/v1/rider/device. Send platform android or ios and the provider pushToken. Send null as pushToken when the token or permission is withdrawn.

A provider worker can read GET /api/internal/mobile-offers with a bearer ALALAMIA_PUSH_WORKER_KEY of at least 32 characters. Keep the feed private. It derives live push candidates from persisted offers and registered devices, and returns candidate ID, platform, provider token, offer ID, and expiry. On provider acceptance, POST /api/internal/mobile-offers/ack with jobId. The acknowledgement is idempotent and survives restart. A worker must still deduplicate by candidate ID for the gap between provider acceptance and acknowledgement and respect expiry. Use the RiderOfferPushProvider interface in backend/integrations.ts.

Use only the offer ID and expiry in the payload. An incoming notification prompts an HTTP sync. Perform the same sync after resume or reconnect even without a notification. Real provider credentials, an outbound worker, and integration with the actual mobile app are pending.
