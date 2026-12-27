# Libya import yards

The public Libya market is at `libya.html` and is linked from the main market selector. It uses the independent static `libya-catalog.json` to avoid mixing local LYD asking prices with international USD bids or the import calculator.

The first catalog contains eight real public listings (SooqLibya / Marbat, Al Kawafi yard) reviewed on 2026-12-27; all describe arrival in Libya. Images are the linked source thumbnails, not copied/altered. Missing prices remain null. The availability of any vehicle has not been confirmed with the seller. Listings older than 14 days since review are explicitly marked as older. The importer directory includes publicly indexed mirrors of social posts and official sites; it is not an API feed.

## Updating the catalog

Review the original listing and record the current source URL, seller, city/yard, asking price in LYD (or null), vehicle details, source photo URL where available, and review date. Include only cars explicitly reported as arrived, set `status` to `reported_arrived`; remove sold/withdrawn entries and exclude shipments in transit. Keep IDs stable and unique; do not reset review dates without checking the listing. Update the global `reviewed_at` on review. Commit the JSON to main; Render automatically deploys it.

For automated synchronization, use consented merchant feeds/official APIs. No Facebook Graph credentials or page owner permissions are configured; the section does not scrape Facebook or claim real-time stock.

## Marketplace and OpenSooq

Jeebha provides direct search links to the original OpenSooq Libya cars category (all Libya or selected city, optional term), and to Facebook Marketplace. These links are external browsing, not data feeds. OpenSooq's [Libya terms](https://ly.opensooq.com/en/termOfUse?view=termOfUse) restrict commercial redistribution of its listings and automated retrieval. No authorized read feed or redistribution permission has been supplied for either platform.

Once authorized, a complete normalized snapshot of active Libya cars may be imported using:

```sh
node scripts/import-libya-market.mjs opensooq authorized-snapshot.json 2026-12-27 --authorized
node scripts/import-libya-market.mjs marketplace authorized-snapshot.json 2026-12-27 --authorized
```

The input must be a JSON array with provider `id`, `country: "LY"`, `status: "for_sale"`, `title_ar`, `title_en`, city names in Arabic and English, `source_url` from the named source, numeric `price_lyd` or null, and optional authorized photo URL, year, mileage, yard, seller and engine/color fields. The script rejects duplicate IDs, foreign markets, and invalid prices/URLs. It replaces only the given provider's snapshot to remove withdrawn/sold listings and preserves other sources. Commit the resulting catalog to main once approved. The UI supports source filters and pagination (24 ads per page). The --authorized flag is an operator assertion, not a license check.
