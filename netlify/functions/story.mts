import type { Config, Context } from '@netlify/functions'
import {
  SLUG_RE, claimStory, envCap, errorResponse, jsonResponse, loadYear, purgeYear, releaseStory, saveStory,
  statsFromLines, takeDailySlot, writeStory, yearCacheHeaders,
} from '../lib/ai.ts'
import { loadYear as loadYearWithStats } from '../lib/years.ts'

/**
 * GET  /api/years/:slug/story  the stored story, or 404.
 * POST /api/years/:slug/story  writes the story once (AI Gateway text model), then returns the stored copy.
 * The request body is never read or logged.
 */
export default async (req: Request, context: Context) => {
  if (req.method !== 'GET' && req.method !== 'POST') return errorResponse(405, 'Use GET to read the story or POST to write it.')
  const slug = context.params.slug ?? ''
  if (!SLUG_RE.test(slug)) return errorResponse(404, 'There is no year at that link.')

  let year
  try {
    year = await loadYear(slug)
  } catch (e) {
    console.error(`story ${slug}: database read failed: ${message(e)}`)
    return errorResponse(503, 'The database is waking up. Please try again in a few seconds.')
  }
  if (!year) return errorResponse(404, 'There is no year at that link.')

  if (year.story) return jsonResponse({ story: year.story, model: year.storyModel, cached: true }, 200, req.method === 'GET' ? yearCacheHeaders(slug) : {})
  if (req.method === 'GET') return errorResponse(404, 'This year has no story yet.')

  if (!year.lines.length) return errorResponse(400, 'This year has no parcels to tell a story about.')
  try {
    if (!(await claimStory(year.id))) return errorResponse(409, 'This story is being written right now. Please try again in a few seconds.')
    if (!(await takeDailySlot('story', envCap(process.env.STORY_DAILY_CAP, 300)))) {
      await releaseStory(year.id)
      return errorResponse(429, "Today's stories have all been written. Please come back tomorrow.")
    }
  } catch (e) {
    console.error(`story ${slug}: claim failed: ${message(e)}`)
    return errorResponse(503, 'The database is busy. Please try again in a few seconds.')
  }

  try {
    // The figures the model is given are the ones the database worked out in SQL.
    const stats = (await loadYearWithStats(slug).catch(() => null))?.stats ?? statsFromLines(year.lines)
    const { story, model, attempts } = await writeStory({ home: year.home, shopName: year.shopName, lines: year.lines, stats })
    await saveStory(year.id, story, model)
    await purgeYear(slug)
    console.log(`story ${slug}: written in ${attempts} attempt${attempts === 1 ? '' : 's'}`)
    return jsonResponse({ story, model, cached: false }, 201)
  } catch (e) {
    console.error(`story ${slug}: failed: ${message(e)}`)
    await releaseStory(year.id).catch(() => {})
    return errorResponse(503, 'The story could not be written just now. Please try again in a minute.')
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message.slice(0, 200) : 'unknown error')

export const config: Config = { path: '/api/years/:slug/story', method: ['GET', 'POST'] }
