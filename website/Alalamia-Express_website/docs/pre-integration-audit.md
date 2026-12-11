# Final pre-integration audit

The audit used isolated runtimes and temporary loopback ports. The existing delivery, finance, and rider modules stayed in place.

## Admin control inventory

| Page | Controls reviewed | Verification |
| --- | --- | --- |
| Overview | Live Operations, Manage Riders, View All Orders, recent-order actions, fleet counters | Browser navigation and rendered metrics. Fleet availability and status filters now use the same eligibility checks as the dispatch-facing view. |
| Live | Rider, restaurant and zone filters, rider selection, map markers and zoom, diagnostics, location simulator and offer controls | Browser GPS disable, disconnect, reconnect, outside-zone and movement controls. Rejection and real offer expiry exercised in the offer regression. Live map credentials remain pending. |
| Orders | Search, status filter, cancellation and confirmation | Browser search, delivered filter and two cancellations. Existing pickup, delivery and return rules covered by integration suites. |
| Riders | Search, status filter, add, edit, suspend, activate and delete | Browser create/edit/suspend/activate/delete against a temporary rider. Staff without mutation permissions get read-only controls. |
| Restaurants | Search, add, edit, delete, access-code reveal, coordinate paste, map picker | Browser temporary restaurant, coordinate paste, edit dialog, delete confirmation and access-code reveal. Fallback map handled the geographic selections. |
| Zones | Draw, save, edit, remove and clear vertices, cancel and delete | Browser creation and deletion of a temporary polygon, removal and clear operations. Google Maps vertex dragging requires provider credentials. |
| Shifts | Search, start, end and confirm | Browser shift start and end. Active delivery and role constraints remain enforced by the backend. |
| Wallets | Rider balances and legacy entry search | Browser ledger view. Finance and mobile integration suites verify balances and journal posting. |
| Accounting and Expenses | Finance key, request creation, approval, rejection, posting, reversal, expense attachment upload and download, pricing, period, historical review and audit visibility | Browser remittance, restaurant payment, bonus, deduction, expense document and close/reopen. API verified refund reversal, protected attachments, retry mismatch and historical review. Pricing and period rules also have unit coverage. |
| Profit and Loss | Posted totals and chart | Browser rendering and reconciled ledgers. |
| Customers | Date, tenant and search filters, refresh, reviewer unlock/lock, lookup and receipt review actions | Browser reviewer unlock and receipt correction. Receipt API regression covers review scope and tenant isolation. Cairo day boundaries have a DST regression test. |
| Notifications | Search, navigation and mark as read | Browser marks notifications read. Restricted roles cannot invoke the write control. |
| Settings | Language, staff sign-in, access-token and password modes, sign-out | Browser English and RTL switch, dispatcher and accountant sessions, sign-out and route restrictions. API tests verify revocation. |

## Financial and restaurant checks

- Restaurant checkout remained a receipt upload and rider request. A receipt that needed internal correction resumed the order after approval. The restaurant did not receive the corrected customer details.
- The restaurant statement refreshes while open. Edge verified that a posted payment reduced its displayed payable from EGP 125.50 to EGP 105.50 without reopening the statement. CSV and Excel downloads completed, and the expense download matched the uploaded bytes.
- The 30-order Edge scenario recorded 27 deliveries, three returns and 29 balanced journal entries. SQLite and disposable PostgreSQL finance regressions verify posted wallet, restaurant and company balances, refund reversal, protected expense attachments and persistence after restart. Both finance smoke runs reported a zero trial-balance difference.
- The mobile contract distinguishes current posted journal entries from the legacy transaction feed. Offer, order and shift POSTs support replay keys. GPS and presence requests are live signals. Reconnecting no longer changes an explicitly disabled GPS permission into an enabled one.

## Pilot and handoff

Two synthetic accounts, R-101 and R-102, were provisioned in a separate runtime and verified against rider v1 login, sync and logout. The pilot credentials are stored outside the handoff archive. The archive uses a fixed allowlist of documentation and configuration examples. The Postman secret fields are blank.

The production rider app, physical route and device GPS, notification provider delivery, live Google checks, target HTTPS and Docker verification, and the approval of production finance policies remain external steps. Existing policy boundaries for cash-in-hand returns, post-disbursement refunds, and historical adjusting entries still apply.
