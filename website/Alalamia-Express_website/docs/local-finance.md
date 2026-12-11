# Local finance and operations

## Setup and approved pricing

Use Node 24. Start the four local services with `npm.cmd run dev`. A port conflict reports the port and, on Windows, the listening process if available. Ctrl+C stops the launcher and its child processes.

Set `ALALAMIA_FINANCE_KEY` to a locally generated secret of at least 16 characters. Approved rules use `POST /api/admin/finance/rules` with the admin proxy and `x-finance-key`. Send `id`, `effectiveAt` in epoch milliseconds, `feeMinor` and `riderMinor` as integer piastres, and optional `restaurantId` or `zoneId`. The optional `straightLineRateMinor` requires approved destination coordinates. `commissionBasisPoints` applies to an explicitly recorded food subtotal. Rules are selected at order creation by restaurant specificity, then zone specificity, then effective date. The order stores a snapshot of the chosen rule and applied amounts. Receipts missing values required by a configured rule wait for review. Deliveries without an applicable rule surface in the reconciliation list.

For isolated tests, `ALALAMIA_DEMO_FINANCE=1` enables synthetic EGP 25.00 delivery revenue and EGP 15.00 rider compensation. The backend disables synthetic rule selection in production. Management approval is needed before using this posting model with real transactions. It assumes the company invoices the restaurant for delivery and holds rider-collected cash for the restaurant.

## Posting and reconciliation

Cash collection debits rider cash and credits restaurant payable. A completed delivery debits restaurant receivable and rider compensation expense, and credits delivery revenue and rider earnings payable. A prepaid order or explicitly zero COD produces no cash journal. Receipt totals remain separate from COD. Rider liability includes outstanding rider cash and any preserved legacy debt, and dispatch re-evaluates capacity after a remittance.

Accounting and Expenses accepts requests for cash remittance, rider earnings payment, restaurant payment, collection of a restaurant invoice, expense or cash refund. An authorized finance operator approves and then posts it after confirmation. Reversing a posted request creates an equal and opposite journal.

A cash refund requires the order's saved rule to explicitly allow it. It debits the restaurant payable and credits company cash. This workflow supports refunds before restaurant disbursement, up to the amount originally collected and subject to available company cash. Refunds after disbursement require reconciliation. A cancellation before pickup records the operational reason and releases the rider. Cancellation and return charges require separate approved pricing rules.

The finance API returns the journal, cumulative trial balance, balance sheet, outstanding payable and receivable balances, cash movements, gross and net profit, and historical deliveries requiring reconciliation. The closing endpoint accepts `through` in epoch milliseconds and rejects new journal entries dated at or before that time. The reopening endpoint requires an earlier cutoff and a reason. Pricing, finance request transitions and period changes persist in the finance audit history.

Legacy entries remain visible as historical records and require reconciliation. They are excluded from the new journal and P&L. Development uses the existing local proxies and separate finance and reviewer keys.

In production mode, staff requests require bearer credentials configured as a JSON token-to-role map in `ALALAMIA_STAFF_TOKENS`. Valid roles are `owner`, `system-admin`, `operations-manager`, `dispatcher`, `finance-manager`, `accountant` and `receipt-reviewer`. The local gateway key and simulator impersonation are disabled in this mode. The admin browser prompts for the staff token when the gateway requires authentication. Local developers can open the same form from Settings. Deploy over HTTPS with the API and WebSocket routes proxied under the frontend origin, and set `ALALAMIA_ADMIN_ORIGIN` to the exact allowed admin origin. Credential lifecycle and identity provider integration require production configuration.

## Migration and rollback

When a backend first opens a data directory containing `operations.json`, it copies that file to `operations.json.pre-sqlite` and imports the existing operations, codes and tracking data into `operations.sqlite`. If present, the independent receipt database is backed up with SQLite's backup API to `receipts/customers.sqlite.pre-operations`. Receipt images and the original JSON stay in place. Take a consistent backup of the complete stopped runtime directory before deploying to an existing environment.

The operations database saves a versioned aggregate with a revision check, in WAL mode. A committed revision combines the order, rider, and journal changes. Receipt processing stays in its own SQLite database. A persisted request allows the backend to finish the receipt link and continue dispatch after restart.

To roll back, stop the backend, archive the complete current runtime directory, and start the previous application version against a copy of the pre-migration backup. Keep post-migration SQLite data for reconciliation. A rollback to the JSON version returns operations to the migration checkpoint.

## Acceptance walkthrough

1. Run `node scripts/finance-smoke.mjs` for the synthetic HTTP and WebSocket cash delivery, duplicate submission, scoped rider view, permission denial, remittance, and restart checks.
2. Run `node scripts/browser-smoke.mjs` on Windows with Edge installed. It starts the complete test stack on isolated loopback ports. To use another Chromium executable, set `ALALAMIA_BROWSER_EXE`.
3. For a manual cash check, use an isolated runtime with demo finance enabled. Start a rider shift and publish a GPS fix within the assigned zone. Submit a synthetic receipt with customer phone, address and explicit COD. Accept the offer, arrive at the restaurant, pick up, arrive at the customer, and confirm cash before confirming delivery.
4. Compare the live rider wallet, restaurant statement and finance journal. Confirm the trial balance difference is zero. From Accounting and Expenses, submit, approve and post a cash remittance. Confirm that outstanding cash falls by the posted amount and capacity increases.

For development notification testing, set `ALALAMIA_DEVELOPMENT_WHATSAPP_OUTBOX=1` in the isolated environment. The admin outbox endpoint at `/api/admin/notifications/outbox` returns development-only event records. Records contain event IDs and timestamps and have no external delivery status or customer contact fields.
