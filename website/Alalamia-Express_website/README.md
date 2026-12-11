# Alalamia Express

Local delivery operations workspace with three React applications and a shared, loopback-only API. The seed contains Alalamia Kitchen, five riders, one zone, and zero orders, wallet balances, shifts or financial entries.

The alpha is a backend and simulator release for mobile integration. Connecting the separately developed rider application and conducting the physical field test are next.

## Architecture

The Admin Dashboard, Restaurant Portal, and Rider Simulator use the Node.js HTTP and WebSocket backend. The receipt service processes Arabic and English images locally. Eligible orders flow into dispatch, and approved financial actions update the operational journal, wallets, and restaurant statements. The operations store supports SQLite and PostgreSQL. The private receipt store remains separate. [Architecture notes](docs/architecture.md)

## Windows PowerShell

From the project root, use Node.js 24 and run:

```powershell
npm.cmd ci
npm.cmd run dev
```

The default configuration is enough for local synthetic testing. To override it, copy `.env.example` to `.env.local` and restart the launcher. Keep live values in that local file or a deployment secret store.

| Service | Local URL |
| --- | --- |
| Admin | http://127.0.0.1:5173 |
| Restaurant | http://127.0.0.1:5174 |
| Rider simulator | http://127.0.0.1:5175 |
| API health | http://127.0.0.1:4170/api/health |

1. In **Restaurants and Companies** on the admin dashboard, open **Access code** for Alalamia Kitchen.
2. Sign into the restaurant portal with that code, choose a synthetic PNG, JPEG or WebP, and select **Request rider**. Tesseract reads it locally in Arabic and English.
3. Eligible receipts continue automatically. For incomplete extraction, an authorized reviewer opens the receipt in **Customer Analytics** and approves the corrected fields. The original request then continues.
4. In **Shifts and Attendance**, start shifts for at least two riders. In **Live Operations and Tracking**, select each rider and use **Return to zone / reconnect** to publish a fresh simulated location. Select **Move toward restaurant** for a moving location feed. Only on-shift riders with a fresh in-zone fix can receive offers.
5. Accept the 30-second offer, then confirm pickup and delivery. Reject an offer or wait for it to expire to observe reassignment while other riders have fresh fixes.
6. Check the restaurant tracking map and history, plus the admin Orders, Notifications, Riders and Customer Analytics pages.

The standard launcher starts the three frontends and the API on IPv4 loopback. When a port is occupied, it reports the listener and exits. It generates internal keys for the admin and simulator proxies. Treat access to the local admin port as operator access. Keep synthetic images only in this workspace. See the [rider simulator walkthrough](rider-simulator/README.md) for the two-tab delivery and timeout test.

## Local OCR and customer review

`npm.cmd ci` installs Tesseract.js, its Arabic and English models, and Sharp. No native Tesseract executable or OCR subscription is required. **Customer Analytics** shows aggregates and a processing history without personal fields. Set a separate `ALALAMIA_RECEIPT_REVIEW_KEY` in .env.local to unlock identifiable review. See the [receipt service guide](receipt-service/README.md) for retention settings, privacy requirements, and measured synthetic results.

## Google Maps

```powershell
Copy-Item .env.example .env.local
# Edit .env.local and restart the dev launcher.
npm.cmd run dev
```

Set `VITE_GOOGLE_MAPS_API_KEY` to a browser key restricted to the two localhost origins and the **Maps JavaScript API**, **Places API (New)**, and **Geocoding API**. Set `VITE_GOOGLE_MAPS_MAP_ID` to your map ID. A missing map ID uses Google's demo map ID during development. Set `ALALAMIA_GOOGLE_ROUTES_KEY` on the backend for the Routes API.

In **Restaurants and Companies**, add or edit a restaurant and select an address from Places, click the map, drag the pin, or paste a Google Maps latitude/longitude pair. The form fills the coordinates and uses Places or reverse geocoding for the formatted address. The address stays editable. Without credentials, paste a known pair and enter its address, or select a clearly labeled synthetic location on the Cairo grid. The grid also supports zone editing and marker inspection.

See [mobile tracking integration](docs/mobile-tracking.md) for request examples and the WebSocket protocol. See the [OpenAPI contract](api-contract/openapi.json) for schemas.

## Checks

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

Run the isolated HTTP and WebSocket financial lifecycle check. The Edge browser check runs the full stack on temporary loopback ports.

```powershell
node scripts/finance-smoke.mjs
node scripts/browser-smoke.mjs
```

GitHub Actions runs lint, TypeScript, the automated test suite, the finance smoke test, and all three production builds on pushes and pull requests for `main` and `develop`.

## Databases and deployment

Local startup initializes SQLite under `.runtime`. Choose another isolated directory with `ALALAMIA_DATA_DIR`. For a PostgreSQL deployment, set the server-side `ALALAMIA_DATABASE_URL`, configure the trusted CA when needed, and follow the backup, migration, and deployment steps before starting against the new store. Use dedicated, empty test stores for verification. [Database and deployment guide](docs/deployment.md)

## Rider app integration

Use `/api/v1/rider` for the separately developed app. The handoff includes the versioned OpenAPI contract, Postman collection, environment template with blank secret fields, authentication and GPS guides, and the synthetic pilot checklist. The pilot helper generates credentials into a private local runtime. Share each pilot credential separately with its intended rider. [Mobile handoff](docs/mobile-integration/README.md)

```powershell
Get-NetTCPConnection -LocalPort 4170,5173,5174,5175 -State Listen -ErrorAction SilentlyContinue
```

## Layout

[Financial configuration, accounting and migration guide](docs/local-finance.md)

[Acceptance checklist and remaining work](docs/acceptance.md)

[Rider mobile API and physical pilot handoff](docs/mobile-integration/README.md)

[PostgreSQL, backup and controlled deployment](docs/deployment.md)

- [admin-dashboard/](admin-dashboard/README.md) contains the operations web app.
- [rider-simulator/](rider-simulator/README.md) contains the development rider simulator.
- [restaurant-dashboard/](restaurant-dashboard/README.md) contains the isolated receipt and order portal.
- [backend/](backend/README.md) contains the local HTTP API and dispatch engine.
- [receipt-service/](receipt-service/README.md) contains the receipt storage, extraction and analytics components.
- [api-contract/](api-contract/README.md) contains the OpenAPI contract and planned mobile operations.
- [docs/](docs/architecture.md) contains persistence, dispatch and integration notes.

The simulator uses synthetic GPS positions. Straight-line distance is the default ETA fallback. Live routing, notification delivery, the production environment, and the physical pilot require separate verification. [Pre-integration audit](docs/pre-integration-audit.md)
