# Operations backend

From the repository root in Windows PowerShell, run `npm.cmd ci` and `npm.cmd run dev`. To run only the backend with an automatically generated internal admin key, use `npm.cmd run backend`. Health is available at http://127.0.0.1:4170/api/health.

Operations and financial postings persist together in `.runtime/operations.sqlite` by default. Set `ALALAMIA_DATA_DIR` before startup to use a separate store. Run one backend process per data directory. Use Node 24. `npm.cmd test` runs the dispatch, finance and receipt tests. See [migration and rollback](../docs/local-finance.md).

Phase 2 adds geofencing, GPS validation, presence and tenant-scoped WebSocket streams on the same listener. A location and heartbeat expire after 30 seconds. The development simulator drives the same tracking state as mobile fixes but labels its source as simulation. See the [mobile tracking guide](../docs/mobile-tracking.md) for rider credentials and payloads.
