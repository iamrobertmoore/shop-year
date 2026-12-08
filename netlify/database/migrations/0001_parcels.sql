-- One shop's year. slug is the public share link.
CREATE TABLE years (
  id          BIGSERIAL PRIMARY KEY,
  slug        TEXT UNIQUE NOT NULL,
  shop_name   TEXT NOT NULL DEFAULT '',
  home_town   TEXT NOT NULL,
  home_lat    DOUBLE PRECISION NOT NULL,
  home_lng    DOUBLE PRECISION NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every parcel is a row. Only town, region, country, item, quantity and date: never a buyer.
CREATE TABLE parcels (
  id          BIGSERIAL PRIMARY KEY,
  year_id     BIGINT NOT NULL REFERENCES years(id) ON DELETE CASCADE,
  sale_date   DATE NOT NULL,
  town        TEXT NOT NULL,
  region      TEXT NOT NULL DEFAULT '',
  country     TEXT NOT NULL,
  item        TEXT NOT NULL DEFAULT '',
  variation   TEXT NOT NULL DEFAULT '',
  quantity    INTEGER NOT NULL CHECK (quantity > 0),
  lat         DOUBLE PRECISION,
  lng         DOUBLE PRECISION,
  miles       DOUBLE PRECISION
);

CREATE INDEX parcels_year_date ON parcels (year_id, sale_date);
