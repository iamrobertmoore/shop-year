/**
 * Finding towns on the map, in SQL, against the GeoNames gazetteer (migrations 0002 and 0010+).
 *
 * For each place typed in an upload, the database tries, in order:
 *   1. the town's name (or another name for it, such as "Den Haag"), then parts of the name
 *      ("Burley in Wharfedale, Ilkley"), then the name with words dropped from the end;
 *   2. a spelling one slip away ("Kendall" or "Kednal" for "Kendal");
 *   3. the middle of the region typed ("West Yorkshire"), when the town itself cannot be found.
 * When several towns share a name, one in the region typed wins, then the most populous.
 */
import { countryKey, regionKey, townVariants } from './normalise.ts'

export interface Queryable {
  query(text: string, values?: unknown[]): Promise<{ rows: any[] }>
}

export interface PlaceInput {
  town: string
  region: string
  country: string
}

export interface PlaceFound {
  lat: number | null
  lng: number | null
  /** How the place was found: "town", "part of the town name", "near spelling", "region", or "" if not found. */
  placedBy: string
  /** The gazetteer name that was matched ("" for a region centre). */
  place: string
  /** The country's usual English name ("UK" gives "United Kingdom"), or null if not recognised. */
  country: string | null
}

/** What one typed place looks like to the SQL: matching keys only. */
export function geocodeInput(p: PlaceInput, n: number) {
  return { n, country: countryKey(p.country), region: regionKey(p.region), variants: townVariants(p.town).join('|') }
}

export const GEOCODE_SQL = `
WITH wanted AS (
  -- Each typed place, as matching keys, with its country code and usual English name
  SELECT w.n, c.cc, c.name AS country, w.region, w.variants
  FROM jsonb_to_recordset($1::jsonb) AS w (n INT, country TEXT, region TEXT, variants TEXT)
  LEFT JOIN countries AS c ON c.key = w.country
),
tries AS (
  -- The names to try for each town, best first
  SELECT w.n, w.cc, w.region, t.key, t.try
  FROM wanted AS w
  CROSS JOIN LATERAL unnest(string_to_array(w.variants, '|')) WITH ORDINALITY AS t (key, try)
  WHERE w.cc IS NOT NULL AND w.variants <> ''
),
typed_regions AS (
  SELECT DISTINCT cc, region FROM wanted WHERE cc IS NOT NULL AND region <> ''
),
named_regions AS (
  -- Regions named by what was typed: the same words, or one inside the other
  SELECT t.cc, t.region, r.a1, r.a2, max(CASE WHEN r.key = t.region THEN 3 ELSE 2 END)::float8 AS score
  FROM typed_regions AS t
  JOIN regions AS r ON r.cc = t.cc
   AND (r.key = t.region
        OR ' ' || t.region || ' ' LIKE '% ' || r.key || ' %'
        OR ' ' || r.key || ' ' LIKE '% ' || t.region || ' %')
  GROUP BY t.cc, t.region, r.a1, r.a2
  UNION ALL
  -- Region codes written as they are, such as Italian provinces ("FI" for Florence)
  SELECT DISTINCT t.cc, t.region, p.a1, p.a2, 3::float8
  FROM typed_regions AS t
  JOIN places AS p ON p.cc = t.cc AND p.a2 = upper(t.region)
  WHERE length(t.region) BETWEEN 2 AND 3
),
region_hits AS (
  SELECT * FROM named_regions
  UNION ALL
  -- Near spellings of a region, only when nothing else matched ("West Yirkshire").
  -- Scored by how alike the names are (under 1), so the closest spelling wins.
  SELECT t.cc, t.region, r.a1, r.a2, name_similarity(r.key, t.region)
  FROM typed_regions AS t
  JOIN regions AS r ON r.cc = t.cc AND name_similarity(r.key, t.region) >= 0.5
  WHERE length(t.region) >= 5
    AND NOT EXISTS (SELECT 1 FROM named_regions AS nr WHERE nr.cc = t.cc AND nr.region = t.region)
),
named AS (
  -- Every town whose name, or other name, is one of the names to try
  SELECT t.n, t.try, t.region, p.id, p.name, p.cc, p.a1, p.a2, p.lat, p.lng, p.population
  FROM tries AS t
  JOIN places AS p ON p.cc = t.cc AND p.key = t.key
  UNION
  SELECT t.n, t.try, t.region, p.id, p.name, p.cc, p.a1, p.a2, p.lat, p.lng, p.population
  FROM tries AS t
  JOIN place_aliases AS a ON a.cc = t.cc AND a.key = t.key
  JOIN places AS p ON p.id = a.place_id
),
by_name AS (
  -- The best of those: earliest name tried, then in the region typed, then the most populous
  SELECT DISTINCT ON (m.n) m.n, m.try, m.name, m.lat, m.lng
  FROM named AS m
  LEFT JOIN region_hits AS h
    ON h.cc = m.cc AND h.region = m.region AND h.a1 = m.a1 AND h.a2 IN ('', m.a2)
  ORDER BY m.n, m.try, coalesce(h.score, 0) DESC, m.population DESC, m.id
),
slips AS MATERIALIZED (
  -- Towns not found by name: every spelling one slip away from what was typed.
  -- A letter typed twice or by mistake (removed), two letters swapped, one letter wrong, one left out.
  SELECT t.n, t.cc, t.region, e.key
  FROM tries AS t
  CROSS JOIN LATERAL (
    SELECT left(t.key, i - 1) || substr(t.key, i + 1)
    FROM generate_series(1, length(t.key)) AS i
    UNION
    SELECT left(t.key, i - 1) || substr(t.key, i + 1, 1) || substr(t.key, i, 1) || substr(t.key, i + 2)
    FROM generate_series(1, length(t.key) - 1) AS i
    UNION
    SELECT left(t.key, i - 1) || l.letter || substr(t.key, i + 1)
    FROM generate_series(1, length(t.key)) AS i, unnest(string_to_array('abcdefghijklmnopqrstuvwxyz ', NULL)) AS l (letter)
    UNION
    SELECT left(t.key, i) || l.letter || substr(t.key, i + 1)
    FROM generate_series(0, length(t.key)) AS i, unnest(string_to_array('abcdefghijklmnopqrstuvwxyz ', NULL)) AS l (letter)
  ) AS e (key)
  WHERE t.try = 1 AND length(t.key) >= 4
    AND NOT EXISTS (SELECT 1 FROM by_name AS b WHERE b.n = t.n)
),
by_spelling AS (
  -- The best town among those spellings: in the region typed, then the most populous
  SELECT DISTINCT ON (s.n) s.n, p.name, p.lat, p.lng
  FROM slips AS s
  JOIN places AS p ON p.cc = s.cc AND p.key = s.key
  LEFT JOIN region_hits AS h
    ON h.cc = p.cc AND h.region = s.region AND h.a1 = p.a1 AND h.a2 IN ('', p.a2)
  ORDER BY s.n, coalesce(h.score, 0) DESC, p.population DESC, p.id
),
best_region AS (
  -- For places still not found: the regions typed, best match only
  SELECT w.n, h.cc, h.a1, h.a2
  FROM wanted AS w
  JOIN region_hits AS h ON h.cc = w.cc AND h.region = w.region
  WHERE NOT EXISTS (SELECT 1 FROM by_name AS b WHERE b.n = w.n)
    AND NOT EXISTS (SELECT 1 FROM by_spelling AS s WHERE s.n = w.n)
    AND h.score = (SELECT max(h2.score) FROM region_hits AS h2 WHERE h2.cc = w.cc AND h2.region = w.region)
),
by_region AS (
  -- The middle of the region: the average position of the towns in it
  SELECT b.n, avg(p.lat) AS lat, avg(p.lng) AS lng
  FROM best_region AS b
  JOIN places AS p ON p.cc = b.cc AND p.a1 = b.a1 AND (b.a2 = '' OR p.a2 = b.a2)
  GROUP BY b.n
)
SELECT w.n,
       round(coalesce(b.lat, s.lat, r.lat)::numeric, 4)::float8 AS lat,
       round(coalesce(b.lng, s.lng, r.lng)::numeric, 4)::float8 AS lng,
       CASE WHEN b.n IS NOT NULL AND b.try = 1 THEN 'town'
            WHEN b.n IS NOT NULL THEN 'part of the town name'
            WHEN s.n IS NOT NULL THEN 'near spelling'
            WHEN r.n IS NOT NULL THEN 'region'
            ELSE '' END AS placed_by,
       coalesce(b.name, s.name, '') AS place,
       w.country
FROM wanted AS w
LEFT JOIN by_name AS b ON b.n = w.n
LEFT JOIN by_spelling AS s ON s.n = w.n
LEFT JOIN by_region AS r ON r.n = w.n
ORDER BY w.n
`

/** Finds every place in one query. Returns results in the same order as the inputs. */
export async function geocode(db: Queryable, places: PlaceInput[]): Promise<PlaceFound[]> {
  if (places.length === 0) return []
  const inputs = places.map(geocodeInput)
  const { rows } = await db.query(GEOCODE_SQL, [JSON.stringify(inputs)])
  const byN = new Map<number, PlaceFound>()
  for (const r of rows) {
    byN.set(Number(r.n), {
      lat: r.lat === null ? null : Number(r.lat),
      lng: r.lng === null ? null : Number(r.lng),
      placedBy: r.placed_by,
      place: r.place,
      country: r.country ?? null,
    })
  }
  return inputs.map((i) => byN.get(i.n) ?? { lat: null, lng: null, placedBy: '', place: '', country: null })
}
