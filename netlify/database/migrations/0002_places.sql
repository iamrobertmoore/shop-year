-- The gazetteer: every town the database can put on the chart.
--
-- Place data comes from GeoNames (https://www.geonames.org), licensed under CC BY 4.0:
-- cities500 (every town of 500 people or more, worldwide) plus the full Great Britain and
-- Netherlands populated-place lists. The rows are loaded by the 0010_places_data_* migrations,
-- which scripts/build-places.ts writes from the GeoNames dumps.
--
-- Safe to run on a database that already has 0001: everything here is IF NOT EXISTS or OR REPLACE.

-- A place name as a matching key: lower case, apostrophes dropped, "&" as "and", any other
-- punctuation as a space, "Saint" as "St". "King's Lynn" and "Kings Lynn" both become "kings lynn".
-- netlify/lib/normalise.ts does the same steps (and folds accents first) for what visitors type.
CREATE OR REPLACE FUNCTION place_key(name TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT trim(
           replace(replace(replace(
             ' ' || trim(regexp_replace(
                      replace(regexp_replace(lower(name), '[''`]', '', 'g'), '&', ' and '),
                      '[^a-z0-9]+', ' ', 'g')) || ' ',
             ' saint ', ' st '), ' sainte ', ' st '), ' ste ', ' st '))
$$;

-- Great-circle distance in miles between two points (the haversine formula, Earth radius 3958.8 miles).
-- STRICT: a place with no position has no distance (NULL), never a made-up one.
CREATE OR REPLACE FUNCTION miles_between(lat1 DOUBLE PRECISION, lng1 DOUBLE PRECISION,
                                         lat2 DOUBLE PRECISION, lng2 DOUBLE PRECISION)
RETURNS DOUBLE PRECISION
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT 2 * 3958.8 * asin(least(1, sqrt(
           sin(radians(lat2 - lat1) / 2) ^ 2
           + cos(radians(lat1)) * cos(radians(lat2)) * sin(radians(lng2 - lng1) / 2) ^ 2)))
$$;

-- Letter triples of a key, for spotting near misses in region names ("West Yirkshire").
CREATE OR REPLACE FUNCTION trigrams(key TEXT) RETURNS TEXT[]
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT coalesce(array_agg(DISTINCT substr('  ' || key || ' ', i, 3)), '{}')
  FROM generate_series(1, length(key) + 1) AS i
$$;

-- How alike two keys are, from 0 (nothing shared) to 1 (the same): shared triples over all triples.
CREATE OR REPLACE FUNCTION name_similarity(a TEXT, b TEXT) RETURNS DOUBLE PRECISION
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT CASE WHEN cardinality(ta || tb) = 0 THEN 0
         ELSE (SELECT count(*) FROM (SELECT unnest(ta) INTERSECT SELECT unnest(tb)) AS shared)::float8
            / (SELECT count(*) FROM (SELECT unnest(ta) UNION SELECT unnest(tb)) AS either)
         END
  FROM (SELECT trigrams(a) AS ta, trigrams(b) AS tb) AS t
$$;

-- Country names as people write them, mapped to ISO codes ("The Netherlands", "Holland" -> NL).
CREATE TABLE IF NOT EXISTS countries (
  key   TEXT PRIMARY KEY,
  cc    TEXT NOT NULL,
  name  TEXT NOT NULL
);

-- Regions people put in addresses: states, nations, provinces, counties, with their common
-- short forms ("CA", "Northants", "Co. Wicklow"). a2 = '' means the whole first-level region.
CREATE TABLE IF NOT EXISTS regions (
  cc    TEXT NOT NULL,
  a1    TEXT NOT NULL,
  a2    TEXT NOT NULL DEFAULT '',
  key   TEXT NOT NULL,
  name  TEXT NOT NULL,
  PRIMARY KEY (cc, key, a1, a2)
);

-- One row per town. id is the GeoNames id. ascii_name is stored only when it differs from name.
CREATE TABLE IF NOT EXISTS places (
  id          INTEGER PRIMARY KEY,
  cc          TEXT NOT NULL,
  name        TEXT NOT NULL,
  ascii_name  TEXT,
  key         TEXT COLLATE "C" GENERATED ALWAYS AS (place_key(coalesce(ascii_name, name))) STORED,
  a1          TEXT NOT NULL DEFAULT '',
  a2          TEXT NOT NULL DEFAULT '',
  lat         DOUBLE PRECISION NOT NULL,
  lng         DOUBLE PRECISION NOT NULL,
  population  INTEGER NOT NULL DEFAULT 0
);

-- Other names for the bigger towns (population 15,000 or more): "Den Haag", "Munchen", "Roma".
CREATE TABLE IF NOT EXISTS place_aliases (
  place_id  INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  cc        TEXT NOT NULL,
  key       TEXT COLLATE "C" NOT NULL,
  PRIMARY KEY (cc, key, place_id)
);

CREATE INDEX IF NOT EXISTS places_cc_key ON places (cc, key);
CREATE INDEX IF NOT EXISTS places_cc_region ON places (cc, a1, a2);
CREATE INDEX IF NOT EXISTS places_cc_a2 ON places (cc, a2);
