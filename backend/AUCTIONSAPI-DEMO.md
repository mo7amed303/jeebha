# AuctionsAPI demo: verification stage

This branch does not publish demo cars or change the official-only Korean policy. The provider's public dashboard describes /cars and /search, but key-specific contracts and quotas are locked until a key is checked. The supplied /catalog endpoint is the only external endpoint called by this code.

1. In the existing Cloudflare Worker jeebha-api, set AUCTIONS_API_KEY as a **Secret**, not a plain variable. Rotate the shared demo key if possible. Never commit it or paste it into GitHub Actions workflow inputs.
2. After reviewing and deploying this branch through the existing free workflow, use the existing admin session token. GET /admin/auctionsapi reads diagnostics. POST /admin/auctionsapi with JSON {} and the same Bearer token performs a bounded catalog check, at most once per UTC day.
3. The D1 table auctionsapi_demo_probe stores status, HTTP status, timestamps and a limited field-name summary, not credentials or catalog records. HTTP 200 alone is not proof of valid vehicle data.
4. Optional: only after confirming the demo quota and no billing, set AUCTIONS_API_DEMO_SYNC=1 as a Worker variable to run one diagnostic per UTC day using the existing 07:00 UTC trigger. Default is off. No /cars or /search calls are made.
5. Inspect the actual response schema and key-specific documentation in the provider dashboard. Verify source coverage, rights to display photos/prices, currency and Buy Now semantics, expiration and pagination before writing a vehicle adapter. Confirm whether demo data is live or synthetic. Keep Korean official data separate.
6. Run node --test backend/tests/admin.test.mjs backend/tests/auctionsapi.test.mjs with Node 22. Existing workflow still requires Cloudflare deployment credentials. Verify /health and both public markets after deployment.

The provider dashboard and live demo catalog have not been authenticated by the implementation author. This is a diagnostic stage, not a completed live feed.
