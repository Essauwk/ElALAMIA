# Rider and order states

A rider must be active, on shift, online, in an active zone, within GPS freshness limits, and have positive debt capacity to receive an offer. A pending offer, active order, or return reserves the rider.

Order progression is queued → offered → assigned → picked_up → delivered. Rejection or expiry requeues an offer. Cancellation before pickup is terminal.

On failure, mobile v1 retains picked_up and sets returnTrip.requestedAt. Show return actions first when returnTrip is present. Physical handback within 250 m sets returnTrip.receivedAt and moves the order to failed. The server applies the configured return charge once and re-evaluates rider availability. Collected cash requires finance review before the order can use an ordinary return.

For COD, record cash collection before delivery. Customer contact is scoped to the assigned rider after pickup and excluded from the live snapshot. Confirmed coordinates, when available, are used to validate customer arrival.
