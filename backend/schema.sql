CREATE TABLE IF NOT EXISTS vehicles (id INTEGER PRIMARY KEY, source TEXT NOT NULL CHECK(source IN ('Copart','IAA')), lot TEXT NOT NULL, title TEXT NOT NULL, buy_now_cents INTEGER CHECK(buy_now_cents>=0), first_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, source_url TEXT, UNIQUE(source,lot));
CREATE INDEX IF NOT EXISTS vehicles_recent ON vehicles(first_seen DESC);
CREATE INDEX IF NOT EXISTS vehicles_price ON vehicles(buy_now_cents);
CREATE TABLE IF NOT EXISTS shipping_rates (id INTEGER PRIMARY KEY, origin TEXT NOT NULL, destination TEXT NOT NULL, inland_cents INTEGER NOT NULL CHECK(inland_cents>=0), ocean_cents INTEGER NOT NULL CHECK(ocean_cents>=0), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS auction_fees (id INTEGER PRIMARY KEY, source TEXT NOT NULL, min_cents INTEGER NOT NULL, max_cents INTEGER NOT NULL, fee_cents INTEGER NOT NULL, CHECK(min_cents>=0 AND max_cents>=min_cents AND fee_cents>=0));
