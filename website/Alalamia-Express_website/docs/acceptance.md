# Local MVP acceptance

The work started from `8818a11` with an empty Git working tree. The audit found two primary workflow breaks. Delivery completion updated dispatch and tracking without creating wallet entries, and restaurant staff had to review OCR and submit a separate order request. Operations used a JSON file while accounting views read manual entries. The repository had three working frontends, scoped live tracking, and an independent offline OCR service. The new path builds on these components.

## Implemented and verified

| Acceptance area | Evidence |
| --- | --- |
| A · cash delivery | Headless Edge exercised restaurant sign-in, image upload, request, OCR, dispatch, rider acceptance, arrival, pickup, cash confirmation, delivery, live wallet and restaurant statement. HTTP and WebSocket checks exercised the posted restaurant balance and accounting journal. |
| B · debt limit | HTTP and WebSocket checks recorded EGP 125.50 cash, EGP 15.00 rider earnings and dispatch exclusion under a synthetic EGP 100.00 limit. Posting the remittance cleared the cash liability and restored eligibility when the rider returned in-zone. |
| C · rejection and timeout | Separate cross-app API and WebSocket test confirmed rejection, reassignment, offer recovery on reconnect, one winning acceptance, and a real 30-second offer expiry and reassignment. |
| D · prepaid | Corrected prepaid receipt continued automatically. Delivery accrued rider earnings without a COD liability. |
| E · cancellation and refund | API test cancelled an eligible order. A separate delivered cash order received a refund and an immutable reversal. Delivery revenue remained EGP 50.00 across the two completed orders. |
| F · OCR failure | Blank receipt returned a simplified replace status. An authorized reviewer supplied synthetic information, and the original request continued. |
| G · persistence | Isolated migration preserved legacy input and access codes. A production-mode restart retained orders and all six synthetic journal entries. Active offer recovery was verified over a WebSocket reconnect. |
| H · reconciliation | Retry tests verified one order and one posting per event. The trial balance difference was EGP 0.00. A closed-period posting remained pending and retried idempotently after reopening. Orders retained the pricing version used to calculate their fees. |
| I · permissions | Tests verified restaurant isolation, scoped rider offers and contact, rejection of unauthorized review and finance actions, staff role restrictions, and production-mode rejection of development impersonation and gateway credentials. Edge verified dispatcher sign-in and finance workspace restrictions. |
| J · simulated operating day | A backend domain simulation used five riders, three restaurants, two zones and 30 orders. It recorded 25 deliveries, five cancellations, five rejections, four expirations, nine debt-limit events, and 63 journal entries including settlements and an expense. EGP 2,384.50 in customer cash reconciled, rider cash closed at zero, and synthetic net profit was EGP 200.00. Every journal balanced and the balance sheet difference was zero. |

## Implemented with browser coverage pending

- Cash refund reversal has direct API coverage. The browser finance run covers approvals, settlement, expense attachment, earnings adjustments, and period controls.
- The browser check returns the rider toward the assigned zone. Eligibility after remittance and return is asserted in the HTTP and WebSocket test.
- The statement downloads have API coverage. A generated native Excel workbook reopened successfully in a spreadsheet reader, and the posted entries and opening and closing balances matched the source journal.
- The original simulated operating day is a backend domain test. The mobile milestone below includes the separate 30-order browser run and pending-offer recovery after backend restart.

## Awaiting management configuration

- Approve the posting model, restaurant and zone rates, straight-line distance charging, rider compensation, commissions, refund policy and rider debt limits before live transactions.
- Reconcile historical orders and legacy wallet entries. The migration preserves history and makes historical gaps visible. It generates no historical cash or journal postings.
- Assign named staff identities and approve rules for cancellation and return charges, rider bonuses, penalties, opening balances and adjustment permissions.

## Awaiting external credentials

- Google Maps can use the existing browser integration when configured. Live Maps and road-routing verification require authorized credentials. Local tracking uses the coordinate grid and straight-line pickup estimates.
- WhatsApp currently has an opt-in synthetic development outbox. A real provider and delivery confirmation require credentials and a provider integration.

## Mobile integration milestone

- The versioned mobile API has one-time enrollment and administrator recovery, scrypt rider passwords, expiring sessions with rotating refresh, device registration, logout and revocation, and HTTP and WebSocket recovery. The production-mode integration test verifies pending offer recovery after restart, concurrent acceptance with one winner, and one journal entry for repeated return confirmation.
- An isolated Edge operating day completed 30 receipt-driven orders across three synthetic restaurants. It recorded 27 deliveries, three confirmed returns, and 29 balanced journal entries. The trial balance and balance sheet differences were both EGP 0.00. The fixture produced EGP 675.00 in restaurant receivables, EGP 405.00 in rider payables, EGP 251.00 in restaurant payables and EGP 270.00 in net profit before the separate finance scenario.
- The Edge finance scenario exercised rider remittance, restaurant payment, a bonus, a deduction, private expense attachment, and period closing and reopening. Edge also covered rejection, real offer timeout, reassignment, cancellation, internal OCR correction, and staff password sign-in. The synthetic finance API smoke verified refund reversal, role restrictions, and zero trial balance difference.
- SQLite remains the default. Local PostgreSQL checks verified migrations, exclusive writer locking, restart persistence, the finance smoke, import of a verified SQLite backup and rejection of an overwrite attempt. Receipt storage remains independent. Offline backup and restore verify file hashes and SQLite integrity. See the [deployment guide](deployment.md).
- Admin production builds split framework and chart dependencies. The chart chunk is approximately 446 kB and the previous bundle warning is absent.
- The [mobile handoff](mobile-integration/README.md) includes OpenAPI, Postman, state transitions, HTTPS LAN configuration, and a physical pilot checklist. Device push-provider delivery and use of the actual app are pending.

## Remaining implementation and verification

- Managed identity provider integration and broader operational monitoring remain open. The local staff account lifecycle supports an owner-issued enrollment or recovery code, password login, rotating sessions and revocation. Material operational and security mutations have audit records.
- Historical review records capture evidence and disposition without generating unverified historical postings. Historical adjusting journals and post-disbursement customer refunds require approved reconciliation rules.
- Physical handback after cash collection requires finance review. Approved cancellation and return fees remain management inputs and are never inferred from orders.
- The PostgreSQL adapter persists a transactional aggregate. Normalizing the operational schema and migrating the private receipt database are separate work. Docker and live TLS deployment require verification in the target environment.

See [local finance, setup and recovery](local-finance.md) for commands and migration guidance. See [OpenAPI](../api-contract/openapi.json) for client contracts.
