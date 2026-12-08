import type { Config } from '@netlify/functions'
import { database } from '../lib/years.ts'

/**
 * GET /api/totals: every shop's year on the site added together, in one query across all the rows.
 * Years made from the built-in sample file are left out, so the figure counts real shops only.
 * The CDN keeps the answer for ten minutes.
 */
export const TOTALS_SQL = `SELECT count(DISTINCT y.id)::int AS shops,
       count(DISTINCT (p.year_id, p.parcel))::int AS parcels,
       coalesce(round(sum(p.miles) FILTER (WHERE p.first_line)), 0)::int AS miles,
       count(DISTINCT p.country) FILTER (WHERE p.country <> '')::int AS countries
FROM years AS y
JOIN (
  -- One mileage per parcel: a parcel of three lines travelled once
  SELECT year_id, parcel, country, miles,
         row_number() OVER (PARTITION BY year_id, parcel ORDER BY id) = 1 AS first_line
  FROM parcels
) AS p ON p.year_id = y.id
WHERE y.shop_name NOT ILIKE '%made-up%' AND y.shop_name NOT ILIKE '%sample%'`

export default async () => {
  try {
    const { rows } = await database().query(TOTALS_SQL)
    return Response.json(
      { ...rows[0], sql: TOTALS_SQL },
      { headers: { 'Cache-Control': 'public, max-age=0, must-revalidate', 'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=600' } },
    )
  } catch (e) {
    console.error('totals failed:', e instanceof Error ? e.message : 'unknown error')
    return Response.json({ error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}

export const config: Config = { path: '/api/totals', method: 'GET' }
