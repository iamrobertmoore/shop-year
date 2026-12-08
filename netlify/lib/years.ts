/**
 * A shop's year in the database: saving an upload, and reading it back with every figure
 * worked out by a SQL query whose exact text goes out with the answer.
 */
import { getDatabase } from '@netlify/database'
import { geocode, type Queryable } from './geocode.ts'
import { makeSlug, type Upload } from './validate.ts'

export function database(): Queryable {
  return getDatabase().pool as unknown as Queryable
}

export interface YearLine {
  parcel: number
  date: string
  town: string
  region: string
  country: string
  item: string
  variation: string
  quantity: number
  lat: number | null
  lng: number | null
  miles: number | null
  kind: string
}

export interface Working {
  key: string
  label: string
  sql: string
  rows: Record<string, unknown>[]
}

export interface YearStats {
  parcels: number
  items: number
  miles: number
  countries: { country: string; parcels: number }[]
  unplaced: number
  furthest: { town: string; country: string; miles: number } | null
  busiestDay: { date: string; parcels: number; tied: number } | null
  bestSeller: { item: string; kind: string; quantity: number } | null
  longestStreak: { from: string; to: string; days: number; tied: number } | null
  byMonth: number[]
  towns: number
  topTown: { town: string; country: string; parcels: number; tied: number; level: string[] } | null
  biggestParcel: { town: string; country: string; date: string; items: number } | null
}

export interface YearPayload {
  slug: string
  shop: { name: string; url: string }
  home: { town: string; region: string; country: string; lat: number; lng: number }
  createdAt: string
  lines: YearLine[]
  stats: YearStats
  workings: Working[]
}

/**
 * The queries behind every figure, for one year. The year id is a whole number from the database,
 * written into the text so the SQL shown to visitors is exactly the SQL that ran.
 */
export function statQueries(yearId: number): { key: keyof YearStats; label: string; sql: string }[] {
  const id = Number(yearId)
  if (!Number.isSafeInteger(id)) throw new Error('year id must be a whole number')
  return [
    {
      key: 'parcels',
      label: 'Parcels sent (order lines that shipped together count once)',
      sql: `SELECT count(DISTINCT parcel)::int AS parcels
FROM parcels
WHERE year_id = ${id}`,
    },
    {
      key: 'items',
      label: 'Items sold',
      sql: `SELECT coalesce(sum(quantity), 0)::int AS items
FROM parcels
WHERE year_id = ${id}`,
    },
    {
      key: 'miles',
      label: 'Total miles, as the crow flies from home to each parcel (the haversine formula)',
      sql: `SELECT coalesce(round(sum(miles)), 0)::int AS miles
FROM (
  SELECT DISTINCT ON (p.parcel)
         2 * 3958.8 * asin(least(1, sqrt(
           sin(radians(p.lat - y.home_lat) / 2) ^ 2
           + cos(radians(y.home_lat)) * cos(radians(p.lat))
             * sin(radians(p.lng - y.home_lng) / 2) ^ 2))) AS miles
  FROM parcels AS p
  JOIN years AS y ON y.id = p.year_id
  WHERE p.year_id = ${id} AND p.lat IS NOT NULL
  ORDER BY p.parcel
) AS one_row_per_parcel`,
    },
    {
      key: 'countries',
      label: 'Parcels by country',
      sql: `SELECT country, count(DISTINCT parcel)::int AS parcels
FROM parcels
WHERE year_id = ${id} AND country <> ''
GROUP BY country
ORDER BY parcels DESC, country`,
    },
    {
      key: 'unplaced',
      label: 'Parcels we could not put on the map',
      sql: `SELECT count(DISTINCT parcel)::int AS unplaced
FROM parcels
WHERE year_id = ${id} AND lat IS NULL`,
    },
    {
      key: 'furthest',
      label: 'The furthest parcel',
      sql: `SELECT CASE WHEN town <> '' THEN town ELSE region END AS town, country, miles
FROM parcels
WHERE year_id = ${id} AND miles IS NOT NULL
ORDER BY miles DESC, parcel
LIMIT 1`,
    },
    {
      key: 'busiestDay',
      label: 'The busiest day',
      sql: `SELECT to_char(sale_date, 'YYYY-MM-DD') AS date, count(DISTINCT parcel)::int AS parcels,
       -- How many days share that count, so a tie is said as a tie
       (count(*) OVER (PARTITION BY count(DISTINCT parcel)))::int AS tied
FROM parcels
WHERE year_id = ${id}
GROUP BY sale_date
ORDER BY parcels DESC, sale_date
LIMIT 1`,
    },
    {
      key: 'bestSeller',
      label: 'The best seller',
      sql: `SELECT min(item) AS item, kind, sum(quantity)::int AS quantity
FROM parcels
WHERE year_id = ${id}
GROUP BY kind, CASE WHEN kind = '' THEN item END
ORDER BY quantity DESC, item
LIMIT 1`,
    },
    {
      key: 'longestStreak',
      label: 'The longest run of days in a row with at least one sale',
      sql: `WITH sale_days AS (
  SELECT DISTINCT sale_date
  FROM parcels
  WHERE year_id = ${id}
),
runs AS (
  -- Days in a row share the same date minus their position in the list
  SELECT sale_date, sale_date - (row_number() OVER (ORDER BY sale_date))::int AS run
  FROM sale_days
)
SELECT to_char(min(sale_date), 'YYYY-MM-DD') AS "from",
       to_char(max(sale_date), 'YYYY-MM-DD') AS "to",
       count(*)::int AS days,
       (count(*) OVER (PARTITION BY count(*)))::int AS tied
FROM runs
GROUP BY run
ORDER BY days DESC, min(sale_date)
LIMIT 1`,
    },
    {
      key: 'byMonth',
      label: 'Parcels by month',
      sql: `SELECT m.month, count(DISTINCT p.parcel)::int AS parcels
FROM generate_series(1, 12) AS m (month)
LEFT JOIN parcels AS p
  ON p.year_id = ${id} AND extract(month FROM p.sale_date) = m.month
GROUP BY m.month
ORDER BY m.month`,
    },
    {
      key: 'towns',
      label: 'Towns the parcels went to',
      sql: `SELECT count(DISTINCT (town, region, country))::int AS towns
FROM parcels
WHERE year_id = ${id} AND town <> '' AND lat IS NOT NULL`,
    },
    {
      key: 'topTown',
      label: 'The town that had the most parcels',
      sql: `WITH towns AS (
  SELECT town, country, count(DISTINCT parcel)::int AS parcels, min(sale_date) AS first
  FROM parcels
  WHERE year_id = ${id} AND town <> ''
  GROUP BY town, region, country
)
SELECT town, country, parcels,
       -- Every town level with the top one, so a tie is said as a tie
       (SELECT count(*) FROM towns AS t WHERE t.parcels = towns.parcels)::int AS tied,
       (SELECT string_agg(t.town, '|' ORDER BY t.first) FROM towns AS t WHERE t.parcels = towns.parcels) AS level
FROM towns
ORDER BY parcels DESC, first
LIMIT 1`,
    },
    {
      key: 'biggestParcel',
      label: 'The biggest single parcel',
      sql: `SELECT min(CASE WHEN town <> '' THEN town ELSE region END) AS town, min(country) AS country,
       to_char(min(sale_date), 'YYYY-MM-DD') AS date, sum(quantity)::int AS items
FROM parcels
WHERE year_id = ${id}
GROUP BY parcel
ORDER BY items DESC, min(sale_date)
LIMIT 1`,
    },
  ]
}

/** Turns the rows each query returned into the stats object. */
export function statsFromRows(rows: Partial<Record<keyof YearStats, Record<string, any>[]>>): YearStats {
  const first = (k: keyof YearStats) => rows[k]?.[0]
  const furthest = first('furthest')
  const busiest = first('busiestDay')
  const best = first('bestSeller')
  const streak = first('longestStreak')
  const top = first('topTown')
  const big = first('biggestParcel')
  return {
    parcels: Number(first('parcels')?.parcels ?? 0),
    items: Number(first('items')?.items ?? 0),
    miles: Number(first('miles')?.miles ?? 0),
    countries: (rows.countries ?? []).map((r) => ({ country: String(r.country), parcels: Number(r.parcels) })),
    unplaced: Number(first('unplaced')?.unplaced ?? 0),
    furthest: furthest ? { town: String(furthest.town), country: String(furthest.country), miles: Number(furthest.miles) } : null,
    busiestDay: busiest ? { date: String(busiest.date), parcels: Number(busiest.parcels), tied: Number(busiest.tied ?? 1) } : null,
    bestSeller: best ? { item: String(best.item), kind: String(best.kind), quantity: Number(best.quantity) } : null,
    longestStreak: streak ? { from: String(streak.from), to: String(streak.to), days: Number(streak.days), tied: Number(streak.tied ?? 1) } : null,
    byMonth: Array.from({ length: 12 }, (_, i) => Number((rows.byMonth ?? []).find((r) => Number(r.month) === i + 1)?.parcels ?? 0)),
    towns: Number(first('towns')?.towns ?? 0),
    topTown: top
      ? { town: String(top.town), country: String(top.country), parcels: Number(top.parcels), tied: Number(top.tied ?? 1), level: String(top.level ?? top.town).split('|') }
      : null,
    biggestParcel: big ? { town: String(big.town), country: String(big.country), date: String(big.date), items: Number(big.items) } : null,
  }
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

/** One year, ready for GET /api/years/:slug (without the story and card), or null if there is none. */
export async function loadYear(slug: string, db: Queryable = database()): Promise<YearPayload | null> {
  const { rows: years } = await db.query(
    `SELECT id, slug, shop_name, shop_url, home_town, home_region, home_country, home_lat, home_lng, created_at
     FROM years WHERE slug = $1`,
    [slug],
  )
  const y = years[0]
  if (!y) return null
  const queries = statQueries(Number(y.id))
  const [lineRows, ...results] = await Promise.all([
    db.query(
      `SELECT parcel, to_char(sale_date, 'YYYY-MM-DD') AS date, town, region, country, item, variation, quantity,
              lat, lng, miles, kind
       FROM parcels WHERE year_id = $1
       ORDER BY sale_date, parcel, id`,
      [y.id],
    ),
    ...queries.map((q) => db.query(q.sql)),
  ])
  const workings: Working[] = queries.map((q, i) => ({ key: q.key, label: q.label, sql: q.sql, rows: results[i].rows }))
  const stats = statsFromRows(Object.fromEntries(workings.map((w) => [w.key, w.rows])))
  return {
    slug: y.slug,
    shop: { name: y.shop_name, url: y.shop_url },
    home: { town: y.home_town, region: y.home_region, country: y.home_country, lat: Number(y.home_lat), lng: Number(y.home_lng) },
    createdAt: new Date(y.created_at).toISOString(),
    lines: lineRows.rows.map((l) => ({
      parcel: Number(l.parcel),
      date: l.date,
      town: l.town,
      region: l.region,
      country: l.country,
      item: l.item,
      variation: l.variation,
      quantity: Number(l.quantity),
      lat: num(l.lat),
      lng: num(l.lng),
      miles: num(l.miles),
      kind: l.kind,
    })),
    stats,
    workings,
  }
}

/**
 * The story and card for a year, if they have been made. Read from whatever columns exist, so this
 * works before and after the story migration: years.story (JSON) and any years.card* column.
 */
export async function loadStoryAndCard(slug: string, db: Queryable = database()): Promise<{ story: unknown; card: string | null }> {
  const { rows } = await db.query(`SELECT to_jsonb(y) AS year FROM years AS y WHERE slug = $1`, [slug])
  const year = (rows[0]?.year ?? {}) as Record<string, unknown>
  const story = year.story ?? null
  // A card counts once its picture is stored (card_key), not while one is being drawn.
  const hasCard = typeof year.card_key === 'string' && year.card_key !== ''
  return { story, card: hasCard ? `/api/years/${slug}/card` : null }
}

export class HomeNotFound extends Error {}

/** Saves an upload: finds every place in SQL, then stores the year and its lines in one statement. */
export async function createYear(upload: Upload, db: Queryable = database()): Promise<{ slug: string; url: string }> {
  // Every distinct place once; the home is place 0.
  const places = [upload.home]
  const indexOf = new Map<string, number>()
  const lineIndex = upload.lines.map((l) => {
    const k = JSON.stringify([l.town, l.region, l.country])
    let i = indexOf.get(k)
    if (i === undefined) {
      i = places.length
      indexOf.set(k, i)
      places.push({ town: l.town, region: l.region, country: l.country })
    }
    return i
  })
  const found = await geocode(db, places)
  const home = found[0]
  if (home.lat === null || home.lng === null || home.placedBy === 'region') {
    throw new HomeNotFound(
      `We could not find ${upload.home.town} in ${upload.home.country} on the map. Check the spelling of your home town and country.`,
    )
  }

  const lines = upload.lines.map((l, i) => {
    const f = found[lineIndex[i]]
    // Countries are stored by their usual English name, so "UK" and "United Kingdom" count together.
    return { ...l, country: f.country ?? l.country, lat: f.lat, lng: f.lng, placed_by: f.placedBy }
  })
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = makeSlug(upload.home.town)
    const { rows } = await db.query(
      `WITH new_year AS (
         INSERT INTO years (slug, shop_name, shop_url, home_town, home_region, home_country, home_lat, home_lng)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (slug) DO NOTHING
         RETURNING id, home_lat, home_lng
       ),
       new_lines AS (
       INSERT INTO parcels (year_id, parcel, sale_date, town, region, country, item, variation, quantity,
                            lat, lng, miles, placed_by)
       SELECT y.id, l.parcel, l.date::date, l.town, l.region, l.country, l.item, l.variation, l.quantity,
              l.lat, l.lng, round(miles_between(y.home_lat, y.home_lng, l.lat, l.lng)::numeric, 1), l.placed_by
       FROM new_year AS y
       CROSS JOIN jsonb_to_recordset($9::jsonb) AS l (parcel INT, date TEXT, town TEXT, region TEXT, country TEXT,
                                                      item TEXT, variation TEXT, quantity INT,
                                                      lat FLOAT8, lng FLOAT8, placed_by TEXT)
       RETURNING year_id
       )
       SELECT count(*)::int AS saved FROM new_lines`,
      [slug, upload.shop.name, upload.shop.url, upload.home.town, upload.home.region, home.country ?? upload.home.country, home.lat, home.lng, JSON.stringify(lines)],
    )
    if (Number(rows[0]?.saved) > 0) return { slug, url: `/y/${slug}` }
  }
  throw new Error('could not make a unique share link')
}
