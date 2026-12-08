/**
 * Writes netlify/database/migrations/0005_robert_year.sql: the maker's own 2026, seeded from
 * src/data/year-2026.json (already anonymised: town or region, country, item, quantity and date only).
 *
 *   node scripts/build-seed.ts
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

interface Line {
  parcel: number; date: string; town: string; region: string; country: string; item: string; variation: string
  quantity: number; lat: number | null; lng: number | null; kind: string
}

const root = join(import.meta.dirname, '..')
const year = JSON.parse(readFileSync(join(root, 'src', 'data', 'year-2026.json'), 'utf8')) as { parcels: Line[] }

const text = (s: string) => `'${s.replace(/'/g, "''")}'`
const num = (n: number | null) => (n === null ? 'NULL' : String(n))
const rows = year.parcels.map((l) =>
  `  (${l.parcel}, DATE ${text(l.date)}, ${text(l.town)}, ${text(l.region)}, ${text(l.country)}, ${text(l.item)}, ` +
  `${text(l.variation)}, ${l.quantity}, ${text(l.kind)}, ${num(l.lat)}, ${num(l.lng)})`,
)

const sql = `-- The maker's own year: creationsfromrob, 2026, shipped from Whitstable.
-- Written by scripts/build-seed.ts from src/data/year-2026.json; do not edit by hand.
-- Only town or region, country, item, variation, quantity and date: never a buyer.
-- Runs once: if the slug already exists nothing is inserted.

WITH new_year AS (
  INSERT INTO years (slug, shop_name, shop_url, home_town, home_region, home_country, home_lat, home_lng)
  VALUES ('whitstable-2026', 'creationsfromrob', 'https://www.etsy.com/uk/shop/creationsfromrob',
          'Whitstable', 'Kent', 'United Kingdom', 51.3607, 1.0256)
  ON CONFLICT (slug) DO NOTHING
  RETURNING id, home_lat, home_lng
)
INSERT INTO parcels (year_id, parcel, sale_date, town, region, country, item, variation, quantity, kind,
                     lat, lng, miles, placed_by)
SELECT y.id, v.parcel, v.sale_date, v.town, v.region, v.country, v.item, v.variation, v.quantity, v.kind,
       v.lat, v.lng,
       round(miles_between(y.home_lat, y.home_lng, v.lat, v.lng)::numeric, 1),
       CASE WHEN v.lat IS NULL THEN '' ELSE 'seed' END
FROM new_year AS y
CROSS JOIN (VALUES
${rows.join(',\n')}
) AS v (parcel, sale_date, town, region, country, item, variation, quantity, kind, lat, lng);
`

writeFileSync(join(root, 'netlify', 'database', 'migrations', '0005_robert_year.sql'), sql)
console.log(`0005_robert_year.sql: ${rows.length} lines`)
