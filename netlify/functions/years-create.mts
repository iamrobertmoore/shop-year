import type { Config, Context } from '@netlify/functions'
import { countUpload } from '../lib/limits.ts'
import { LIMITS, validateUpload } from '../lib/validate.ts'
import { createYear, database, HomeNotFound } from '../lib/years.ts'

/**
 * POST /api/years: save a shop's year and get its share link.
 * Request bodies are never logged: they hold the seller's sales.
 */
export default async (req: Request, context: Context) => {
  const length = Number(req.headers.get('content-length') ?? 0)
  if (length > LIMITS.bodyBytes) return error(413, 'That upload is too big. One year can be up to 1 MB.')

  let body: unknown
  try {
    const text = await req.text()
    if (Buffer.byteLength(text) > LIMITS.bodyBytes) return error(413, 'That upload is too big. One year can be up to 1 MB.')
    body = JSON.parse(text)
  } catch {
    return error(400, 'That upload was not readable. Please try again from the Shop Year page.')
  }

  const checked = validateUpload(body)
  if (!checked.ok) return error(checked.status, checked.error)

  try {
    const db = database()
    const limit = await countUpload(db, context.ip ?? req.headers.get('x-nf-client-connection-ip') ?? '')
    if (!limit.ok) return error(429, limit.error)
    const year = await createYear(checked.value, db)
    return Response.json(year, { status: 201, headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    if (e instanceof HomeNotFound) return error(400, e.message)
    console.error('years-create failed:', e instanceof Error ? e.message : 'unknown error')
    return error(503, 'The map database is not answering just now. Please try again in a minute.')
  }
}

function error(status: number, message: string) {
  return Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } })
}

export const config: Config = { path: '/api/years', method: 'POST' }
