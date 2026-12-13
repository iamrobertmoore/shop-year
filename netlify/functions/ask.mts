import type { Config, Context } from '@netlify/functions'
import { createHash } from 'node:crypto'
import { SLUG_RE, STORY_MODEL, envCap, errorResponse, jsonResponse, readQuestion, takeDailySlot } from '../lib/ai.ts'
import {
  ASK_VERSION, MAX_QUESTION, UNANSWERABLE, answerFrom, litParcels, buildAskPrompt, buildAskQuery, cleanSpec, normaliseQuestion, type AskRow, type AskSpec,
} from '../lib/ask.ts'
import { database } from '../lib/years.ts'

/**
 * GET  /api/years/:slug/ask?q=...   (the page uses this: answers are kept at the edge, so a shared link is quick)
 * POST /api/years/:slug/ask  {question}
 * The text model picks a query shape; the database runs the SQL built from it; the reply carries the
 * answer, the SQL with its parameters, and the rows. A question asked before skips the model.
 */
export default async (req: Request, context: Context) => {
  const slug = context.params.slug ?? ''
  if (!SLUG_RE.test(slug)) return errorResponse(404, 'There is no year at that link.')

  let question = ''
  if (req.method === 'GET') {
    question = (new URL(req.url).searchParams.get('q') ?? '').replace(/\s+/g, ' ').trim()
  } else {
    try {
      const body = (await req.json()) as { question?: unknown }
      question = typeof body.question === 'string' ? body.question.replace(/\s+/g, ' ').trim() : ''
    } catch {
      return errorResponse(400, 'Send the question as JSON: {"question": "..."}')
    }
  }
  // An answer is the same for everyone until the year changes; GET answers are kept at the edge, purged with the year.
  const kept: Record<string, string> =
    req.method === 'GET'
      ? {
          'Cache-Control': 'public, max-age=0, must-revalidate',
          'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=86400',
          'Netlify-Cache-Tag': `year-${slug}`,
          'Netlify-Vary': 'query=q',
        }
      : {}
  if (question.length < 3) return errorResponse(400, 'Type a question first.')
  if (question.length > MAX_QUESTION) return errorResponse(400, `Keep the question under ${MAX_QUESTION} characters.`)

  const db = database()
  let year: { id: number; home_town: string; home_country: string; year: number } | undefined
  try {
    const { rows } = await db.query(
      `SELECT y.id, y.home_town, y.home_country,
              coalesce(extract(year FROM max(p.sale_date)), extract(year FROM now()))::int AS year
       FROM years AS y LEFT JOIN parcels AS p ON p.year_id = y.id
       WHERE y.slug = $1
       GROUP BY y.id`,
      [slug],
    )
    year = rows[0] as typeof year
  } catch (e) {
    console.error(`ask ${slug}: database read failed: ${message(e)}`)
    return errorResponse(503, 'The database is waking up. Please try again in a few seconds.')
  }
  if (!year) return errorResponse(404, 'There is no year at that link.')
  const yearId = Number(year.id)

  // Only a hash of the question is stored, so the words a visitor typed are never kept.
  const key = createHash('sha256').update(`${ASK_VERSION}:${normaliseQuestion(question)}`).digest('hex')
  let spec: AskSpec | null = null
  let remembered = false
  try {
    const { rows } = await db.query(
      `UPDATE asks SET asked = asked + 1 WHERE year_id = $1 AND question = $2 RETURNING spec`,
      [yearId, key],
    )
    if (rows[0]) {
      spec = cleanSpec(rows[0].spec)
      remembered = spec !== null
    }
  } catch (e) {
    console.warn(`ask ${slug}: cache read skipped: ${message(e)}`)
  }

  if (!spec) {
    try {
      if (!(await takeDailySlot('ask', envCap(process.env.ASK_DAILY_CAP, 400)))) {
        return errorResponse(429, "Today's questions have all been asked. Try one of the examples, or come back tomorrow.")
      }
      const { rows: names } = await db.query(
        `SELECT
           array(SELECT DISTINCT country FROM parcels WHERE year_id = $1 AND country <> '' ORDER BY 1) AS countries,
           array(SELECT DISTINCT region FROM parcels WHERE year_id = $1 AND region <> '' ORDER BY 1) AS regions,
           array(SELECT town FROM parcels WHERE year_id = $1 AND town <> '' GROUP BY town ORDER BY count(*) DESC, town LIMIT 200) AS towns,
           array(SELECT DISTINCT CASE WHEN kind <> '' THEN kind ELSE item END FROM parcels WHERE year_id = $1 ORDER BY 1) AS kinds`,
        [yearId],
      )
      const prompt = buildAskPrompt({
        question,
        home: { town: year.home_town, country: year.home_country },
        year: Number(year.year),
        countries: names[0].countries,
        regions: names[0].regions,
        towns: names[0].towns,
        kinds: names[0].kinds,
      })
      spec = await readQuestion(prompt)
    } catch (e) {
      console.error(`ask ${slug}: model failed: ${message(e)}`)
      return errorResponse(503, 'The question could not be read just now. Please try again in a minute.')
    }
    if (!spec) return errorResponse(503, 'The question could not be read just now. Please try again in a minute.')
    await db
      .query(`INSERT INTO asks (year_id, question, spec) VALUES ($1, $2, $3::jsonb) ON CONFLICT DO NOTHING`, [yearId, key, JSON.stringify(spec)])
      .catch((e) => console.warn(`ask ${slug}: cache write skipped: ${message(e)}`))
  }

  if (!spec.answerable) return jsonResponse({ answerable: false, answer: UNANSWERABLE, spec, remembered }, 200, kept)

  const { sql, params } = buildAskQuery(yearId, spec)
  let rows: AskRow[]
  try {
    const r = await db.query(sql, params)
    rows = r.rows.map((x) => ({
      label: String(x.label ?? ''),
      parcels: Number(x.parcels),
      items: Number(x.items),
      miles: Number(x.miles),
      first: String(x.first ?? ''),
      ids: Array.isArray(x.parcel_ids) ? x.parcel_ids.map(Number) : [],
    }))
  } catch (e) {
    console.error(`ask ${slug}: query failed: ${message(e)}`)
    return errorResponse(503, 'The database could not answer that just now. Please try again.')
  }
  const lit = litParcels(spec, rows)
  return jsonResponse({ answerable: true, answer: answerFrom(spec, rows), spec, model: STORY_MODEL, sql, params, rows: rows.map(({ ids, ...r }) => r), lit, remembered }, 200, kept)
}

const message = (e: unknown) => (e instanceof Error ? e.message.slice(0, 200) : 'unknown error')

export const config: Config = { path: '/api/years/:slug/ask', method: ['GET', 'POST'] }
