-- Years, second version: what a share link needs, and the guard against floods of uploads.
-- Safe to run on a database that already has 0001: every change is IF NOT EXISTS.

-- The shop and its home, as the seller typed them.
ALTER TABLE years ADD COLUMN IF NOT EXISTS shop_url     TEXT NOT NULL DEFAULT '';
ALTER TABLE years ADD COLUMN IF NOT EXISTS home_region  TEXT NOT NULL DEFAULT '';
ALTER TABLE years ADD COLUMN IF NOT EXISTS home_country TEXT NOT NULL DEFAULT '';

-- parcel: the small number the browser gives each order (never the order number), so lines that
-- shipped together count as one parcel. kind: a short plain name for the item ("curtain pole"),
-- filled in later by the story. placed_by: how the town was found on the map.
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS parcel    INTEGER NOT NULL DEFAULT 0;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS kind      TEXT NOT NULL DEFAULT '';
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS placed_by TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS parcels_year_parcel ON parcels (year_id, parcel);
CREATE INDEX IF NOT EXISTS years_created_at ON years (created_at);

-- Uploads per client per day. client is a salted hash of the address and the day, never the
-- address itself; client 'all' counts every upload, for the global daily cap.
CREATE TABLE IF NOT EXISTS upload_counts (
  day     DATE NOT NULL,
  client  TEXT NOT NULL,
  uploads INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, client)
);
