import type { Config } from '@netlify/functions'
import { getDatabase } from '@netlify/database'
import OpenAI from 'openai'
import { GoogleGenAI } from '@google/genai'

/**
 * Private health check for the two platform pieces: Netlify Database and AI Gateway.
 * Needs the CHECK_TOKEN header, so visitors cannot spend AI credits through it.
 */
export default async (req: Request) => {
  const token = process.env.CHECK_TOKEN
  if (!token || req.headers.get('x-check-token') !== token) return new Response('Not found', { status: 404 })

  const url = new URL(req.url)
  const want = new Set((url.searchParams.get('only') ?? 'db,text').split(','))
  const out: Record<string, unknown> = {}

  if (want.has('db')) {
    out.db = await timed(async () => {
      const { sql } = getDatabase()
      const slug = `check-${Date.now()}`
      const [year] = await sql`INSERT INTO years (slug, home_town, home_lat, home_lng)
        VALUES (${slug}, 'Whitstable', 51.3607, 1.0256) RETURNING id`
      await sql`INSERT INTO parcels (year_id, sale_date, town, country, quantity, lat, lng, miles)
        VALUES (${year.id}, '2026-01-08', 'York', 'United Kingdom', 2, 53.959, -1.0815, 230)`
      const [row] = await sql`SELECT count(*)::int AS parcels, sum(quantity * miles)::float AS item_miles
        FROM parcels WHERE year_id = ${year.id}`
      await sql`DELETE FROM years WHERE id = ${year.id}`
      return row
    })
  }

  if (want.has('text')) {
    out.text = await timed(async () => {
      const openai = new OpenAI()
      const model = url.searchParams.get('textModel') ?? 'gpt-6-luna'
      const r = await openai.responses.create({ model, input: 'Reply with the single word: ready' })
      return { model, reply: r.output_text }
    })
  }

  if (want.has('image')) {
    out.image = await timed(async () => {
      const model = url.searchParams.get('imageModel') ?? 'gemini-3.1-flash-lite-image'
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: process.env.GOOGLE_GEMINI_BASE_URL ? { baseUrl: process.env.GOOGLE_GEMINI_BASE_URL } : undefined,
      })
      const r = await ai.models.generateContent({
        model,
        contents: 'A small hand-drawn postcard of a seaside town with parcels flying out over the sea. No text.',
        config: { responseModalities: ['IMAGE'] },
      })
      const parts = r.candidates?.[0]?.content?.parts ?? []
      const img = parts.find((p) => p.inlineData?.data)
      return { model, mime: img?.inlineData?.mimeType ?? null, bytes: img ? Math.round((img.inlineData!.data!.length * 3) / 4) : 0, usage: r.usageMetadata ?? null }
    })
  }

  out.gatewayEnv = {
    openai: Boolean(process.env.OPENAI_BASE_URL),
    gemini: Boolean(process.env.GOOGLE_GEMINI_BASE_URL),
    anthropic: Boolean(process.env.ANTHROPIC_BASE_URL),
    database: Boolean(process.env.NETLIFY_DB_URL),
  }
  return Response.json(out)
}

async function timed<T>(fn: () => Promise<T>) {
  const t = Date.now()
  try {
    const result = await fn()
    return { ok: true, ms: Date.now() - t, result } as const
  } catch (e) {
    return { ok: false, ms: Date.now() - t, error: e instanceof Error ? e.message.slice(0, 300) : String(e) } as const
  }
}

export const config: Config = { path: '/api/check' }
