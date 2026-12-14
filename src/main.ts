import robertYear from './data/year-2026.json'
import { HarbourChart, type Bounds } from './chart'
import { drawCard, loadImage } from './card'
import { groupParcels, longestStreak, yearStats, type PlacedLine, type Year } from './lib/stats'
import { parseOrders, type Parcel as OutgoingLine } from './lib/parse'
import { ApiError, askYear, createYear, drawCard as requestPicture, getYear, tellStory, type ApiYear, type Story, type Working } from './lib/api'

const ROBERT = 'whitstable-2026'
/** The inset on the maker's own chart, as designed and reviewed: Britain, Channel to Firth of Forth. */
const BRITAIN: Bounds = [[-6.4, 49.85], [2.1, 56.1]]
const MAX_LINES = 3000

const nf = new Intl.NumberFormat('en-GB')
const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const slugFromPath = location.pathname.match(/^\/y\/([a-z0-9-]{3,80})\/?$/)?.[1] ?? null
const isHome = !slugFromPath
const params = new URLSearchParams(location.search)
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches || params.has('still')
/** A question carried by the link (?ask=...), answered on arrival. */
const askedByLink = params.get('ask')?.slice(0, 160).trim() ?? ''

interface View {
  slug: string
  shop: { name: string; url: string }
  home: ApiYear['home']
  lines: PlacedLine[]
  stats: ApiYear['stats']
  workings: Working[]
  story: Story | null
  card: string | null
  fromDatabase: boolean
}

// ---------------------------------------------------------------- the view

function localStats(lines: PlacedLine[]): ApiYear['stats'] {
  const s = yearStats(lines)
  const parcels = groupParcels(lines)
  return {
    parcels: s.parcels,
    items: s.items,
    miles: s.miles,
    countries: s.countries.map((country) => ({ country, parcels: parcels.filter((p) => p.country === country).length })),
    unplaced: s.unplaced,
    furthest: s.furthest ? { town: s.furthest.town, country: s.furthest.country, miles: s.furthest.miles ?? 0 } : null,
    busiestDay: s.busiestDay,
    bestSeller: s.bestSeller ? { item: '', kind: s.bestSeller.kind, quantity: s.bestSeller.quantity } : null,
    longestStreak: longestStreak(parcels.map((p) => p.date)),
    byMonth: s.byMonth,
    ...townFigures(parcels),
  }
}

/** Towns reached, the town with most parcels and the biggest parcel, for the copy of the year shipped with the page. */
function townFigures(parcels: ReturnType<typeof groupParcels>) {
  const placed = parcels.filter((p) => p.lat != null && p.town)
  const byTown = new Map<string, { town: string; country: string; parcels: number; first: string }>()
  for (const p of placed) {
    const key = `${p.town}|${p.region}|${p.country}`
    const t = byTown.get(key) ?? { town: p.town, country: p.country, parcels: 0, first: p.date }
    t.parcels++
    byTown.set(key, t)
  }
  const ranked = [...byTown.values()].sort((a, b) => b.parcels - a.parcels || a.first.localeCompare(b.first))
  const top = ranked[0]
  const level = top ? ranked.filter((t) => t.parcels === top.parcels).map((t) => t.town) : []
  const big = [...parcels].sort((a, b) => b.items - a.items || a.date.localeCompare(b.date))[0]
  return {
    towns: byTown.size,
    topTown: top ? { town: top.town, country: top.country, parcels: top.parcels, tied: level.length, level } : null,
    biggestParcel: big ? { town: big.town || big.region, country: big.country, date: big.date, items: big.items } : null,
  }
}

/** "London, 6 of them", or for a tie "York and Manchester, 7 each". */
function townsLevel(t: { town: string; parcels: number; tied?: number; level?: string[] }) {
  const level = t.level?.length ? t.level : [t.town]
  if (level.length < 2) return `${t.town}, ${t.parcels} of them`
  const named = level.length > 3 ? `${level.slice(0, 2).join(', ')} and ${level.length - 2} more` : `${level.slice(0, -1).join(', ')} and ${level.at(-1)}`
  return `${named}, ${t.parcels} each`
}

/** Metres of pole, when the listing's variations give lengths in centimetres. */
function poleMetres(v: View) {
  const cm = v.lines.reduce((sum, l) => {
    const m = /length:\s*(\d+(?:\.\d+)?)\s*cm/i.exec(l.variation)
    return m ? sum + Number(m[1]) * l.quantity : sum
  }, 0)
  return Math.round(cm / 100)
}

function factsLine(v: View) {
  const s = v.stats
  const metres = poleMetres(v)
  const where = s.towns ? `${nf.format(s.towns)} towns` : `${s.countries.length} ${s.countries.length === 1 ? 'country' : 'countries'}`
  return `${nf.format(s.parcels)} parcels to ${where}${metres ? `, ${nf.format(metres)} metres of pole` : `, ${nf.format(s.items)} pieces`}.`
}

function fromApi(y: ApiYear): View {
  return { ...y, fromDatabase: true }
}

// A name the model already gave in the plural ("wax melts") is left as it is; "glass" still becomes "glasses".
const plural = (w: string) =>
  /(ss|x|ch|sh|z)$/.test(w) ? `${w}es` : /s$/.test(w) ? w : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`

function kinds(lines: PlacedLine[]) {
  const m = new Map<string, number>()
  for (const l of lines) if (l.kind) m.set(l.kind, (m.get(l.kind) ?? 0) + l.quantity)
  return [...m].sort((a, b) => b[1] - a[1])
}

function kindsPhrase(lines: PlacedLine[]) {
  const k = kinds(lines).map(([name]) => plural(name))
  if (!k.length) return 'parcels'
  if (k.length === 1) return k[0]
  if (k.length === 2) return `${k[0]} and ${k[1]}`
  return `${k[0]}, ${k[1]} and more`
}

const yearOf = (v: View) => {
  const counts = new Map<string, number>()
  for (const l of v.lines) counts.set(l.date.slice(0, 4), (counts.get(l.date.slice(0, 4)) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '2026'
}

const whatLine = (v: View) =>
  isHome
    ? `of ${kindsPhrase(v.lines)}, posted from my workshop in ${v.home.town} in ${yearOf(v)}.`
    : `of ${kindsPhrase(v.lines)}, posted from ${v.home.town} in ${yearOf(v)}.`

// ---------------------------------------------------------------- the chart and its cartouche

const milesEl = $('miles')
const plotting = $('plotting')
const cartouche = $('cartouche')
let chart: HarbourChart | null = null
let view: View | null = null

function startChart(v: View) {
  const parcels = groupParcels(v.lines)
  chart = new HarbourChart({
    canvas: $<HTMLCanvasElement>('chart'),
    home: v.home,
    homeWaters: v.slug === ROBERT ? BRITAIN : undefined,
    parcels,
    duration: Math.min(11, Math.max(7, parcels.length / 8)),
    safeArea: () => {
      if (window.matchMedia('(max-width: 760px)').matches) return null
      // Height counts from the cartouche's top to the chart's bottom edge: the box floats a little above it.
      const r = cartouche.getBoundingClientRect()
      const c = $('chart').getBoundingClientRect()
      return { left: r.left - c.left, bottom: 0, width: r.width, height: c.bottom - r.top }
    },
    onTick: ({ shown, current, date, miles, done, intro }) => {
      cartouche.classList.add('live')
      const s = view!.stats
      if (intro) {
        milesEl.textContent = '0'
        plotting.textContent = `${[v.home.town, v.home.region].filter(Boolean).join(', ')}. Every parcel starts here.`
        return
      }
      if (done) {
        showHint()
        milesEl.textContent = nf.format(s.miles)
        plotting.textContent = factsLine(view!)
        return
      }
      milesEl.textContent = nf.format(Math.round(miles))
      if (date) plotting.textContent = `${longDate(date)}${current ? `, to ${current.town}` : ''}. Parcel ${shown.length} of ${s.parcels}.`
    },
  })
  // A shared question skips the year playing: the chart is drawn whole, ready for the answer to light.
  if (reduced || askedByLink) chart.showFinished()
  else chart.play()
  if (import.meta.env.DEV) Object.assign(window, { __chart: chart })
  syncZoom()
}

// ---------------------------------------------------------------- zooming in, and the ports of call

const canvas = $<HTMLCanvasElement>('chart')
const port = $('port')
const zoomOut = $<HTMLButtonElement>('zoom-out')
const zoomWhole = $('zoom-whole')

// A quiet hint, once the year has played, that the ports open; gone for good once a port has been opened or the chart zoomed.
const hint = $('zoom-hint')
let hintUsed = false
function showHint() {
  if (!hintUsed) hint.classList.add('shown')
}
function dropHint() {
  hintUsed = true
  hint.classList.remove('shown')
}

function syncZoom() {
  const k = chart?.zoom ?? 1
  if (k > 1) dropHint()
  canvas.classList.toggle('zoomed', k > 1)
  zoomOut.disabled = k <= 1
  zoomWhole.hidden = k <= 1
}

const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function itemsLine(p: { lines: PlacedLine[]; items: number }) {
  const k = kinds(p.lines)
  if (!k.length) return `${p.items} ${p.items === 1 ? 'piece' : 'pieces'}`
  return k.map(([name, n]) => `${n} ${n === 1 ? name : plural(name)}`).join(', ')
}

function showPort(x: number, y: number, pinned: boolean) {
  const hit = chart?.portAt(x, y)
  canvas.classList.toggle('over-port', !!hit)
  if (!hit) {
    if (!port.classList.contains('pinned') || pinned) hidePort()
    return
  }
  dropHint()
  const [p] = hit.parcels
  const n = hit.parcels.length
  const items = hit.parcels.reduce((a, q) => a + q.items, 0)
  const place = p.town ? `${p.town}${p.country && p.country !== view?.home.country ? `, ${p.country}` : ''}` : `A town not given, ${p.country}`
  const away = p.miles === null ? '' : p.miles < 1 ? ', in town' : `, ${nf.format(Math.round(p.miles))} miles away`
  const shown = hit.parcels.slice(0, 6)
  port.innerHTML = `<p class="port-town"></p><p class="port-sum"></p><ul>${shown.map(() => '<li><span class="d"></span><span class="i"></span></li>').join('')}</ul>${n > 6 ? '<p class="more"></p>' : ''}`
  port.querySelector('.port-town')!.textContent = place
  port.querySelector('.port-sum')!.textContent = `${n} ${n === 1 ? 'parcel' : 'parcels'}, ${items} ${items === 1 ? 'piece' : 'pieces'}${away}`
  port.querySelectorAll('li').forEach((li, i) => {
    li.querySelector('.d')!.textContent = shortDate(shown[i].date)
    li.querySelector('.i')!.textContent = itemsLine(shown[i])
  })
  if (n > 6) port.querySelector('.more')!.textContent = `and ${n - 6} more`
  port.hidden = false
  port.classList.toggle('pinned', pinned)
  // Beside the dot, on whichever side has room, kept inside the chart.
  const w = port.offsetWidth
  const h = port.offsetHeight
  const left = x + 16 + w < canvas.clientWidth - 12 ? x + 16 : Math.max(12, x - 16 - w)
  const top = Math.min(Math.max(12, y - h / 2), canvas.clientHeight - h - 12)
  port.style.left = `${left}px`
  port.style.top = `${top}px`
}

function hidePort() {
  port.hidden = true
  port.classList.remove('pinned')
}

const at = (e: { clientX: number; clientY: number }) => {
  const r = canvas.getBoundingClientRect()
  return [e.clientX - r.left, e.clientY - r.top] as const
}

$('zoom-in').addEventListener('click', () => { hidePort(); chart?.zoomBy(2, undefined, undefined, true); syncZoom() })
zoomOut.addEventListener('click', () => { hidePort(); chart?.zoomBy(0.5, undefined, undefined, true); syncZoom() })
zoomWhole.addEventListener('click', () => { hidePort(); chart?.resetView(); syncZoom() })

// A trackpad pinch arrives as a wheel with the control key held; a plain wheel still scrolls the page.
canvas.addEventListener('wheel', (e) => {
  if (!chart || !e.ctrlKey) return
  e.preventDefault()
  hidePort()
  const [x, y] = at(e)
  chart.zoomBy(Math.exp(-e.deltaY * 0.012), x, y)
  syncZoom()
}, { passive: false })

canvas.addEventListener('dblclick', (e) => {
  if (!chart) return
  hidePort()
  const [x, y] = at(e)
  chart.zoomBy(e.shiftKey ? 0.5 : 2, x, y, true)
  syncZoom()
})

// Pointers: one drags the zoomed chart about, two pinch it; a press that barely moves is a tap on a port.
const pointers = new Map<number, { x: number; y: number }>()
let pressed: { x: number; y: number; moved: boolean } | null = null
let pinchFrom = 0

canvas.addEventListener('pointerdown', (e) => {
  const [x, y] = at(e)
  pointers.set(e.pointerId, { x, y })
  if (pointers.size === 1) pressed = { x, y, moved: false }
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()]
    pinchFrom = Math.hypot(a.x - b.x, a.y - b.y)
    if (pressed) pressed.moved = true
  }
  if ((chart?.zoom ?? 1) > 1 || pointers.size === 2) canvas.setPointerCapture(e.pointerId)
})

canvas.addEventListener('pointermove', (e) => {
  const [x, y] = at(e)
  const was = pointers.get(e.pointerId)
  if (!was) {
    if (e.pointerType === 'mouse' && !port.classList.contains('pinned')) showPort(x, y, false)
    return
  }
  pointers.set(e.pointerId, { x, y })
  if (!chart) return
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()]
    const d = Math.hypot(a.x - b.x, a.y - b.y)
    if (pinchFrom > 0) chart.zoomBy(d / pinchFrom, (a.x + b.x) / 2, (a.y + b.y) / 2)
    pinchFrom = d
    hidePort()
    syncZoom()
    return
  }
  if (pressed && Math.hypot(x - pressed.x, y - pressed.y) > 5) pressed.moved = true
  if (pressed?.moved && chart.zoom > 1) {
    canvas.classList.add('dragging')
    hidePort()
    chart.panBy(x - was.x, y - was.y)
  }
})

const release = (e: PointerEvent) => {
  const [x, y] = at(e)
  pointers.delete(e.pointerId)
  canvas.classList.remove('dragging')
  if (pointers.size < 2) pinchFrom = 0
  if (e.type === 'pointerup' && pressed && !pressed.moved && pointers.size === 0) showPort(x, y, true)
  if (pointers.size === 0) pressed = null
}
canvas.addEventListener('pointerup', release)
canvas.addEventListener('pointercancel', release)
canvas.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'mouse' && !port.classList.contains('pinned')) { hidePort(); canvas.classList.remove('over-port') }
})
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hidePort() })
document.addEventListener('pointerdown', (e) => { if (e.target !== canvas && !port.contains(e.target as Node)) hidePort() })

$('replay').addEventListener('click', () => {
  if ($('asked').hidden === false) showOnChart(null)
  if (reduced) chart?.showFinished()
  else chart?.play()
  hidePort()
  syncZoom()
})

function renderCartouche(v: View) {
  const what = whatLine(v)
  $('what').textContent = what
  $('title').setAttribute('aria-label', `${nf.format(v.stats.miles)} miles ${what}`)
  const shop = $('shop')
  if (!isHome) {
    shop.hidden = !v.shop.name
    if (v.shop.name) {
      shop.innerHTML = v.shop.url
        ? `From <a href="${esc(v.shop.url)}" rel="nofollow ugc noopener">${esc(v.shop.name)}</a>.`
        : `From ${esc(v.shop.name)}.`
    } else shop.hidden = true
    document.title = `Shop Year: ${nf.format(v.stats.miles)} miles from ${v.home.town}`
  }
}

// ---------------------------------------------------------------- notes on this chart

function renderLedger(v: View) {
  const s = v.stats
  const k = kinds(v.lines)
  const metres = poleMetres(v)
  const rows: [string, string][] = []
  // The furthest and the biggest parcel are numbered notes on the chart, so the ledger leaves them out.
  if (k.length) {
    const made = k.map(([name, n]) => `${n} ${n === 1 ? name : plural(name)}`)
    const list = made.length > 1 ? `${made.slice(0, -1).join(', ')} and ${made.at(-1)}` : made[0]
    rows.push(['Most sent', `${list}${metres ? `, ${nf.format(metres)} metres of pole in all` : ''}.`])
  } else rows.push(['Pieces', `${nf.format(s.items)} in ${nf.format(s.parcels)} parcels.`])
  if (s.topTown && s.topTown.parcels > 1)
    rows.push([
      (s.topTown.tied ?? 1) > 1 ? 'Joint most parcels' : 'Most parcels',
      `${townsLevel(s.topTown)}${s.towns ? `, out of ${nf.format(s.towns)} towns in all` : ''}.`,
    ])
  // A busy day or a run of days is worth a line only when it is big enough to say something; a tie is said as one.
  if (s.busiestDay && s.busiestDay.parcels >= 4) {
    const tied = (s.busiestDay.tied ?? 1) > 1
    rows.push([tied ? 'Joint busiest day' : 'Busiest day', `${longDate(s.busiestDay.date)}, ${s.busiestDay.parcels} parcels${tied ? ` (and ${(s.busiestDay.tied ?? 1) - 1} other day${(s.busiestDay.tied ?? 1) > 2 ? 's' : ''} like it)` : ''}.`])
  }
  if (s.longestStreak && s.longestStreak.days >= 5)
    rows.push(['Longest run', `${s.longestStreak.days} days in a row with a parcel out, ${longDate(s.longestStreak.from)} to ${longDate(s.longestStreak.to)}.`])
  rows.push(['Countries', s.countries.map((c) => `${c.country} ${c.parcels}`).join(', ') + '.'])
  $('ledger').innerHTML = rows.map(([dt, dd]) => `<div><dt>${dt}</dt><dd>${esc(dd)}</dd></div>`).join('')

  const letters = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  const sound = $('soundings')
  sound.setAttribute('aria-label', 'Parcels per month: ' + s.byMonth.map((n, i) => `${names[i]} ${n}`).join(', '))
  sound.innerHTML = s.byMonth.map((n, i) => `<span class="month"><i>${n}</i><b>${letters[i]}</b></span>`).join('')

  const missing =
    s.unplaced === 0 ? '' : s.unplaced === 1 ? ' One parcel had no town that could be found, so it is counted but not drawn.' : ` ${s.unplaced} parcels had no town that could be found, so they are counted but not drawn.`
  $('method').textContent = `Each parcel is placed by its town, using open place data, and measured as the crow flies from ${v.home.town}.${missing}`
}

function renderWorkings(v: View, failed = false) {
  const body = $('workings-body')
  if (failed || !v.workings.length) {
    body.innerHTML = `<p class="waiting">The database did not answer just now, so the figures above come from a copy of the same rows. Open this again in a minute to see the queries run.</p>`
    return
  }
  const summary = $('workings').querySelector('summary')
  if (summary) summary.textContent = `How these were worked out: ${v.workings.length} SQL queries on Netlify Database, with the rows they returned`
  const cell = (x: unknown) => (x === null || x === undefined ? '' : typeof x === 'number' ? nf.format(Math.round(x * 10) / 10) : String(x))
  body.innerHTML =
    `<p class="workings-lead">These ${nf.format(v.stats.parcels)} parcels are rows in a Postgres table on Netlify Database. Each figure above is the answer to one of these queries, run against those rows.</p>` +
    v.workings
      .map((w) => {
        const cols = w.rows.length ? Object.keys(w.rows[0]) : []
        const rows = w.rows.slice(0, 8)
        return `<section class="working">
          <h3>${esc(w.label)}</h3>
          <pre><code>${esc(w.sql.trim())}</code></pre>
          ${cols.length ? `<div class="table-wrap"><table><thead><tr>${cols.map((c) => `<th>${esc(c.replace(/_/g, ' '))}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td>${esc(cell(r[c]))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
          ${w.rows.length > rows.length ? `<p class="more">and ${w.rows.length - rows.length} more rows</p>` : ''}
        </section>`
      })
      .join('')
}

// ---------------------------------------------------------------- the story

const dayNo = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000)
const monthName = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })

/**
 * The numbered notes on the chart: the year's moments, worked out from the rows (not written by the model), so each
 * one says something a customer would care about. Furthest, first abroad, biggest parcel, a town that came back;
 * then, if those land on fewer than three towns, the town with most parcels and the last parcel of the year.
 */
function moments(v: View): { town: string; text: string; line: PlacedLine }[] {
  type P = { id: number; date: string; line: PlacedLine; lines: PlacedLine[]; items: number }
  const byId = new Map<number, P>()
  for (const l of v.lines) {
    if (l.lat === null || l.lng === null || !l.town) continue
    const p = byId.get(l.parcel) ?? { id: l.parcel, date: l.date, line: l, lines: [], items: 0 }
    p.lines.push(l)
    p.items += l.quantity
    byId.set(l.parcel, p)
  }
  const ps = [...byId.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
  if (!ps.length) return []
  const key = (l: PlacedLine) => `${l.town.toLowerCase()}|${l.country}`
  const label = (l: PlacedLine) =>
    l.country === v.home.country ? l.town : l.country === 'United States' && l.region ? `${l.town}, ${l.region}` : `${l.town}, ${l.country}`
  const what = (p: P) => itemsLine(p)
  const out: { town: string; text: string; line: PlacedLine }[] = []
  const add = (p: P | undefined, text: string) => {
    if (!p || out.length >= 4 || out.some((n) => key(n.line) === key(p.line))) return
    out.push({ town: label(p.line), text, line: p.line })
  }

  const far = ps.reduce<P | undefined>((a, p) => ((p.line.miles ?? 0) > (a?.line.miles ?? 0) ? p : a), undefined)
  if (far && far.line.miles) add(far, `The furthest, ${nf.format(Math.round(far.line.miles))} miles: ${what(far)}, on ${shortDate(far.date)}.`)
  const abroad = ps.find((p) => p.line.country !== v.home.country)
  if (abroad) add(abroad, `The first parcel abroad: ${what(abroad)}, on ${shortDate(abroad.date)}.`)
  const big = ps.reduce<P | undefined>((a, p) => (p.items > (a?.items ?? 0) ? p : a), undefined)
  if (big && big.items > 1) add(big, `The biggest parcel: ${what(big)}, on ${shortDate(big.date)}.`)

  // The town that came back after the longest wait (two months or more).
  const visits = new Map<string, P[]>()
  for (const p of ps) visits.set(key(p.line), [...(visits.get(key(p.line)) ?? []), p])
  let back: { a: P; b: P; gap: number } | null = null
  for (const vs of visits.values())
    for (let i = 1; i < vs.length; i++) {
      const gap = dayNo(vs[i].date) - dayNo(vs[i - 1].date)
      if (gap >= 60 && (!back || gap > back.gap)) back = { a: vs[i - 1], b: vs[i], gap }
    }
  if (back) add(back.b, `A parcel in ${monthName(back.a.date)}, then the town ordered again in ${monthName(back.b.date)}.`)

  if (out.length < 3) {
    const most = [...visits.values()].sort((a, b) => b.length - a.length)[0]
    if (most && most.length > 1) add(most[0], `More parcels than anywhere else: ${most.length} in the year.`)
    const last = ps.at(-1)!
    add(last, `The last parcel of the year: ${what(last)}, on ${shortDate(last.date)}.`)
  }
  return out
}

function renderStory(v: View, state: 'waiting' | 'writing' | 'failed' | 'ready', message = '') {
  const box = $('story')
  const notes = $<HTMLOListElement>('chart-notes')
  const byline = $('story-byline')
  $('told').setAttribute('aria-busy', String(state === 'waiting' || state === 'writing'))
  // The numbered notes come from the rows, so they show whether or not the story has been written.
  const placed = v.lines ? moments(v) : []
  notes.innerHTML = placed.map((n) => `<li><span class="town">${esc(n.town)}</span> ${esc(n.text)}</li>`).join('')
  notes.hidden = !placed.length
  chart?.setNotes(placed.map((n, i) => ({ lng: n.line.lng!, lat: n.line.lat!, n: i + 1 })))
  if (state !== 'ready' || !v.story) {
    byline.hidden = true
    const text =
      state === 'writing'
        ? 'A language model is reading the item titles and the figures, and writing the year up. This takes a few seconds.'
        : state === 'failed'
          ? message || 'The story could not be written just now. The chart and the figures are all here; try again later for the words.'
          : 'Reading the year back from the database.'
    box.innerHTML = `<p class="waiting">${esc(text)}</p>`
    return
  }
  const st = v.story
  box.innerHTML = `<p class="story-title">${esc(st.title)}</p>` + st.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')
  byline.hidden = false
}

/** Shortens a long listing title at a word break, with an ellipsis. */
const clip = (t: string, n: number) => (t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, '')}\u2026`)

// ---------------------------------------------------------------- the card

let cardUrl = ''
let cardRun = 0
let cardShown = 0
/**
 * The card is drawn when a visitor scrolls near it, or once the year has had time to play, so the drawing never
 * competes with the opening and the card is ready for anyone who jumps straight down the page.
 */
const cardNear = new Promise<void>((resolve) => {
  setTimeout(() => (window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 0)))(() => resolve()), 7000)
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect()
      resolve()
    }
  }, { rootMargin: '900px 0px' })
  io.observe($('card-figure'))
})
async function renderCard(v: View, status = '') {
  // Draws can overlap (the plain card first, then the one with the picture). Each may land, but never over a newer one.
  const run = ++cardRun
  await cardNear
  const figure = $('card-figure')
  const picture = v.card ? await loadImage(v.card) : null
  const canvas = await drawCard({
    home: v.home,
    parcels: groupParcels(v.lines),
    homeWaters: v.slug === ROBERT ? BRITAIN : undefined,
    miles: nf.format(v.stats.miles),
    what: whatLine(v),
    facts: `${v.stats.parcels} parcels to ${v.stats.countries.length} ${v.stats.countries.length === 1 ? 'country' : 'countries'}`,
    shop: v.shop.name,
    site: location.host,
    picture,
  })
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
  if (!blob || run < cardShown) return
  cardShown = run
  if (cardUrl) URL.revokeObjectURL(cardUrl)
  cardUrl = URL.createObjectURL(blob)
  let img = figure.querySelector('img')
  if (!img) {
    img = document.createElement('img')
    img.width = 1080
    img.height = 1350
    figure.append(img)
  }
  img.src = cardUrl
  img.alt = `The card: a chart of ${v.stats.parcels} parcels sent from ${v.home.town}, ${nf.format(v.stats.miles)} miles in all${picture ? ', with a small drawing of the goods' : ''}.`
  figure.setAttribute('aria-busy', 'false')
  const save = $<HTMLAnchorElement>('card-save')
  save.href = cardUrl
  save.download = `${v.slug}-card.png`
  const file = new File([blob], `${v.slug}-card.png`, { type: 'image/png' })
  const share = $('card-share')
  share.hidden = !(navigator.canShare && navigator.canShare({ files: [file] }))
  share.onclick = () => navigator.share({ files: [file], title: 'My year in parcels' }).catch(() => {})
  const drawn = $('drawn')
  if (picture) {
    let pic = drawn.querySelector('img')
    if (!pic) {
      pic = document.createElement('img')
      pic.width = 1024
      pic.height = 1024
      drawn.prepend(pic)
    }
    pic.src = picture.src
    pic.alt = `An engraving-style drawing of ${whatLine(v).replace(/^of /, '').replace(/, posted.*$/, '')} wrapped as parcels on the quay at ${v.home.town}.`
  }
  drawn.hidden = !picture
  const draw = $('card-draw')
  draw.hidden = !!v.card || isHome
  $('card-status').textContent = status
}

$('card-draw').addEventListener('click', async () => {
  if (!view) return
  const btn = $<HTMLButtonElement>('card-draw')
  btn.disabled = true
  $('card-status').textContent = 'Drawing the picture. This takes about ten seconds.'
  try {
    const { url } = await requestPicture(view.slug)
    view.card = url
    await renderCard(view)
  } catch (e) {
    $('card-status').textContent = e instanceof ApiError ? e.message : 'The picture could not be drawn just now.'
  } finally {
    btn.disabled = false
  }
})

// ---------------------------------------------------------------- page start

async function startHome() {
  const data = robertYear as Year
  const v: View = {
    slug: ROBERT,
    shop: { name: 'creationsfromrob', url: 'https://www.etsy.com/uk/shop/creationsfromrob' },
    home: { ...data.home },
    lines: data.parcels,
    stats: localStats(data.parcels),
    workings: [],
    story: null,
    // The maker's picture lives at a fixed address, so the first card can carry it before the database answers.
    card: `/api/years/${ROBERT}/card`,
    fromDatabase: false,
  }
  view = v
  askFromLink()
  startChart(v)
  renderCartouche(v)
  renderLedger(v)
  renderStory(v, 'waiting')
  void renderCard(v)
  // The same rows, read back from the database: the figures, the queries, the story and the drawn picture.
  try {
    const y = await getYear(ROBERT)
    Object.assign(v, { stats: y.stats, workings: y.workings, story: y.story, card: y.card, fromDatabase: true })
    renderLedger(v)
    renderWorkings(v)
    if (v.card) void renderCard(v)
    if (v.story) renderStory(v, 'ready')
    else {
      renderStory(v, 'writing')
      try {
        v.story = (await tellStory(ROBERT)).story
        renderStory(v, 'ready')
      } catch {
        renderStory(v, 'failed', 'The story is still being written. Come back in a minute.')
      }
    }
  } catch {
    renderWorkings(v, true)
    renderStory(v, 'failed')
  }
}

async function startShared(slug: string) {
  $('shop').hidden = true
  $('workshop').hidden = true
  $('home-link').hidden = false
  $('also').innerHTML = `<a href="/">See the year this was built for</a>: a curtain-pole maker in Whitstable.`
  $('told-title').textContent = 'The year, told from the orders'
  $('card-title').textContent = 'A card for your customers'
  $('card-lead').textContent =
    'The chart and every figure on it come from your year. The small picture is drawn by an image model through Netlify AI Gateway, from your item titles.'
  $('what').textContent = 'Fetching this year from the database.'
  $('primary').textContent = 'Try your own orders'
  plotting.textContent = 'The database can take a few seconds to wake.'
  let y: ApiYear
  try {
    y = await getYear(slug)
  } catch (e) {
    $('what').textContent = e instanceof ApiError && e.status === 404 ? 'There is no year at this address.' : 'This year could not be fetched just now.'
    for (const id of ['shop', 'replay', 'ask-jump', 'zoom']) $(id).hidden = true
    plotting.textContent = e instanceof ApiError && e.status !== 404 ? 'Try again in a minute.' : ''
    renderStory({} as View, 'failed', ' ')
    return
  }
  const v = fromApi(y)
  view = v
  askFromLink()
  startChart(v)
  renderCartouche(v)
  renderLedger(v)
  renderWorkings(v)
  const isNew = params.has('new')
  if (isNew) history.replaceState(null, '', location.pathname)
  if (v.story) renderStory(v, 'ready')
  else {
    renderStory(v, 'writing')
    try {
      const { story } = await tellStory(slug)
      v.story = story
      // The story names each item in plain words; the chart's lettering uses them.
      for (const l of v.lines) l.kind = story.names[l.item] ?? l.kind
      renderCartouche(v)
      renderLedger(v)
      renderStory(v, 'ready')
    } catch (e) {
      renderStory(v, 'failed', e instanceof ApiError ? e.message : '')
    }
  }
  if (isNew && !v.card) {
    void renderCard(v)
    $('card-draw').click()
  } else await renderCard(v)
}

// ---------------------------------------------------------------- ask the year

const askForm = $<HTMLFormElement>('ask-form')
const askInput = $<HTMLInputElement>('ask-q')
let askRun = 0

async function ask(question: string) {
  const q = question.trim()
  if (!q || !view?.slug) return
  const run = ++askRun
  const out = $('ask-answer')
  const go = $<HTMLButtonElement>('ask-go')
  go.disabled = true
  out.innerHTML = `<p class="ask-said">${esc(q)}</p><p class="waiting">Reading the question, then asking the database.</p>`
  // The question goes up on the chart at once, so the visitor sees where the answer will land.
  showAsking(q)
  try {
    const r = await askYear(view.slug, q)
    if (run !== askRun) return
    if (!r.answerable || !r.sql) {
      showOnChart({ question: q, answer: r.answer, lit: [] })
      out.innerHTML = `<p class="ask-said">${esc(q)}</p><p class="ask-reply">${esc(r.answer)}</p>`
      return
    }
    const rows = r.rows ?? []
    type Row = (typeof rows)[number]
    const cols: [keyof Row, string][] = [['label', ''], ['parcels', 'parcels'], ['items', 'items'], ['miles', 'miles'], ['first', 'first']]
    // The model's part, with the options it left unused taken out.
    const used = Object.entries(r.spec ?? {}).filter(([k, v]) => v !== null && k !== 'answerable')
    const shape = used.length ? JSON.stringify(Object.fromEntries(used), null, 2) : ''
    const params = (r.params ?? [])
      .map((p, i) => `<code>$${i + 1}</code> = <code>${esc(typeof p === 'string' ? `'${p}'` : String(p))}</code>`)
      .join(', ')
    const table = rows.length
      ? `<div class="table-wrap"><table><thead><tr>${cols.map(([, h]) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows
          .map((row) => `<tr>${cols.map(([k]) => `<td>${esc(typeof row[k] === 'number' ? nf.format(row[k] as number) : String(row[k]))}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`
      : '<p class="more">No rows.</p>'
    out.innerHTML = `<p class="ask-said">${esc(q)}</p>
      <p class="ask-reply">${esc(r.answer)}</p>
      ${r.lit?.length ? '<p class="ask-show"><button class="replay" type="button" id="ask-show">See it on the chart</button></p>' : ''}
      <details class="workings" id="ask-workings">
        <summary>The query that answered it</summary>
        <div class="workings-body">
          ${shape ? `<p class="ask-step">First a language model${r.model ? ` (<code>${esc(r.model)}</code>)` : ''}, through Netlify AI Gateway, read the question and filled in this shape. It chose from fixed options and wrote no SQL and no numbers:</p>
          <pre><code>${esc(shape)}</code></pre>
          <p class="ask-step">Then the page built this query from the shape, and Netlify Database ran it:</p>` : ''}
          <pre><code>${esc(r.sql)}</code></pre>
          <p class="ask-params">${params}. The first value is this year's number, so the query can only read its parcels.</p>
          ${table}
          ${r.remembered ? '<p class="ask-note">This question was asked before, so the database ran its query again without calling the model.</p>' : ''}
        </div>
      </details>`
    const lit = r.lit ?? []
    $<HTMLButtonElement>('ask-show')?.addEventListener('click', () => showOnChart({ question: q, answer: r.answer, lit }, true))
    showOnChart({ question: q, answer: r.answer, lit })
  } catch (e) {
    if (run !== askRun) return
    const why = e instanceof ApiError ? e.message : 'The question could not be asked just now.'
    out.innerHTML = `<p class="ask-said">${esc(q)}</p><p class="ask-reply error">${esc(why)}</p>`
    showOnChart({ question: q, answer: why, lit: [] })
  } finally {
    if (run === askRun) go.disabled = false
  }
}

/** A link can carry a question (?ask=...), so an answer can be shared. */
function askFromLink() {
  const q = askedByLink
  if (!q) return
  askInput.value = q
  void ask(q)
}

/** Bring the chart into view, unless it is most of the way there already. */
function toChart() {
  const r = $('chart').getBoundingClientRect()
  if (r.top < -r.height * 0.25 || r.top > window.innerHeight * 0.25) $('chart').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
}

/** The question on the chart's title box while the database works on it. */
function showAsking(question: string) {
  cartouche.classList.add('answering', 'pending')
  $('asked').hidden = false
  $('asked-q').textContent = `“${question}”`
  $('asked-a').textContent = 'Reading the question, then asking the database.'
  toChart()
}

/** Light the answer's parcels on the chart and put the answer on its cartouche; null shows the whole year again. */
function showOnChart(a: { question: string; answer: string; lit: number[] } | null, scroll = false) {
  cartouche.classList.remove('pending')
  cartouche.classList.toggle('answering', !!a)
  $('asked').hidden = !a
  $('asked-q').textContent = a ? `“${a.question}”` : ''
  $('asked-a').textContent = a?.answer ?? ''
  $('asked-query').hidden = !a?.lit.length
  chart?.setFocus(a?.lit.length ? a.lit : null)
  // The chart may glide to bring a lit parcel out from under the title box; the zoom buttons follow it.
  syncZoom()
  setTimeout(syncZoom, 350)
  if (a && scroll) toChart()
}

$('asked-clear').addEventListener('click', () => showOnChart(null))
$('see-sql').addEventListener('click', () => {
  const d = $<HTMLDetailsElement>('workings')
  d.open = true
})
$('asked-again').addEventListener('click', () => {
  $('ask').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
  askInput.focus({ preventScroll: true })
  askInput.select()
})
$('ask-jump').addEventListener('click', (e) => {
  e.preventDefault()
  $('ask').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
  askInput.focus({ preventScroll: true })
})
$('asked-query').addEventListener('click', () => {
  const w = document.getElementById('ask-workings') as HTMLDetailsElement | null
  if (w) w.open = true
  $('ask-answer').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
})

askForm.addEventListener('submit', (e) => {
  e.preventDefault()
  void ask(askInput.value)
})
for (const b of document.querySelectorAll<HTMLButtonElement>('#ask-try [data-q]')) {
  b.addEventListener('click', () => {
    askInput.value = b.dataset.q ?? ''
    void ask(askInput.value)
  })
}

if (isHome) void startHome()
else void startShared(slugFromPath!)
void showTotals()

/** Every shop on the site added together, in one query across all their rows. */
async function showTotals() {
  try {
    const res = await fetch('/api/totals')
    if (!res.ok) return
    const t = (await res.json()) as { shops: number; parcels: number; miles: number; countries: number; sql: string }
    // One or two shops would read as an empty site, so the line waits for a third.
    if (t.shops < 3) return
    $('totals-line').textContent =
      `Every real shop on the site, added up in one query: ${t.shops === 1 ? 'one shop so far' : `${nf.format(t.shops)} shops`}, ${nf.format(t.parcels)} parcels, ${nf.format(t.miles)} miles, to ${t.countries} countries. Years made from the made-up sample files are left out.`
    $('totals-sql').textContent = t.sql
    $('totals').hidden = false
  } catch {
    // The line is a bonus; without it the page is complete.
  }
}

// ---------------------------------------------------------------- try your own orders

const input = $<HTMLInputElement>('file')
const drop = $('drop')
const result = $('result')
let pending: { lines: OutgoingLine[]; skipped: number } | null = null

input.addEventListener('change', () => input.files?.[0] && readFile(input.files[0]))
drop.addEventListener('dragover', (e) => {
  e.preventDefault()
  drop.classList.add('over')
})
drop.addEventListener('dragleave', () => drop.classList.remove('over'))
drop.addEventListener('drop', (e) => {
  e.preventDefault()
  drop.classList.remove('over')
  const file = e.dataTransfer?.files[0]
  if (file) readFile(file)
})
const SAMPLES = {
  sample: { file: 'made-up-pottery-export.csv', town: 'Hebden Bridge', region: 'West Yorkshire', country: 'United Kingdom', shop: 'Moorside Pottery, a made-up shop' },
  'sample-us': { file: 'made-up-candles-export.csv', town: 'Asheville', region: 'North Carolina', country: 'United States', shop: 'Laurel Hollow Candles, a made-up shop' },
}
for (const [id, { file, ...prefill }] of Object.entries(SAMPLES)) {
  $(id).addEventListener('click', async () => {
    const text = await fetch(`/sample/${file}`).then((r) => r.text())
    readFile(new File([text], file, { type: 'text/csv' }), prefill)
  })
}

async function readFile(file: File, prefill?: { town: string; region: string; country: string; shop: string }) {
  if (file.size > 5_000_000) {
    result.innerHTML = `<p class="error">That file is over 5 MB. Export one year of orders and try again.</p>`
    return
  }
  try {
    const text = await file.text()
    const { parcels: lines, skipped } = parseOrders(text)
    if (!lines.length) {
      const found = (text.split(/\r?\n/)[0] ?? '').split(',').map((c) => c.replace(/"/g, '').trim()).filter(Boolean).slice(0, 14)
      throw new Error(
        `No order lines with a date and a ship-to country were found in that file.${found.length ? ` Its columns are: ${found.join(', ')}.` : ''} It needs a date, a ship-to town and country, an item and a quantity.`,
      )
    }
    if (lines.length > MAX_LINES) throw new Error(`That file has ${nf.format(lines.length)} order lines; the limit is ${nf.format(MAX_LINES)}. Export a single year.`)
    pending = { lines, skipped }
    const parcels = new Set(lines.map((l) => l.parcel)).size
    const countries = new Map<string, number>()
    for (const l of lines) countries.set(l.country, (countries.get(l.country) ?? 0) + 1)
    const mostCountry = [...countries].sort((a, b) => b[1] - a[1])[0][0]
    const head = lines.slice(0, 6)
    result.innerHTML = `
      <p><strong>${nf.format(lines.length)} order lines in ${nf.format(parcels)} parcels.</strong>${skipped ? ` ${skipped} had no date or country and are left out.` : ''} This is what would be sent, and nothing else:</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Town</th><th>County or state</th><th>Country</th><th>Item</th><th>Qty</th></tr></thead>
        <tbody>${head.map((r) => `<tr><td>${r.date}</td><td>${esc(r.town)}</td><td>${esc(r.region)}</td><td>${esc(r.country)}</td><td>${esc(clip(r.item, 48))}</td><td>${r.quantity}</td></tr>`).join('')}</tbody>
      </table></div>
      ${lines.length > head.length ? `<p class="more">and ${nf.format(lines.length - head.length)} more lines like these</p>` : ''}
      <form class="send" id="send" novalidate>
        <fieldset>
          <legend>Where do you post from?</legend>
          <label>Town <input name="town" required autocomplete="address-level2" value="${esc(prefill?.town ?? '')}" /></label>
          <label>County or state <input name="region" autocomplete="address-level1" value="${esc(prefill?.region ?? '')}" /></label>
          <label>Country <input name="country" required autocomplete="country-name" value="${esc(prefill?.country ?? mostCountry)}" /></label>
        </fieldset>
        <label class="wide">Shop name, if you would like it on the card <input name="shop" maxlength="60" value="${esc(prefill?.shop ?? '')}" /></label>
        <div class="actions">
          <button class="action" type="submit">Plot my year</button>
          <span class="send-status" id="send-status" aria-live="polite"></span>
        </div>
      </form>`
    const form = $<HTMLFormElement>('send')
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      void send(form)
    })
    form.querySelector<HTMLInputElement>(prefill ? 'button' : 'input[name="town"]')?.focus()
  } catch (e) {
    pending = null
    result.innerHTML = `<p class="error">${esc(e instanceof Error ? e.message : 'That file could not be read.')} Check it is the orders export, saved as CSV.</p>`
  }
}

async function send(form: HTMLFormElement) {
  if (!pending) return
  const data = new FormData(form)
  const get = (k: string) => String(data.get(k) ?? '').trim()
  const status = $('send-status')
  if (!get('town') || !get('country')) {
    status.textContent = 'Add the town and country you post from, so the miles can be measured.'
    status.className = 'send-status error'
    form.querySelector<HTMLInputElement>(get('town') ? 'input[name="country"]' : 'input[name="town"]')?.focus()
    return
  }
  const button = form.querySelector('button')!
  button.disabled = true
  status.className = 'send-status'
  status.textContent = `Sending ${nf.format(pending.lines.length)} lines. The database matches every town, then works out the miles.`
  try {
    const { url } = await createYear({
      shop: { name: get('shop'), url: '' },
      home: { town: get('town'), region: get('region'), country: get('country') },
      lines: pending.lines,
    })
    location.assign(`${url}?new`)
  } catch (e) {
    status.className = 'send-status error'
    status.textContent = e instanceof ApiError ? e.message : 'That did not go through. Try again in a minute.'
    button.disabled = false
  }
}

// Phones: whenever "Try your own orders" is off the screen (below the first screen, or scrolled past), the bar at
// the foot of the screen offers it, until the upload itself is on screen.
{
  const dock = document.getElementById('dock')
  const cta = document.getElementById('dock-cta')
  const primary = document.getElementById('primary')
  const yours = document.getElementById('your-shop')
  if (dock && cta && primary && yours && 'IntersectionObserver' in window) {
    let above = false
    let atUpload = false
    const sync = () => {
      const on = above && !atUpload
      dock.classList.toggle('offer', on)
      cta.tabIndex = on ? 0 : -1
    }
    // The bar's own height is left out, and the button must show whole, so one half behind the bar counts as off the screen.
    new IntersectionObserver(([e]) => { above = e.intersectionRatio < 0.99; sync() }, { rootMargin: '0px 0px -72px 0px', threshold: [0, 0.5, 0.99, 1] }).observe(primary)
    new IntersectionObserver(([e]) => { atUpload = e.isIntersecting; sync() }).observe(yours)
  }
}
