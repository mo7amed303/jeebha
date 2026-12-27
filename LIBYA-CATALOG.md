# Libya import yards

The public Libya market is at `libya.html` and is linked from the main market selector. It uses the independent static `libya-catalog.json` to avoid mixing local LYD asking prices with international USD bids or the import calculator.

The first catalog contains eight real public listings (SooqLibya / Marbat, Al Kawafi yard) reviewed on 2026-12-27; all describe arrival in Libya. Images are the linked source thumbnails, not copied/altered. Missing prices remain null. The availability of any vehicle has not been confirmed with the seller. Listings older than 14 days since review are explicitly marked as older. The importer directory includes publicly indexed mirrors of social posts and official sites; it is not an API feed.

## Updating the catalog

Review the original listing and record the current source URL, seller, city/yard, asking price in LYD (or null), vehicle details, source photo URL where available, and review date. Include only cars explicitly reported as arrived, set `status` to `reported_arrived`; remove sold/withdrawn entries and exclude shipments in transit. Keep IDs stable and unique; do not reset review dates without checking the listing. Update the global `reviewed_at` on review. Commit the JSON to main; Render automatically deploys it.

For automated synchronization, use consented merchant feeds/official APIs. No Facebook Graph credentials or page owner permissions are configured; the section does not scrape Facebook or claim real-time stock.
