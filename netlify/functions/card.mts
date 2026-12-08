import type { Config, Context } from '@netlify/functions'
import { getStore } from '@netlify/blobs'
import {
  CAP_EXEMPT_SLUG, SLUG_RE, buildCardPrompt, claimCard, drawCard, envCap, errorResponse, jsonResponse, loadYear,
  purgeYear, releaseCard, saveCard, summariseItems, takeDailySlot,
} from '../lib/ai.ts'

/**
 * GET  /api/years/:slug/card  the drawn card (from Netlify Blobs, store "cards", key = slug), cached for good.
 * POST /api/years/:slug/card  draws the card once with the AI Gateway image model and stores it.
 * The request body is never read or logged.
 */
export default async (req: Request, context: Context) => {
  const slug = context.params.slug ?? ''
  if (!SLUG_RE.test(slug)) return errorResponse(404, 'There is no year at that link.')
  const url = `/api/years/${slug}/card`
  const cards = getStore('cards')

  if (req.method === 'GET') {
    let blob
    try {
      blob = await cards.getWithMetadata(slug, { type: 'arrayBuffer' })
    } catch (e) {
      console.error(`card ${slug}: blob read failed: ${message(e)}`)
      return errorResponse(503, 'The card could not be fetched just now. Please try again in a few seconds.')
    }
    if (!blob) return errorResponse(404, 'No card has been drawn for this year yet.')
    const mime = typeof blob.metadata.mime === 'string' ? blob.metadata.mime : 'image/png'
    return new Response(blob.data, {
      headers: {
        'Content-Type': mime,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Netlify-Cache-Tag': `year-${slug}`,
      },
    })
  }
  if (req.method !== 'POST') return errorResponse(405, 'Use GET to see the card or POST to draw it.')

  let year
  try {
    year = await loadYear(slug)
  } catch (e) {
    console.error(`card ${slug}: database read failed: ${message(e)}`)
    return errorResponse(503, 'The database is waking up. Please try again in a few seconds.')
  }
  if (!year) return errorResponse(404, 'There is no year at that link.')
  if (year.cardKey) return jsonResponse({ url }, 200)
  if (!year.lines.length) return errorResponse(400, 'This year has no parcels to draw.')

  try {
    if (!(await claimCard(year.id))) return errorResponse(409, 'This card is being drawn right now. Please try again in a few seconds.')
    const exempt = slug === CAP_EXEMPT_SLUG
    if (!exempt && !(await takeDailySlot('card', envCap(process.env.CARD_DAILY_CAP, 6)))) {
      await releaseCard(year.id)
      return errorResponse(429, "Today's cards have all been drawn. Please come back tomorrow.")
    }
  } catch (e) {
    console.error(`card ${slug}: claim failed: ${message(e)}`)
    return errorResponse(503, 'The database is busy. Please try again in a few seconds.')
  }

  try {
    const items = summariseItems(year.lines).map((i) => i.title)
    const { bytes, mime } = await drawCard(buildCardPrompt({ home: year.home, items, names: year.story?.names }))
    await cards.set(slug, bytes.buffer as ArrayBuffer, { metadata: { mime, drawnAt: new Date().toISOString() } })
    await saveCard(year.id, slug)
    await purgeYear(slug)
    console.log(`card ${slug}: drawn, ${mime}, ${bytes.byteLength} bytes`)
    return jsonResponse({ url }, 201)
  } catch (e) {
    console.error(`card ${slug}: failed: ${message(e)}`)
    await releaseCard(year.id).catch(() => {})
    return errorResponse(503, 'The card could not be drawn just now. Please try again in a minute.')
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message.slice(0, 200) : 'unknown error')

export const config: Config = { path: '/api/years/:slug/card', method: ['GET', 'POST'] }
