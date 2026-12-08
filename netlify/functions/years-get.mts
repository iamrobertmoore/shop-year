import type { Config, Context } from '@netlify/functions'
import { isSlug } from '../lib/validate.ts'
import { database, loadStoryAndCard, loadYear } from '../lib/years.ts'

/**
 * GET /api/years/:slug: one shop's year, every figure with the SQL that worked it out.
 * A year never changes after it is made except for its story and card, so the CDN keeps it until
 * the year-<slug> cache tag is purged.
 */
export default async (_req: Request, context: Context) => {
  const slug = context.params.slug ?? ''
  if (!isSlug(slug)) return notFound()
  try {
    const db = database()
    const [year, extras] = await Promise.all([loadYear(slug, db), loadStoryAndCard(slug, db)])
    if (!year) return notFound()
    return Response.json(
      { ...year, story: extras.story, card: extras.card },
      {
        headers: {
          'Cache-Control': 'public, max-age=0, must-revalidate',
          'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=31536000',
          'Netlify-Cache-Tag': `year-${slug}`,
        },
      },
    )
  } catch (e) {
    console.error('years-get failed:', e instanceof Error ? e.message : 'unknown error')
    return Response.json(
      { error: 'The map database is not answering just now. Please try again in a minute.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}

function notFound() {
  return Response.json(
    { error: 'There is no year at this link. Check the address, or make your own.' },
    { status: 404, headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' } },
  )
}

export const config: Config = { path: '/api/years/:slug', method: 'GET' }
