// Types kept local so the edge bundle needs no extra package.
interface Context { next: () => Promise<Response> }

/**
 * A shared year's page is the same index.html as the home page. Link previews and crawlers do not run
 * the page's script, so this writes the year's own title, miles and picture into the HTML on the way out.
 * The year comes from the cached API; if it is slow or missing, the page goes out unchanged.
 */
export default async (req: Request, context: Context) => {
  const res = await context.next()
  const slug = new URL(req.url).pathname.split('/')[2] ?? ''
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(slug) || !res.headers.get('content-type')?.includes('text/html')) return res

  const year = await Promise.race([
    fetch(new URL(`/api/years/${slug}`, req.url)).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), 2500)),
  ])
  if (!year?.stats) return res

  const nf = new Intl.NumberFormat('en-GB')
  const miles = nf.format(year.stats.miles)
  const town = String(year.home?.town ?? '')
  const shop = String(year.shop?.name ?? '')
  const title = `Shop Year: ${miles} miles from ${town}`
  const description = `${nf.format(year.stats.parcels)} parcels to ${year.stats.countries.length} countries, posted from ${town}${shop ? ` by ${shop}` : ''}.`
  const origin = new URL(req.url).origin
  const image = year.card ? `${origin}${year.card}` : `${origin}/og.png`
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

  let html = await res.text()
  html = html
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${esc(title)}`)
    .replace(/(<meta (?:name|property)="(?:og:)?description" content=")[^"]*/g, `$1${esc(description)}`)
    .replace(/(<meta property="og:image" content=")[^"]*/, `$1${esc(image)}`)
    .replace(/(<meta property="og:image:alt" content=")[^"]*/, `$1${esc(`A sea chart of every parcel posted from ${town}: ${miles} miles.`)}`)
    .replace(/(<meta property="og:url" content=")[^"]*/, `$1${esc(`${origin}/y/${slug}`)}`)
    .replace(/<span id="miles">[^<]*<\/span>/, `<span id="miles">${miles}</span>`)
    .replace(/<span class="rest" id="what">[^<]*<\/span>/, `<span class="rest" id="what">posted from ${esc(town)}.</span>`)
  if (year.card) html = html.replace(/<meta property="og:image:width"[^>]*>\s*<meta property="og:image:height"[^>]*>/, '')

  const headers = new Headers(res.headers)
  headers.delete('content-length')
  return new Response(html, { status: res.status, headers })
}

export const config = { path: '/y/*' }
