import { geoArea, geoEquirectangular, geoGraticule10, geoInterpolate, geoMercator, geoPath, type GeoPermissibleObjects, type GeoProjection } from 'd3-geo'
import { feature } from 'topojson-client'
import type { Topology } from 'topojson-specification'
import landTopo from 'world-atlas/land-50m.json'
import type { Parcel } from './lib/stats'

const INK = '#151515'
const SEA = '#f7f8f4'
const SHALLOW = '#bcd8e8'
const SHALLOW_FAR = '#dde9ee'
const LAND = '#e6cf8f'
const MAGENTA = '#c2185b'
const GRID = 'rgba(21, 21, 21, 0.12)'

const land = feature(landTopo as unknown as Topology, (landTopo as unknown as Topology).objects.land) as unknown as GeoJSON.FeatureCollection | GeoJSON.Feature
/** Land without islets: at ocean scale their shallow-water bands read as markers. */
const bigLand: GeoJSON.MultiPolygon = (() => {
  const polys: GeoJSON.Position[][][] = []
  const feats = 'features' in land ? land.features : [land]
  for (const f of feats) {
    const g = f.geometry
    const list = g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : []
    for (const c of list) if (geoArea({ type: 'Polygon', coordinates: c }) > 6e-5) polys.push(c)
  }
  return { type: 'MultiPolygon', coordinates: polys }
})()
/**
 * A land mask for lettering and the rose: the big land masses filled once onto a plain latitude-longitude grid
 * (six cells to a degree), so asking whether a point is dry is one lookup however often the camera moves.
 */
const MASK_PER_DEGREE = 6
let landMask: Uint8Array | null = null
function buildMask() {
  const W = 360 * MASK_PER_DEGREE, H = 180 * MASK_PER_DEGREE
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.fillStyle = '#000'
  c.beginPath()
  geoPath(geoEquirectangular().scale(W / (2 * Math.PI)).translate([W / 2, H / 2]).precision(0), c)(bigLand)
  c.fill()
  const px = c.getImageData(0, 0, W, H).data
  const mask = new Uint8Array(W * H)
  for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3] > 127 ? 1 : 0
  return mask
}
export function isLand(lng: number, lat: number) {
  landMask ??= buildMask()
  lng = ((((lng + 180) % 360) + 360) % 360) - 180
  const x = Math.min(360 * MASK_PER_DEGREE - 1, Math.max(0, Math.floor((lng + 180) * MASK_PER_DEGREE)))
  const y = Math.min(180 * MASK_PER_DEGREE - 1, Math.max(0, Math.floor((90 - lat) * MASK_PER_DEGREE)))
  return landMask[y * 360 * MASK_PER_DEGREE + x] === 1
}

/**
 * Coastlines projected once onto a reference Mercator. A fitted Mercator differs from it only by scale and offset,
 * so each frame redraws these paths through a canvas transform instead of projecting every point again.
 */
const REF_SCALE = 1000
let refPaths: { land: Path2D; bigLand: Path2D } | null = null
function landPaths() {
  if (!refPaths) {
    // Projected straight into the paths: no path text to write out and read back.
    const proj = geoMercator().scale(REF_SCALE).translate([0, 0]).precision(0)
    const landPath = new Path2D()
    const bigPath = new Path2D()
    geoPath(proj, landPath as unknown as CanvasRenderingContext2D)(land as GeoPermissibleObjects)
    geoPath(proj, bigPath as unknown as CanvasRenderingContext2D)(bigLand)
    refPaths = { land: landPath, bigLand: bigPath }
  }
  return refPaths
}
export type Bounds = [[number, number], [number, number]] // [[west, south], [east, north]]
interface Box { x: number; y: number; w: number; h: number }

export interface ChartOptions {
  canvas: HTMLCanvasElement
  home: { lat: number; lng: number; town: string; country: string; region?: string }
  parcels: Parcel[]
  /** The area the home-waters inset shows. Worked out from the parcels when left out. */
  homeWaters?: Bounds
  /** Fixed drawing size, for a chart drawn off screen (the share card). */
  size?: { w: number; h: number }
  /** Seconds the whole year takes to play. */
  duration: number
  onTick: (state: { shown: Parcel[]; current: Parcel | null; date: string; miles: number; done: boolean; intro?: boolean }) => void
  /** Space the cartouche covers, so the camera keeps courses clear of it. */
  safeArea: () => { left: number; bottom: number; width: number; height: number } | null
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const dayOfYear = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`)
  return (d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000
}

export class HarbourChart {
  private ctx: CanvasRenderingContext2D
  private w = 0
  private h = 0
  private dpr = 1
  private start = 0
  private raf = 0
  private camera: Bounds
  private cameraFrom: Bounds
  private cameraTo: Bounds
  private cameraT = 1
  private cameraStart = 0
  private static CAMERA_MS = 1400
  private placed: Parcel[]
  private yearStartDay: number
  private yearEndDay: number
  private flightDays: number
  private ringDays: number

  constructor(private o: ChartOptions) {
    this.ctx = o.canvas.getContext('2d')!
    this.placed = o.parcels.filter((p) => p.lat !== null && p.lng !== null)
    this.yearStartDay = dayOfYear(o.parcels[0]?.date ?? '2026-01-01') - 3
    // A parcel's flight and its landing ring take the same share of real time however long the year runs.
    const span = dayOfYear(o.parcels.at(-1)?.date ?? '2026-12-31') - this.yearStartDay
    const daysPerSecond = span / Math.max(1, o.duration)
    this.flightDays = Math.max(2.2, daysPerSecond * 0.55)
    this.ringDays = Math.max(2, daysPerSecond * 0.6)
    this.yearEndDay = dayOfYear(o.parcels.at(-1)?.date ?? '2026-12-31') + Math.max(4, this.flightDays + this.ringDays)
    this.homeWaters = o.homeWaters ?? this.findHomeWaters()
    this.maxMiles = Math.max(1, ...this.placed.map((p) => p.miles ?? 0))
    this.camera = this.cameraFrom = this.cameraTo = this.fitBounds([])
    if (!o.size) new ResizeObserver(() => this.resize()).observe(o.canvas)
    this.resize()
  }

  /**
   * Longitude counted from the far side of the world from home, so a chart centred on home never splits a course:
   * from North Carolina, Tokyo is 220 degrees west rather than 140 east.
   */
  private wrap(lng: number) {
    const c = this.o.home.lng
    let x = lng
    while (x < c - 180) x += 360
    while (x >= c + 180) x -= 360
    return x
  }

  /** Home waters: the parcels that stayed in the maker's own country, near enough to share an inset. */
  private homeWaters: Bounds
  private findHomeWaters(): Bounds {
    const { lat, lng, country } = this.o.home
    const near = this.placed.filter((p) => p.country === country && Math.abs(p.lat! - lat) < 10 && Math.abs(this.wrap(p.lng!) - lng) < 14)
    let [w, s, e, n] = [lng, lat, lng, lat]
    for (const p of near) {
      w = Math.min(w, this.wrap(p.lng!))
      e = Math.max(e, this.wrap(p.lng!))
      s = Math.min(s, p.lat!)
      n = Math.max(n, p.lat!)
    }
    w -= 0.6; e += 0.6; s -= 0.4; n += 0.4
    // Never tighter than a county or two around home.
    if (e - w < 5) { const c = (w + e) / 2; w = c - 2.5; e = c + 2.5 }
    if (n - s < 3.5) { const c = (s + n) / 2; s = c - 1.75; n = c + 1.75 }
    return [[w, s], [e, n]]
  }
  private inHomeWaters(p: Parcel) {
    const [[w, s], [e, n]] = this.homeWaters
    const x = this.wrap(p.lng!)
    return x > w && x < e && p.lat! > s && p.lat! < n
  }
  /** The inset earns its place only when the main chart is far wider than home waters. */
  private wantsInset(spanLng: number) {
    const homeSpan = this.homeWaters[1][0] - this.homeWaters[0][0]
    return spanLng > Math.max(25, homeSpan * 3) && this.placed.filter((p) => this.inHomeWaters(p)).length >= 3
  }

  /** Bounds covering home waters and every parcel shown so far. */
  private fitBounds(shown: Parcel[]): Bounds {
    let [[w, s], [e, n]] = this.homeWaters
    w -= 0.1; s -= 0.1; e += 0.1; n += 0.1
    for (const p of shown) {
      w = Math.min(w, this.wrap(p.lng!) - 2.5)
      e = Math.max(e, this.wrap(p.lng!) + 2.5)
      s = Math.min(s, p.lat! - 1.5)
      n = Math.max(n, p.lat! + 1.5)
    }
    return [[w, s], [e, n]]
  }

  private projection(bounds: Bounds): GeoProjection {
    this.insetTop = false
    const pad = Math.max(24, Math.min(this.w, this.h) * 0.06)
    const safe = this.o.safeArea()
    // Keep the courses clear of the cartouche when it overlays the chart.
    const overlays = safe && safe.width < this.w * 0.6
    const wide = this.wantsInset(bounds[1][0] - bounds[0][0])
    // On phones the home-waters inset takes the bottom of the chart, so the world sits above it.
    let bottom = overlays ? Math.min(safe.height + pad * 0.5, this.h * 0.42) : this.w < 600 && wide ? this.insetRect().h * 0.55 : 0
    // Long ocean courses arc north of their ends on a Mercator chart: leave headroom for them.
    const headroom = bounds[1][0] - bounds[0][0] > 40 ? this.h * (this.w < 600 ? 0.08 : 0.15) : 0
    const fit = () => geoMercator().rotate([-this.o.home.lng, 0]).fitExtent(
      [[pad, pad + 18 + headroom], [this.w - pad, this.h - pad - bottom]],
      { type: 'MultiPoint', coordinates: [bounds[0], bounds[1], [bounds[0][0], bounds[1][1]], [bounds[1][0], bounds[0][1]]] },
    )
    // A year that spans the globe is fitted by its width. Reserving the cartouche's height as well would shrink it
    // to a strip with empty sides, so start from the full height and lift only while a parcel lands under the
    // cartouche or the inset.
    const world = bounds[1][0] - bounds[0][0] > 200
    if (overlays && world) {
      const full = bottom
      bottom = 0
      const under = (pr: GeoProjection, box: { x: number; y: number; w: number; h: number }) => this.o.parcels.some((p) => {
        if (p.lng === null || p.lat === null || this.inHomeWaters(p)) return false
        const [x, y] = pr([p.lng, p.lat])!
        return x > box.x - 8 && x < box.x + box.w + 8 && y > box.y - 8 && y < box.y + box.h + 8
      })
      if (wide && under(fit(), this.insetRect())) {
        this.insetTop = true
        if (under(fit(), this.insetRect())) this.insetTop = false
      }
      const r = wide ? this.insetRect() : null
      const cartouche = { x: safe.left, y: this.h - safe.height, w: safe.width, h: safe.height }
      const hidden = (pr: GeoProjection) => under(pr, cartouche) || (!!r && under(pr, r))
      // Lifting shrinks the chart; it stops before the world would show twice across the frame. A course that
      // still ends under the cartouche (Australia from the Americas) is brought out when a question lights it.
      const least = this.w / (2 * Math.PI)
      let pr = fit()
      while (hidden(pr) && bottom < full) {
        const was = bottom
        bottom = Math.min(full, bottom + this.h * 0.04)
        const next = fit()
        if (next.scale() < least) {
          bottom = was
          break
        }
        pr = next
      }
      return pr
    }
    let proj = fit()
    // The reserved height is capped so the chart is not squashed; if a parcel still ends under the cartouche (a far
    // course into its corner), lift a little at a time until it shows, up to the cartouche's full height.
    if (overlays) {
      const box = { x: safe.left, y: this.h - safe.height, w: safe.width, h: safe.height }
      const full = safe.height + pad * 0.5
      const hidden = (pr: GeoProjection) => this.o.parcels.some((p) => {
        if (p.lng === null || p.lat === null || (wide && this.inHomeWaters(p))) return false
        const [x, y] = pr([p.lng, p.lat])!
        return x > box.x - 10 && x < box.x + box.w + 10 && y > box.y - 10 && y < box.y + box.h
      })
      // Never so far that the world shows twice across the frame (a tall cartouche on a short screen); a sliver
      // repeated at the edges is better than a course hidden under the cartouche.
      const least = (this.w / (2 * Math.PI)) * 0.85
      while (hidden(proj) && bottom < full) {
        bottom = Math.min(full, bottom + this.h * 0.03)
        const next = fit()
        if (next.scale() < least) break
        proj = next
      }
    }
    // On phones the inset overlays the chart: lift the world until no parcel ends underneath it.
    if (!overlays && this.w < 600 && wide) {
      const r = this.insetRect()
      const under = (pr: GeoProjection) => this.o.parcels.some((p) => {
        if (p.lng === null || p.lat === null) return false
        const [x, y] = pr([p.lng, p.lat])!
        return x > r.x - 8 && x < r.x + r.w + 8 && y > r.y - 8 && y < r.y + r.h + 8
      })
      for (let i = 0; i < 12 && under(proj); i++) {
        bottom += 8
        proj = fit()
      }
    }
    return proj
  }

  private resize() {
    const r = this.o.size ? { width: this.o.size.w, height: this.o.size.h } : this.o.canvas.getBoundingClientRect()
    this.dpr = this.o.size ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    this.w = r.width
    this.h = r.height
    this.o.canvas.width = Math.round(r.width * this.dpr)
    this.o.canvas.height = Math.round(r.height * this.dpr)
    if (!this.raf) this.draw(this.lastProgress)
  }

  private lastProgress = 1
  private ends: [number, number][] = []
  /** Points along every course drawn on the main chart, so the rose can keep off them. */
  private paths: [number, number][] = []
  private collectEnds = true

  /** The opening: the chart sits close on the home town and marks it as the port every parcel leaves from. */
  private static INTRO_MS = 1700
  /** The close: a ripple runs out from home to every place a parcel reached, nearest first. */
  private static FINALE_MS = 1700
  private introT: number | null = null
  private finaleStart = 0
  private maxMiles = 1

  /** A frame of the home county and its coast, centred on home: closer, and the coastline data turns coarse. */
  private homeBounds(): Bounds {
    const { lat, lng } = this.o.home
    return [[lng - 3.2, lat - 1.9], [lng + 3.2, lat + 1.9]]
  }

  play() {
    cancelAnimationFrame(this.raf)
    cancelAnimationFrame(this.viewAnim)
    this.view = { k: 1, ox: 0, oy: 0 }
    const intro = !this.o.size
    this.camera = this.cameraFrom = this.cameraTo = intro ? this.homeBounds() : this.fitBounds([])
    this.cameraT = 1
    this.finaleStart = 0
    this.start = performance.now()
    const introMs = intro ? HarbourChart.INTRO_MS : 0
    const frame = (now: number) => {
      const t = now - this.start
      if (t < introMs) {
        this.introT = t / introMs
        this.draw(0)
        this.introT = null
        this.raf = requestAnimationFrame(frame)
        return
      }
      const p = Math.min(1, (t - introMs) / (this.o.duration * 1000))
      if (p >= 1 && !this.finaleStart) this.finaleStart = now
      this.draw(p)
      const finale = this.finaleStart > 0 && now - this.finaleStart < HarbourChart.FINALE_MS
      this.raf = p < 1 || this.cameraT < 1 || finale ? requestAnimationFrame(frame) : 0
    }
    this.raf = requestAnimationFrame(frame)
  }

  /** The home port during the opening: a mark set down, two rings spreading from it, its name lettered large. */
  private drawHomePort(hx: number, hy: number, k: number) {
    const ctx = this.ctx
    for (const phase of [0.08, 0.38]) {
      const rt = (k - phase) / 0.5
      if (rt <= 0 || rt >= 1) continue
      const e = easeOut(rt)
      ctx.beginPath()
      ctx.arc(hx, hy, 6 + e * (this.w < 600 ? 34 : 52), 0, Math.PI * 2)
      ctx.strokeStyle = MAGENTA
      ctx.globalAlpha = (1 - e) * 0.85
      ctx.lineWidth = 2
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    const drop = easeOut(Math.min(1, k * 4))
    ctx.beginPath()
    ctx.arc(hx, hy, 3.5 + (1 - drop) * 9, 0, Math.PI * 2)
    ctx.fillStyle = INK
    ctx.globalAlpha = drop
    ctx.fill()
    const a = easeOut(Math.min(1, Math.max(0, (k - 0.12) * 3)))
    ctx.globalAlpha = a
    const big = this.w < 600 ? 17 : 22
    ctx.font = `700 ${big}px Spectral, Georgia, serif`
    ctx.letterSpacing = '0.16em'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = SEA
    ctx.lineWidth = 6
    const y = hy - 18 - (1 - a) * 6
    ctx.strokeText(this.o.home.town.toUpperCase(), hx, y)
    ctx.fillStyle = INK
    ctx.fillText(this.o.home.town.toUpperCase(), hx, y)
    ctx.font = `italic 400 ${Math.round(big * 0.68)}px Spectral, Georgia, serif`
    ctx.letterSpacing = '0.04em'
    const sub = 'where every parcel starts'
    ctx.strokeText(sub, hx, hy + 30)
    ctx.fillStyle = '#4f6b7a'
    ctx.fillText(sub, hx, hy + 30)
    ctx.globalAlpha = 1
    ctx.letterSpacing = '0px'
    ctx.textAlign = 'left'
  }

  /** The month the year has reached, lettered large in the chart's top corner while it plays. */
  private month = ''
  private monthAt = 0
  private drawMonth(day: number) {
    const year = Number((this.o.parcels[0]?.date ?? '2026').slice(0, 4))
    const name = new Date(Date.UTC(year, 0, 1) + Math.max(0, day) * 86_400_000).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })
    const now = performance.now()
    if (name !== this.month) {
      this.month = name
      this.monthAt = now
    }
    const a = easeOut(Math.min(1, (now - this.monthAt) / 260))
    const ctx = this.ctx
    const phone = this.w < 600
    const size = phone ? 22 : 38
    ctx.font = `italic 400 ${size}px Spectral, Georgia, serif`
    ctx.letterSpacing = '0.02em'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    const x = phone ? 24 : 44
    const y = (phone ? 46 : 78) + (1 - a) * 8
    ctx.globalAlpha = a
    ctx.lineJoin = 'round'
    ctx.strokeStyle = SEA
    ctx.lineWidth = 7
    ctx.strokeText(name, x, y)
    ctx.fillStyle = INK
    ctx.fillText(name, x, y)
    ctx.font = `italic 400 ${phone ? 11 : 14}px Spectral, Georgia, serif`
    ctx.letterSpacing = '0.12em'
    ctx.globalAlpha = a * 0.8
    ctx.strokeText(String(year), x + 2, y + (phone ? 15 : 22))
    ctx.fillStyle = '#4f6b7a'
    ctx.fillText(String(year), x + 2, y + (phone ? 15 : 22))
    ctx.globalAlpha = 1
    ctx.letterSpacing = '0px'
  }

  /** Numbered notes pinned to towns, shown once the year has played. */
  private notes: { lng: number; lat: number; n: number }[] = []
  setNotes(notes: { lng: number; lat: number; n: number }[]) {
    this.notes = notes
    if (!this.raf) this.draw(this.lastProgress)
  }

  private drawNotes(proj: GeoProjection, only: (p: { lng: number; lat: number }) => boolean) {
    const ctx = this.ctx
    for (const note of this.notes) {
      if (!only(note)) continue
      const [x, y] = proj([note.lng, note.lat])!
      if (x < 0 || y < 0 || x > this.w || y > this.h) continue
      const cx = x + 9, cy = y - 10
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(cx, cy)
      ctx.strokeStyle = INK
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(cx, cy, 8, 0, Math.PI * 2)
      ctx.fillStyle = SEA
      ctx.fill()
      ctx.strokeStyle = INK
      ctx.lineWidth = 1.2
      ctx.stroke()
      ctx.font = '700 10px Spectral, Georgia, serif'
      ctx.fillStyle = INK
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(note.n), cx, cy + 0.5)
      ctx.textAlign = 'left'
    }
  }

  /** Parcels that answer a question: drawn strong and named, the rest faded. Null shows the whole year again. */
  private focus: Set<number> | null = null
  private focusStart = 0
  private static FOCUS_MS = 520
  setFocus(ids: number[] | null) {
    this.focus = ids && ids.length ? new Set(ids) : null
    this.focusStart = performance.now()
    this.showFinished()
    this.frameFocus()
    if (!this.focus || this.o.size || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.focusStart = 0
      this.draw(1)
      return
    }
    const frame = () => {
      this.draw(1)
      this.raf = performance.now() - this.focusStart < HarbourChart.FOCUS_MS ? requestAnimationFrame(frame) : 0
    }
    this.raf = requestAnimationFrame(frame)
  }

  /** Whether the view was moved to show a lit parcel, so showing the whole year again puts it back. */
  private framed = false
  /**
   * When a lit parcel ends under the cartouche or off the frame, glide the chart (a little closer in) so the
   * lit parcels and home sit in the open water beside the cartouche. Otherwise the view is left as it is.
   */
  private frameFocus() {
    if (!this.focus) {
      if (this.framed) this.resetView(!this.o.size)
      this.framed = false
      return
    }
    const safe = this.o.safeArea()
    if (!safe || safe.width >= this.w * 0.6 || this.view.k > 1.001) return
    const proj = this.projection(this.camera)
    const inset = this.wantsInset(this.camera[1][0] - this.camera[0][0])
    const pts = this.placed
      .filter((p) => this.focus!.has(p.id) && !(inset && this.inHomeWaters(p)))
      .map((p) => proj([p.lng!, p.lat!])!)
    if (!pts.length) return
    const box = { x: safe.left, y: this.h - safe.height, w: safe.width, h: safe.height }
    const lost = pts.some(([x, y]) => x < 8 || x > this.w - 8 || y < 8 || y > this.h - 8 ||
      (x > box.x - 10 && x < box.x + box.w + 10 && y > box.y - 10))
    if (!lost) return
    pts.push(proj([this.o.home.lng, this.o.home.lat])!)
    const xs = pts.map((q) => q[0])
    const ys = pts.map((q) => q[1])
    const b = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
    // The open water: right of the cartouche, under the zoom buttons.
    const r = { x0: box.x + box.w + 40, x1: this.w - 40, y0: 110, y1: this.h - 40 }
    const k = Math.max(1.12, Math.min(2.5, Math.min((r.x1 - r.x0) / Math.max(1, b.x1 - b.x0), (r.y1 - r.y0) / Math.max(1, b.y1 - b.y0)) * 0.85))
    if ((b.x1 - b.x0) * k > r.x1 - r.x0 || (b.y1 - b.y0) * k > r.y1 - r.y0) return
    const cx = (r.x0 + r.x1) / 2
    const cy = (r.y0 + r.y1) / 2
    this.framed = true
    this.settle({ k, ox: cx - ((b.x0 + b.x1) / 2) * k, oy: cy - ((b.y0 + b.y1) / 2) * k }, !this.o.size)
  }

  // ---------------------------------------------------------------- the visitor's zoom, pan and pointing

  /** Zoom and pan on top of the camera: a point on the chart goes to k times its place, plus the offset. */
  private view = { k: 1, ox: 0, oy: 0 }
  private viewAnim = 0
  /** Ports of call drawn in the last frame, so a pointer can find the parcels under it. */
  private hits: { x: number; y: number; p: Parcel; inset: boolean }[] = []
  /** Town names lettered in the last frame: pointing at a name opens its port too. */
  private labelHits: { box: Box; x: number; y: number; p: Parcel; inset: boolean }[] = []
  private insetArea: { x: number; y: number; w: number; h: number } | null = null

  get zoom() { return this.view.k }
  get playing() { return this.raf !== 0 && this.lastProgress < 1 }

  private clampView(v: { k: number; ox: number; oy: number }) {
    const k = Math.min(60, Math.max(1, v.k))
    if (k <= 1.001) return { k: 1, ox: 0, oy: 0 }
    // Any place on the whole chart can be brought to the middle of the frame, and no further.
    const { w, h } = this
    return { k, ox: Math.min(w / 2, Math.max(w / 2 - w * k, v.ox)), oy: Math.min(h / 2, Math.max(h / 2 - h * k, v.oy)) }
  }

  private settle(v: { k: number; ox: number; oy: number }, animate: boolean) {
    if (this.playing) this.showFinished()
    cancelAnimationFrame(this.viewAnim)
    const to = this.clampView(v)
    if (!animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.view = to
      this.draw(1)
      return
    }
    const from = { ...this.view }
    const start = performance.now()
    const step = (now: number) => {
      const t = easeOut(Math.min(1, (now - start) / 280))
      this.view = { k: lerp(from.k, to.k, t), ox: lerp(from.ox, to.ox, t), oy: lerp(from.oy, to.oy, t) }
      this.draw(1)
      this.viewAnim = t < 1 ? requestAnimationFrame(step) : 0
    }
    this.viewAnim = requestAnimationFrame(step)
  }

  /** Zoom by a factor about a point on the chart. With none given, the first step in goes towards home. */
  zoomBy(f: number, px?: number, py?: number, animate = false) {
    const { k, ox, oy } = this.view
    let [x, y] = [px ?? this.w / 2, py ?? this.h * 0.38]
    if (px === undefined && k === 1 && f > 1) {
      // Home is brought to the open water above the title box as the chart closes in on it.
      ;[x, y] = this.projection(this.camera)([this.o.home.lng, this.o.home.lat])!
      const k2 = k * f
      this.settle({ k: k2, ox: this.w / 2 - x * k2, oy: this.h * 0.38 - y * k2 }, animate)
      return
    }
    this.settle({ k: k * f, ox: x + (ox - x) * f, oy: y + (oy - y) * f }, animate)
  }

  panBy(dx: number, dy: number) {
    this.settle({ ...this.view, ox: this.view.ox + dx, oy: this.view.oy + dy }, false)
  }

  resetView(animate = true) {
    this.settle({ k: 1, ox: 0, oy: 0 }, animate)
  }

  /** The parcels at a port of call under a point, or null. Within the inset only its own ports count. */
  portAt(x: number, y: number): { x: number; y: number; parcels: Parcel[] } | null {
    if (this.playing) return null
    const a = this.insetArea
    const inInset = !!a && x > a.x && x < a.x + a.w && y > a.y && y < a.y + a.h
    let best: (typeof this.hits)[number] | null = null
    let bestD = this.w < 600 ? 18 : 13
    for (const h of this.hits) {
      if (h.inset !== inInset) continue
      const d = Math.hypot(h.x - x, h.y - y)
      if (d < bestD) { best = h; bestD = d }
    }
    if (!best) {
      const l = this.labelHits.find((h) => h.inset === inInset && x > h.box.x - 4 && x < h.box.x + h.box.w + 4 && y > h.box.y - 4 && y < h.box.y + h.box.h + 4)
      if (l) best = this.hits.find((h) => h.inset === l.inset && h.p.town === l.p.town && h.p.country === l.p.country) ?? null
    }
    if (!best) return null
    const b = best
    const parcels = this.hits
      .filter((h) => h.inset === inInset && h.p.town === b.p.town && h.p.country === b.p.country && Math.hypot(h.x - b.x, h.y - b.y) < 3)
      .map((h) => h.p)
      .sort((p, q) => p.date.localeCompare(q.date))
    return { x: b.x, y: b.y, parcels }
  }

  showFinished() {
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.finaleStart = 0
    this.camera = this.cameraFrom = this.cameraTo = this.fitBounds(this.placed)
    this.cameraT = 1
    this.draw(1)
  }

  private draw(progress: number) {
    this.lastProgress = progress
    const day = lerp(this.yearStartDay, this.yearEndDay, progress)
    const shown = this.o.parcels.filter((p) => dayOfYear(p.date) <= day)
    const shownPlaced = shown.filter((p) => p.lat !== null)
    const current = [...shownPlaced].reverse().find((p) => day - dayOfYear(p.date) < this.flightDays + this.ringDays) ?? null

    // Camera: ease towards a frame that holds everything delivered so far.
    const target = this.fitBounds(shownPlaced)
    if (this.introT === null && target.flat().some((v, i) => v !== this.cameraTo.flat()[i])) {
      this.cameraFrom = this.camera
      this.cameraTo = target
      this.cameraT = 0
      this.cameraStart = performance.now()
    }
    if (this.cameraT < 1) {
      this.cameraT = Math.min(1, (performance.now() - this.cameraStart) / HarbourChart.CAMERA_MS)
      const k = easeOut(this.cameraT)
      this.camera = [
        [lerp(this.cameraFrom[0][0], this.cameraTo[0][0], k), lerp(this.cameraFrom[0][1], this.cameraTo[0][1], k)],
        [lerp(this.cameraFrom[1][0], this.cameraTo[1][0], k), lerp(this.cameraFrom[1][1], this.cameraTo[1][1], k)],
      ]
    }

    const proj = this.projection(this.camera)
    // The visitor's own zoom and pan sit on top of the camera: a Mercator chart scaled about a point is still one.
    const { k: vk, ox, oy } = this.view
    if (vk !== 1 || ox || oy) {
      const [tx, ty] = proj.translate()
      proj.scale(proj.scale() * vk).translate([tx * vk + ox, ty * vk + oy])
    }
    const zoomedIn = vk > 1.3
    const { ctx, dpr } = this
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const zoom = proj.scale() / 1000

    const finished = progress >= 1
    const home = [this.o.home.lng, this.o.home.lat] as [number, number]
    const [hx, hy] = proj(home)!
    const spanLng = (this.camera[1][0] - this.camera[0][0]) / vk
    this.hits = []
    this.labelHits = []

    this.drawBase(proj, zoom > 3)
    const miles = this.drawCourses(proj, shownPlaced, day, current, finished)
    const phone = this.w < 600
    const inset = !zoomedIn && this.wantsInset(spanLng * vk) ? this.insetRect() : null
    this.insetArea = inset
    const safe = this.o.safeArea()
    const insetBox: Box[] = inset ? [{ x: inset.x - 6, y: inset.y - 6, w: inset.w + 12, h: inset.h + 12 }] : []
    // Places already lettered: the rose keeps clear of them.
    const taken: Box[] = [this.labelBox(this.o.home.town.toUpperCase(), hx, hy + 13, '700 12px Spectral, Georgia, serif')]
    if (spanLng > 40 && !zoomedIn) {
      // On a phone the basin is narrow, so the name breaks over lines as charts letter it.
      const forms = phone ? [['NORTH ATLANTIC OCEAN', 11], ['NORTH ATLANTIC\nOCEAN', 10], ['NORTH\nATLANTIC\nOCEAN', 10]] as const : [['NORTH ATLANTIC OCEAN', 15]] as const
      const spots: [number, number][] = phone ? [[-38, 28], [-42, 32], [-35, 34], [-45, 26], [-32, 30], [-40, 38], [-55, 30], [-58, 27], [-52, 33], [-60, 31]] : [[-36, 34], [-38, 24], [-42, 30], [-45, 36], [-30, 40]]
      named: for (const [text, size] of forms) {
        for (const at of spots) {
          const box = this.waterName(proj, at, text, size, [...taken, ...insetBox])
          if (box) { taken.push(box); break named }
        }
      }
    }
    else {
      this.waterName(proj, [-2.2, 50.05], 'The Channel', 13)
      this.waterName(proj, [3.2, 55.4], 'North Sea', 13)
    }

    // A compass rose in open water, clear of home, the cartouche and the inset, as on a real chart.
    // A smaller rose is tried before giving up, so a narrow chart still carries one.
    const full = phone ? 20 : Math.max(22, Math.min(52, this.w * 0.032))
    const spots: [number, number][] = [[-40, 47], [-46, 33], [-30, 55], [-12.5, 48.5], [-35, 42], [-48, 40], [-28, 47], [-52, 30], [-25, 12], [-22, -2], [-105, 8], [-110, 12], [-100, 4], [-30, 60], [-35, 60], [-25, 60]]
    rose: for (const r of zoomedIn ? [] : [full, full * 0.85, Math.min(full, 14)]) {
      for (const spot of spots) {
        const [rx, ry] = proj(spot)!
        const ok =
          rx > r + 30 && rx < this.w - r - 30 && ry > r + 40 && ry < this.h - r - 30 &&
          Math.hypot(rx - hx, ry - hy) > r + (phone ? 40 : 120) &&
          (!inset || rx + r < inset.x - 12 || ry + r < inset.y - 12 || rx - r > inset.x + inset.w + 12) &&
          (!safe || safe.width > this.w * 0.6 || rx - r > safe.left + safe.width + 16 || ry + r < this.h - safe.height - 40) &&
          taken.every((b) => rx + r + 8 < b.x || rx - r - 8 > b.x + b.w || ry + r + 8 < b.y || ry - r - 8 > b.y + b.h) &&
          this.ends.every(([ex, ey]) => Math.hypot(ex - rx, ey - ry) > r + 10) &&
          this.paths.every(([px, py]) => Math.hypot(px - rx, py - ry) > r + 4) &&
          Array.from({ length: 9 }, (_, i) => i === 8 ? [rx, ry] : [rx + r * Math.cos(i * Math.PI / 4), ry + r * Math.sin(i * Math.PI / 4)])
            .every(([x, y]) => !this.onLand(proj, x, y))
        if (ok) {
          this.compassRose(rx, ry, r)
          break rose
        }
      }
    }

    if (this.introT !== null) {
      this.drawHomePort(hx, hy, this.introT)
      this.neatline(proj)
      this.o.onTick({ shown: [], current: null, date: '', miles: 0, done: false, intro: true })
      return
    }
    ctx.beginPath()
    ctx.arc(hx, hy, 3.5, 0, Math.PI * 2)
    ctx.fillStyle = INK
    ctx.fill()
    this.label(this.o.home.town.toUpperCase(), hx, hy + 13, 'auto', '700 12px Spectral, Georgia, serif')
    if (!finished && !this.o.size) this.drawMonth(day)
    if (current && !finished && day - dayOfYear(current.date) > this.flightDays) this.placeName(proj, current)
    if (finished && this.focus) this.nameFocus(proj, (p) => !inset || !this.inHomeWaters(p))
    else if (finished) {
      // Zoomed in, every port of call in view is named, as many as fit without touching.
      if (zoomedIn) this.nameTowns(proj, () => true, 60)
      this.drawNotes(proj, (p) => !inset || !this.inHomeWaters(p as Parcel))
    }
    if (inset) {
      this.collectEnds = false
      this.drawInset(inset, shownPlaced, day, current, finished)
      this.collectEnds = true
    }
    this.neatline(proj)
    this.o.onTick({ shown, current, date: shown.at(-1)?.date ?? '', miles, done: progress >= 1 && this.cameraT >= 1 })
  }

  /**
   * The sea, grid and coast for one camera. While the camera holds still the same picture is reused frame after
   * frame from an off-screen copy, so only the courses are drawn anew.
   */
  private baseCache: Record<string, { key: string; canvas: HTMLCanvasElement }> = {}
  private drawBase(proj: GeoProjection, fineGrid: boolean, slot: 'main' | 'inset' = 'main') {
    const [tx, ty] = proj.translate()
    const moving = slot === 'main' && this.cameraT < 1
    if (this.o.size || moving) {
      this.paintBase(this.ctx, proj, fineGrid)
      return
    }
    const key = `${proj.scale()}|${tx}|${ty}|${this.w}|${this.h}|${this.dpr}|${fineGrid}`
    let cached = this.baseCache[slot]
    if (!cached || cached.key !== key) {
      const canvas = cached?.canvas ?? document.createElement('canvas')
      canvas.width = this.o.canvas.width
      canvas.height = this.o.canvas.height
      const c = canvas.getContext('2d')!
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
      this.paintBase(c, proj, fineGrid)
      cached = this.baseCache[slot] = { key, canvas }
    }
    const ctx = this.ctx
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(cached.canvas, 0, 0)
    ctx.restore()
  }

  private paintBase(ctx: CanvasRenderingContext2D, proj: GeoProjection, fineGrid: boolean) {
    ctx.fillStyle = SEA
    ctx.fillRect(0, 0, this.w, this.h)
    ctx.beginPath()
    geoPath(proj, ctx)(fineGrid ? geoGraticule10Fine() : geoGraticule10())
    ctx.strokeStyle = GRID
    ctx.lineWidth = 0.6
    ctx.stroke()
    // The shallow-water band narrows as the chart zooms out, and skips islets at ocean scale.
    const k = Math.max(0.3, Math.min(1, proj.scale() / 1800))
    const paths = landPaths()
    const zoom = proj.scale() / REF_SCALE
    const [tx, ty] = proj.translate()
    // A chart centred on home is the reference turned about the pole: in Mercator, a shift sideways. Where the
    // chart runs past the edge of the world, the land is drawn again a world's width along.
    const world = proj.scale() * 2 * Math.PI
    const centre = tx + (proj.rotate()[0] * Math.PI / 180) * proj.scale()
    const copies = [-1, 0, 1].filter((c) => centre + c * world - world / 2 < this.w && centre + c * world + world / 2 > 0)
    const band = k < 0.6 ? paths.bigLand : paths.land
    for (const pass of ['far', 'near', 'land'] as const) {
      for (const c of copies) {
        ctx.save()
        ctx.transform(zoom, 0, 0, zoom, centre + c * world, ty)
        ctx.lineJoin = 'round'
        if (pass === 'far') {
          ctx.strokeStyle = SHALLOW_FAR
          ctx.lineWidth = (22 * k) / zoom
          ctx.stroke(band)
        } else if (pass === 'near') {
          ctx.strokeStyle = SHALLOW
          ctx.lineWidth = (10 * k) / zoom
          ctx.stroke(band)
        } else {
          ctx.fillStyle = LAND
          ctx.fill(paths.land)
          ctx.strokeStyle = INK
          ctx.lineWidth = 0.7 / zoom
          ctx.stroke(paths.land)
        }
        ctx.restore()
      }
    }
  }

  /** Courses: quiet while the year plays, the live one at full weight; all committed once the year is done. */
  private drawCourses(proj: GeoProjection, list: Parcel[], day: number, current: Parcel | null, finished: boolean) {
    const ctx = this.ctx
    const home = [this.o.home.lng, this.o.home.lat] as [number, number]
    let miles = 0
    if (this.collectEnds) { this.ends = []; this.paths = [] }
    const focus = finished ? this.focus : null
    // Faded courses first, so the answer's courses lie on top of them.
    const ordered = focus ? [...list.filter((p) => !focus.has(p.id)), ...list.filter((p) => focus.has(p.id))] : list
    // An answer fades in: the other courses sink back over a moment rather than vanishing at once.
    const f = focus ? easeOut(Math.min(1, (performance.now() - this.focusStart) / HarbourChart.FOCUS_MS)) : 0
    for (const p of ordered) {
      const lit = focus ? focus.has(p.id) : true
      const age = day - dayOfYear(p.date)
      const drawT = Math.min(1, age / this.flightDays)
      miles += (p.miles ?? 0) * easeOut(drawT)
      const pts = this.course(proj, home, [p.lng!, p.lat!], easeOut(drawT))
      if (this.collectEnds) this.paths.push(...pts)
      ctx.beginPath()
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      const live = !finished && p === current
      ctx.strokeStyle = MAGENTA
      ctx.globalAlpha = !lit ? lerp(1, 0.16, f) : live || finished ? 1 : 0.55
      ctx.lineWidth = focus ? (lit ? lerp(1.6, 2.6, f) : lerp(1.6, 1, f)) : live ? 2.4 : finished ? 1.6 : 1.1
      ctx.stroke()
      const [x, y] = pts.at(-1)!
      if (drawT < 1) {
        // The parcel itself, at the head of its course.
        ctx.beginPath()
        ctx.arc(x, y, 3.2, 0, Math.PI * 2)
        ctx.fillStyle = MAGENTA
        ctx.fill()
      } else {
        if (this.collectEnds) this.ends.push([x, y])
        if (finished) this.hits.push({ x, y, p, inset: !this.collectEnds })
        // Landing: a ring spreads from the port of call and fades, as a sounding on still water.
        // At the close every port of call rings once more, the ripple running outward from home.
        const ringT = finished
          ? this.finaleStart
            ? (performance.now() - this.finaleStart - Math.sqrt((p.miles ?? 0) / this.maxMiles) * 900) / 700
            : 1
          : (age - this.flightDays) / this.ringDays
        if (ringT > 0 && ringT < 1) {
          const k = easeOut(ringT)
          ctx.beginPath()
          ctx.arc(x, y, 4 + k * 16, 0, Math.PI * 2)
          ctx.strokeStyle = MAGENTA
          ctx.globalAlpha = (1 - k) * 0.9
          ctx.lineWidth = 1.6
          ctx.stroke()
          ctx.globalAlpha = !lit ? lerp(1, 0.16, f) : live || finished ? 1 : 0.55
        }
        const big = focus && lit ? lerp(3, 4.5, f) : live ? 4.5 : finished ? 3 : 2.6
        ctx.beginPath()
        ctx.arc(x, y, big, 0, Math.PI * 2)
        ctx.fillStyle = SEA
        ctx.fill()
        ctx.strokeStyle = MAGENTA
        ctx.lineWidth = focus && lit ? 2 : live ? 1.8 : finished ? 1.4 : 1.1
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }
    return miles
  }

  private insetTop = false
  private insetRect() {
    const phone = this.w < 600
    const w = phone ? Math.round(this.w * 0.36) : Math.round(Math.min(300, Math.max(220, this.w * 0.2)))
    const h = Math.round(w * (phone ? 1.12 : 1.22))
    const edge = phone ? 26 : 34
    // On the live page the host's own badge sits fixed in the bottom-right corner; keep the inset clear of it.
    const bottom = phone || this.o.size ? edge : 76
    // On a world-wide chart a far parcel can sit in the bottom-right corner; the inset then moves to the top right.
    // At the top it sits below the zoom buttons (top 2.6rem, 2.4rem high; 1.9rem and 2.2rem on phones).
    if (this.insetTop) return { x: this.w - edge - w, y: phone ? 78 : 98, w, h }
    return { x: this.w - edge - w, y: this.h - bottom - h, w, h }
  }

  /** Inset plan of home waters, so the British parcels read one by one. */
  private drawInset(r: { x: number; y: number; w: number; h: number }, list: Parcel[], day: number, current: Parcel | null, finished: boolean) {
    const uk = list.filter((p) => this.inHomeWaters(p))
    if (!uk.length) return
    const ctx = this.ctx
    const titleH = 26
    const proj = geoMercator().fitExtent(
      [[r.x + 14, r.y + titleH + 6], [r.x + r.w - 14, r.y + r.h - 12]],
      { type: 'MultiPoint', coordinates: [this.homeWaters[0], this.homeWaters[1]] },
    )
    ctx.save()
    // Double rule, as the main cartouche.
    ctx.fillStyle = SEA
    ctx.fillRect(r.x - 5, r.y - 5, r.w + 10, r.h + 10)
    ctx.strokeStyle = INK
    ctx.lineWidth = 1
    ctx.strokeRect(r.x - 5, r.y - 5, r.w + 10, r.h + 10)
    ctx.beginPath()
    ctx.rect(r.x, r.y, r.w, r.h)
    ctx.clip()
    this.drawBase(proj, true, 'inset')
    this.drawCourses(proj, uk, day, current, finished)
    const [hx, hy] = proj([this.o.home.lng, this.o.home.lat])!
    ctx.beginPath()
    ctx.arc(hx, hy, 3.5, 0, Math.PI * 2)
    ctx.fillStyle = INK
    ctx.fill()
    this.waterName(proj, [-2.6, 50.1], 'The Channel', 11)
    // Names lettered in the inset stay inside it, so none is cut off at its edge.
    this.labelArea = { x: r.x + 4, y: r.y + titleH + 2, w: r.w - 8, h: r.h - titleH - 6 }
    if (finished && this.focus) this.nameFocus(proj, (p) => this.inHomeWaters(p))
    else if (finished) this.drawNotes(proj, (p) => this.inHomeWaters(p as Parcel))
    this.labelArea = null
    ctx.fillStyle = SEA
    ctx.fillRect(r.x, r.y, r.w, titleH)
    ctx.restore()
    ctx.strokeStyle = INK
    ctx.lineWidth = 2
    ctx.strokeRect(r.x, r.y, r.w, r.h)
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(r.x, r.y + titleH)
    ctx.lineTo(r.x + r.w, r.y + titleH)
    ctx.stroke()
    const label = `Home waters, ${uk.length} parcels`
    let size = 13
    do ctx.font = `italic 600 ${size--}px Spectral, Georgia, serif`
    while (ctx.measureText(label).width > r.w - 10 && size > 8)
    ctx.fillStyle = INK
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillText(label, r.x + r.w / 2, r.y + titleH / 2 + 1)
    ctx.textAlign = 'left'
  }

  /** Sea names in spaced italic, as charts letter water. */
  private waterName(proj: GeoProjection, at: [number, number], text: string, size: number, avoid: Box[] = []): Box | null {
    const [x, y] = proj(at)!
    if (x < 60 || x > this.w - 60 || y < 50 || y > this.h - 40) return null
    const ctx = this.ctx
    ctx.font = `italic 400 ${size}px Spectral, Georgia, serif`
    const lines = text.split('\n')
    // Stacked names close their tracking a little, as a narrow basin is lettered by hand.
    ctx.letterSpacing = text !== text.toUpperCase() ? '0.08em' : lines.length > 1 ? '0.22em' : '0.32em'
    const lead = size * 1.45
    const half = Math.max(...lines.map((l) => ctx.measureText(l).width)) / 2
    const top = y - ((lines.length - 1) * lead) / 2
    const box = { x: x - half, y: top - size * 0.7, w: half * 2, h: (lines.length - 1) * lead + size * 1.4 }
    const dry = lines.some((l, i) => {
      const lh = ctx.measureText(l).width / 2
      const ly = top + i * lead
      return Array.from({ length: 11 }, (_, k) => x - lh + (k / 10) * lh * 2)
        .some((px) => [ly - size * 0.6, ly, ly + size * 0.6].some((py) => this.onLand(proj, px, py)))
    })
    const blocked = avoid.some((b) => !(box.x + box.w < b.x || box.x > b.x + b.w || box.y + box.h < b.y || box.y > b.y + b.h))
    if (x - half < 34 || x + half > this.w - 34 || box.y < 40 || box.y + box.h > this.h - 30 || dry || blocked) {
      ctx.letterSpacing = '0px'
      return null
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#4f6b7a'
    lines.forEach((l, i) => ctx.fillText(l, x, top + i * lead))
    ctx.letterSpacing = '0px'
    ctx.textAlign = 'left'
    return box
  }

  /** True when a canvas point falls on land (islets ignored). */
  private onLand(proj: GeoProjection, x: number, y: number) {
    const p = proj.invert?.([x, y])
    return !!p && isLand(p[0], p[1])
  }

  /** The box label() will letter, so other marks can keep clear of it. */
  /** Where names may be lettered just now: the inset while it is drawn, else the whole chart. */
  private labelArea: Box | null = null
  private get labelRight() { return this.labelArea ? this.labelArea.x + this.labelArea.w : this.w - 28 }

  private labelBox(text: string, x: number, y: number, font: string): Box {
    const ctx = this.ctx
    ctx.font = font
    ctx.letterSpacing = '0.12em'
    const w = ctx.measureText(text).width
    ctx.letterSpacing = '0px'
    const right = x + 12 + w < this.labelRight
    return { x: right ? x + 9 : x - 9 - w, y: y - 9, w, h: 16 }
  }

  /** A great-circle course, bowed slightly so short coastal runs still read as lines laid on a chart. */
  /** Great-circle points for each course, worked out once: a frame only projects them. */
  private courseCache = new Map<string, { interp: (t: number) => [number, number]; samples: [number, number][]; polar: boolean }>()
  private course(proj: GeoProjection, from: [number, number], to: [number, number], t: number) {
    const steps = 32
    const key = `${from}|${to}`
    let c = this.courseCache.get(key)
    if (!c) {
      const interp = geoInterpolate(from, to)
      // A course to the far side of the world can run over the pole, off any Mercator chart: lay it as a bowed line instead.
      const polar = [0.2, 0.35, 0.5, 0.65, 0.8].some((f) => Math.abs(interp(f)[1]) > 72)
      c = { interp, polar, samples: Array.from({ length: steps + 1 }, (_, i) => interp(i / steps)) }
      this.courseCache.set(key, c)
    }
    const pts: [number, number][] = []
    const [x0, y0] = proj(from)!
    const [x1, y1] = proj(to)!
    const len = Math.hypot(x1 - x0, y1 - y0)
    const bow = len * 0.12 * Math.max(0, 1 - len / 500)
    for (let i = 0; i <= Math.ceil(steps * t); i++) {
      const s = Math.min(t, i / steps)
      if (c.polar) {
        pts.push([lerp(x0, x1, s), lerp(y0, y1, s) - Math.sin(Math.PI * s) * len * 0.12])
        continue
      }
      const [x, y] = proj(s === i / steps ? c.samples[i] : c.interp(s))!
      pts.push([x, y - Math.sin(Math.PI * s) * bow])
    }
    return pts
  }

  /** Letter the towns that answer a question, a few at most so the chart stays a chart. */
  private nameFocus(proj: GeoProjection, only: (p: Parcel) => boolean) {
    this.nameTowns(proj, (p) => !!this.focus?.has(p.id) && only(p), 6)
  }

  private nameTowns(proj: GeoProjection, only: (p: Parcel) => boolean, max: number) {
    const font = '600 12px Spectral, Georgia, serif'
    const [hx, hy] = proj([this.o.home.lng, this.o.home.lat])!
    // Home is lettered already; a town whose name would sit on another name is left to its dot.
    const taken: Box[] = [this.labelBox(this.o.home.town.toUpperCase(), hx, hy + 13, '700 12px Spectral, Georgia, serif')]
    const seen = new Set<string>()
    for (const p of this.placed) {
      if (!only(p) || seen.has(p.town) || !p.town) continue
      seen.add(p.town)
      const [x, y] = proj([p.lng!, p.lat!])!
      if (x < 20 || y < 30 || x > this.w - 20 || y > this.h - 20) continue
      const safe = this.o.safeArea()
      if (safe && x > safe.left - 8 && x < safe.left + safe.width + 120 && y > this.h - safe.height - 8) continue
      const box = this.labelBox(p.town.toUpperCase(), x, y, font)
      if (box.x < 16) continue
      const a = this.labelArea
      if (a && (box.x < a.x || box.x + box.w > a.x + a.w || box.y < a.y || box.y + box.h > a.y + a.h)) continue
      const pad = 3
      if (taken.some((b) => box.x < b.x + b.w + pad && box.x + box.w + pad > b.x && box.y < b.y + b.h + pad && box.y + box.h + pad > b.y)) continue
      taken.push(box)
      this.placeName(proj, p)
      this.labelHits.push({ box, x, y, p, inset: !this.collectEnds })
      if (taken.length > max) break
    }
  }

  private placeName(proj: GeoProjection, p: Parcel) {
    const [x, y] = proj([p.lng!, p.lat!])!
    this.label(p.town.toUpperCase(), x, y, 'auto', '600 12px Spectral, Georgia, serif')
  }

  private label(text: string, x: number, y: number, side: 'left' | 'auto', font: string) {
    const ctx = this.ctx
    ctx.font = font
    ctx.letterSpacing = '0.12em'
    const w = ctx.measureText(text).width
    const right = side === 'left' || x + 12 + w < this.labelRight
    const tx = right ? x + 9 : x - 9
    ctx.textBaseline = 'middle'
    ctx.textAlign = right ? 'left' : 'right'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = SEA
    ctx.lineWidth = 4
    ctx.strokeText(text, tx, y - 1)
    ctx.fillStyle = INK
    ctx.fillText(text, tx, y - 1)
    ctx.letterSpacing = '0px'
    ctx.textAlign = 'left'
  }

  private compassRose(x: number, y: number, r: number) {
    const ctx = this.ctx
    ctx.save()
    ctx.translate(x, y)
    ctx.strokeStyle = MAGENTA
    ctx.fillStyle = MAGENTA
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 0.6
    ctx.beginPath()
    ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2)
    ctx.stroke()
    for (let deg = 0; deg < 360; deg += 10) {
      const a = (deg * Math.PI) / 180
      const inner = deg % 90 === 0 ? r * 0.72 : deg % 30 === 0 ? r * 0.78 : r * 0.82
      ctx.beginPath()
      ctx.moveTo(Math.sin(a) * inner, -Math.cos(a) * inner)
      ctx.lineTo(Math.sin(a) * r, -Math.cos(a) * r)
      ctx.stroke()
    }
    // Four-point star; north point solid, the others in outline.
    for (let q = 0; q < 4; q++) {
      ctx.rotate(q ? Math.PI / 2 : 0)
      ctx.beginPath()
      ctx.moveTo(0, -r * 0.7)
      ctx.lineTo(r * 0.09, 0)
      ctx.lineTo(-r * 0.09, 0)
      ctx.closePath()
      q === 0 ? ctx.fill() : ctx.stroke()
    }
    ctx.restore()
  }

  /** The chart's border: alternating black and white bars between degree ticks, lettered in degrees. */
  private neatline(proj: GeoProjection) {
    const ctx = this.ctx
    const band = 9
    const inset = 10
    const [[x0, y0], [x1, y1]] = [[inset, inset], [this.w - inset, this.h - inset]]
    ctx.fillStyle = SEA
    ctx.fillRect(0, 0, this.w, inset)
    ctx.fillRect(0, this.h - inset, this.w, inset)
    ctx.fillRect(0, 0, inset, this.h)
    ctx.fillRect(this.w - inset, 0, inset, this.h)

    // Mercator longitude is linear in x; work it out directly so a chart wider than the world does not wrap.
    const perPx = 180 / (Math.PI * proj.scale())
    const tx = proj.translate()[0]
    const lng0 = -proj.rotate()[0]
    const lngAt = (x: number) => (x - tx) * perPx + lng0
    const xAt = (lng: number) => tx + (lng - lng0) / perPx
    const latAt = (y: number) => Math.max(-80, Math.min(80, proj.invert!([this.w / 2, y])![1]))
    const spanLng = lngAt(x1) - lngAt(x0)
    const step = [0.5, 1, 2, 5, 10, 20].find((s) => spanLng / s <= 14) ?? 30

    ctx.strokeStyle = INK
    ctx.lineWidth = 1
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0)
    ctx.strokeRect(x0 + band, y0 + band, x1 - x0 - band * 2, y1 - y0 - band * 2)

    ctx.fillStyle = INK
    // Longitude bars along top and bottom.
    const firstLng = Math.ceil(lngAt(x0) / step) * step
    let k = Math.round(firstLng / step)
    let prevX = x0
    for (let lng = firstLng; lng <= lngAt(x1) + step; lng += step, k++) {
      const x = Math.min(x1, xAt(lng))
      if (k % 2 === 0) {
        ctx.fillRect(prevX, y0, x - prevX, band)
        ctx.fillRect(prevX, y1 - band, x - prevX, band)
      }
      prevX = x
    }
    // Latitude bars along left and right.
    const firstLat = Math.ceil(latAt(y1) / step) * step
    k = Math.round(firstLat / step)
    let prevY = y1
    for (let lat = firstLat; lat <= latAt(y0) + step; lat += step, k++) {
      const y = Math.max(y0, proj([lngAt(this.w / 2), lat])![1])
      if (k % 2 === 0) {
        ctx.fillRect(x0, y, band, prevY - y)
        ctx.fillRect(x1 - band, y, band, prevY - y)
      }
      prevY = y
    }
    // Degree lettering on the top edge, inside the frame.
    ctx.font = 'italic 400 11px Spectral, Georgia, serif'
    ctx.textBaseline = 'top'
    ctx.textAlign = 'center'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = SEA
    ctx.lineWidth = 3.5
    const letter = (t: string, x: number, y: number) => {
      ctx.strokeText(t, x, y)
      ctx.fillText(t, x, y)
    }
    for (let lng = firstLng; lng <= lngAt(x1); lng += step) {
      const x = xAt(lng)
      if (x < x0 + 40 || x > x1 - 40) continue
      // On a phone every other degree is lettered, and none under the zoom buttons and their hint.
      if (this.w < 600 && (Math.round(lng / step) % 2 !== 0 || x > this.w - 260)) continue
      const l = ((((lng + 180) % 360) + 360) % 360) - 180
      letter(`${Math.abs(l)}°${l < 0 && l > -180 ? 'W' : l > 0 && l < 180 ? 'E' : ''}`, x, y0 + band + 4)
    }
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const safe = this.o.safeArea()
    const cartoucheTop = safe && safe.width < this.w * 0.6 ? this.h - safe.height - 70 : Infinity
    for (let lat = firstLat; lat <= latAt(y0); lat += step) {
      const y = proj([lngAt(this.w / 2), lat])![1]
      if (y < y0 + 40 || y > y1 - 40 || y > cartoucheTop) continue
      if (this.ends.some(([ex, ey]) => ex < x0 + band + 60 && Math.abs(ey - y) < 14)) continue
      letter(`${Math.abs(lat)}°${lat < 0 ? 'S' : lat > 0 ? 'N' : ''}`, x0 + band + 4, y)
    }
  }
}

let fine: ReturnType<typeof geoGraticule10> | null = null
function geoGraticule10Fine() {
  // A one-degree grid once the chart is zoomed in close.
  if (!fine) {
    const lines: [number, number][][] = []
    for (let lng = -180; lng <= 180; lng += 1) lines.push([[lng, -80], [lng, 0], [lng, 80]])
    for (let lat = -80; lat <= 80; lat += 1) lines.push(Array.from({ length: 37 }, (_, i) => [-180 + i * 10, lat] as [number, number]))
    fine = { type: 'MultiLineString', coordinates: lines }
  }
  return fine
}
