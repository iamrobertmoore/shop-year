import { geoArea, geoContains, geoGraticule10, geoInterpolate, geoMercator, geoPath, type GeoPermissibleObjects, type GeoProjection } from 'd3-geo'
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
const UK_BOUNDS: Bounds = [[-6.4, 49.85], [2.1, 56.1]]

type Bounds = [[number, number], [number, number]] // [[west, south], [east, north]]
interface Box { x: number; y: number; w: number; h: number }

export interface ChartOptions {
  canvas: HTMLCanvasElement
  home: { lat: number; lng: number }
  parcels: Parcel[]
  /** Seconds the whole year takes to play. */
  duration: number
  onTick: (state: { shown: Parcel[]; current: Parcel | null; date: string; miles: number; done: boolean }) => void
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

  constructor(private o: ChartOptions) {
    this.ctx = o.canvas.getContext('2d')!
    this.placed = o.parcels.filter((p) => p.lat !== null && p.lng !== null)
    this.yearStartDay = dayOfYear(o.parcels[0]?.date ?? '2026-01-01') - 3
    this.yearEndDay = dayOfYear(o.parcels.at(-1)?.date ?? '2026-12-31') + 4
    this.camera = this.cameraFrom = this.cameraTo = this.fitBounds([])
    new ResizeObserver(() => this.resize()).observe(o.canvas)
    this.resize()
  }

  /** Bounds covering home, a minimum of Britain, and every parcel shown so far. */
  private fitBounds(shown: Parcel[]): Bounds {
    let [w, s, e, n] = [-6.5, 50.0, 2.2, 56.2]
    for (const p of shown) {
      w = Math.min(w, p.lng! - 2.5)
      e = Math.max(e, p.lng! + 2.5)
      s = Math.min(s, p.lat! - 1.5)
      n = Math.max(n, p.lat! + 1.5)
    }
    return [[w, s], [e, n]]
  }

  private projection(bounds: Bounds): GeoProjection {
    const pad = Math.max(24, Math.min(this.w, this.h) * 0.06)
    const safe = this.o.safeArea()
    // Keep the courses clear of the cartouche when it overlays the chart.
    const overlays = safe && safe.width < this.w * 0.6
    const wide = bounds[1][0] - bounds[0][0] > 25
    // On phones the home-waters inset takes the bottom of the chart, so the world sits above it.
    const bottom = overlays ? Math.min(safe.height + pad * 0.5, this.h * 0.42) : this.w < 600 && wide ? this.insetRect().h * 0.55 : 0
    // Long ocean courses arc north of their ends on a Mercator chart: leave headroom for them.
    const headroom = bounds[1][0] - bounds[0][0] > 40 ? this.h * (this.w < 600 ? 0.08 : 0.15) : 0
    return geoMercator().fitExtent(
      [[pad, pad + 18 + headroom], [this.w - pad, this.h - pad - bottom]],
      { type: 'MultiPoint', coordinates: [bounds[0], bounds[1], [bounds[0][0], bounds[1][1]], [bounds[1][0], bounds[0][1]]] },
    )
  }

  private resize() {
    const r = this.o.canvas.getBoundingClientRect()
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.w = r.width
    this.h = r.height
    this.o.canvas.width = Math.round(r.width * this.dpr)
    this.o.canvas.height = Math.round(r.height * this.dpr)
    if (!this.raf) this.draw(this.lastProgress)
  }

  private lastProgress = 1
  private ends: [number, number][] = []
  private collectEnds = true

  play() {
    cancelAnimationFrame(this.raf)
    this.camera = this.cameraFrom = this.cameraTo = this.fitBounds([])
    this.cameraT = 1
    this.start = performance.now()
    const frame = (now: number) => {
      const p = Math.min(1, (now - this.start) / (this.o.duration * 1000))
      this.draw(p)
      this.raf = p < 1 || this.cameraT < 1 ? requestAnimationFrame(frame) : 0
    }
    this.raf = requestAnimationFrame(frame)
  }

  showFinished() {
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.camera = this.cameraFrom = this.cameraTo = this.fitBounds(this.placed)
    this.cameraT = 1
    this.draw(1)
  }

  private draw(progress: number) {
    this.lastProgress = progress
    const day = lerp(this.yearStartDay, this.yearEndDay, progress)
    const shown = this.o.parcels.filter((p) => dayOfYear(p.date) <= day)
    const shownPlaced = shown.filter((p) => p.lat !== null)
    const current = [...shownPlaced].reverse().find((p) => day - dayOfYear(p.date) < 6) ?? null

    // Camera: ease towards a frame that holds everything delivered so far.
    const target = this.fitBounds(shownPlaced)
    if (target.flat().some((v, i) => v !== this.cameraTo.flat()[i])) {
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
    const { ctx, dpr } = this
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const path = geoPath(proj, ctx)
    const zoom = proj.scale() / 1000

    const finished = progress >= 1
    const home = [this.o.home.lng, this.o.home.lat] as [number, number]
    const [hx, hy] = proj(home)!
    const spanLng = this.camera[1][0] - this.camera[0][0]

    this.drawBase(proj, path, zoom > 3)
    const miles = this.drawCourses(proj, shownPlaced, day, current, finished)
    // Places already lettered: the rose keeps clear of them.
    const taken: Box[] = [this.labelBox('WHITSTABLE', hx, hy + 13, '700 12px Spectral, Georgia, serif')]
    if (spanLng > 40) {
      const size = this.w < 600 ? 11 : 15
      for (const at of [[-36, 34], [-38, 24], [-42, 30], [-45, 36], [-30, 40]] as [number, number][]) {
        const box = this.waterName(proj, at, 'NORTH ATLANTIC OCEAN', size)
        if (box) { taken.push(box); break }
      }
    }
    else {
      this.waterName(proj, [-2.2, 50.05], 'The Channel', 13)
      this.waterName(proj, [3.2, 55.4], 'North Sea', 13)
    }

    // A compass rose in open water, clear of home, the cartouche and the inset, as on a real chart.
    const inset = spanLng > 25 ? this.insetRect() : null
    const safe = this.o.safeArea()
    const r = this.w < 600 ? 20 : Math.max(22, Math.min(52, this.w * 0.032))
    const spots: [number, number][] = [[-40, 47], [-46, 33], [-30, 55], [-12.5, 48.5], [-25, 12], [-22, -2], [-52, 38], [-100, -12], [-110, 8]]
    for (const spot of spots) {
      const [rx, ry] = proj(spot)!
      const inFrame = rx > r + 30 && rx < this.w - r - 30 && ry > r + 40 && ry < this.h - r - 30
      const clearHome = Math.hypot(rx - hx, ry - hy) > r + (this.w < 600 ? 60 : 120)
      const clearInset = !inset || rx + r < inset.x - 12 || ry + r < inset.y - 12 || rx - r > inset.x + inset.w + 12
      const clearCartouche = !safe || safe.width > this.w * 0.6 || rx - r > safe.left + safe.width + 16 || ry + r < this.h - safe.height - 40
      const clearLettering = taken.every((b) => rx + r + 8 < b.x || rx - r - 8 > b.x + b.w || ry + r + 8 < b.y || ry - r - 8 > b.y + b.h)
      const clearEnds = this.ends.every(([ex, ey]) => Math.hypot(ex - rx, ey - ry) > r + 10)
      const wet = Array.from({ length: 9 }, (_, i) => i === 8 ? [rx, ry] : [rx + r * Math.cos(i * Math.PI / 4), ry + r * Math.sin(i * Math.PI / 4)])
        .every(([x, y]) => !this.onLand(proj, x, y))
      if (inFrame && clearHome && clearInset && clearCartouche && clearLettering && clearEnds && wet) {
        this.compassRose(rx, ry, r)
        break
      }
    }

    ctx.beginPath()
    ctx.arc(hx, hy, 3.5, 0, Math.PI * 2)
    ctx.fillStyle = INK
    ctx.fill()
    this.label('WHITSTABLE', hx, hy + 13, 'auto', '700 12px Spectral, Georgia, serif')
    if (current && !finished && day - dayOfYear(current.date) > 2) this.placeName(proj, current)
    if (inset) {
      this.collectEnds = false
      this.drawInset(inset, shownPlaced, day, current, finished)
      this.collectEnds = true
    }
    this.neatline(proj)
    this.o.onTick({ shown, current, date: shown.at(-1)?.date ?? '', miles, done: progress >= 1 && this.cameraT >= 1 })
  }

  private drawBase(proj: GeoProjection, path: ReturnType<typeof geoPath>, fineGrid: boolean) {
    const ctx = this.ctx
    ctx.fillStyle = SEA
    ctx.fillRect(0, 0, this.w, this.h)
    ctx.beginPath()
    path(fineGrid ? geoGraticule10Fine() : geoGraticule10())
    ctx.strokeStyle = GRID
    ctx.lineWidth = 0.6
    ctx.stroke()
    // The shallow-water band narrows as the chart zooms out, and skips islets at ocean scale.
    const k = Math.max(0.3, Math.min(1, proj.scale() / 1800))
    ctx.lineJoin = 'round'
    ctx.beginPath()
    path((k < 0.6 ? bigLand : land) as GeoPermissibleObjects)
    ctx.strokeStyle = SHALLOW_FAR
    ctx.lineWidth = 22 * k
    ctx.stroke()
    ctx.strokeStyle = SHALLOW
    ctx.lineWidth = 10 * k
    ctx.stroke()
    ctx.beginPath()
    path(land as GeoPermissibleObjects)
    ctx.fillStyle = LAND
    ctx.fill()
    ctx.strokeStyle = INK
    ctx.lineWidth = 0.7
    ctx.stroke()
  }

  /** Courses: quiet while the year plays, the live one at full weight; all committed once the year is done. */
  private drawCourses(proj: GeoProjection, list: Parcel[], day: number, current: Parcel | null, finished: boolean) {
    const ctx = this.ctx
    const home = [this.o.home.lng, this.o.home.lat] as [number, number]
    let miles = 0
    if (this.collectEnds) this.ends = []
    for (const p of list) {
      const drawT = Math.min(1, (day - dayOfYear(p.date)) / 2.2)
      miles += (p.miles ?? 0) * easeOut(drawT)
      const pts = this.course(proj, home, [p.lng!, p.lat!], easeOut(drawT))
      ctx.beginPath()
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      const live = !finished && p === current
      ctx.strokeStyle = MAGENTA
      ctx.globalAlpha = live || finished ? 1 : 0.55
      ctx.lineWidth = live ? 2.4 : finished ? 1.6 : 1.1
      ctx.stroke()
      ctx.globalAlpha = 1
      if (drawT >= 1) {
        const [x, y] = pts.at(-1)!
        if (this.collectEnds) this.ends.push([x, y])
        ctx.beginPath()
        ctx.arc(x, y, live ? 4.5 : finished ? 3 : 2.6, 0, Math.PI * 2)
        ctx.fillStyle = SEA
        ctx.fill()
        ctx.strokeStyle = MAGENTA
        ctx.lineWidth = live ? 1.8 : finished ? 1.4 : 1.1
        ctx.stroke()
      }
    }
    return miles
  }

  private insetRect() {
    const phone = this.w < 600
    const w = phone ? Math.round(this.w * 0.42) : Math.round(Math.min(300, Math.max(220, this.w * 0.2)))
    const h = Math.round(w * 1.22)
    const edge = phone ? 26 : 34
    return { x: this.w - edge - w, y: this.h - edge - h, w, h }
  }

  /** Inset plan of home waters, so the British parcels read one by one. */
  private drawInset(r: { x: number; y: number; w: number; h: number }, list: Parcel[], day: number, current: Parcel | null, finished: boolean) {
    const uk = list.filter((p) => p.lng! > UK_BOUNDS[0][0] && p.lng! < UK_BOUNDS[1][0] && p.lat! > UK_BOUNDS[0][1] && p.lat! < UK_BOUNDS[1][1])
    if (!uk.length) return
    const ctx = this.ctx
    const titleH = 26
    const proj = geoMercator().fitExtent(
      [[r.x + 14, r.y + titleH + 6], [r.x + r.w - 14, r.y + r.h - 12]],
      { type: 'MultiPoint', coordinates: [UK_BOUNDS[0], UK_BOUNDS[1]] },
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
    this.drawBase(proj, geoPath(proj, ctx), true)
    this.drawCourses(proj, uk, day, current, finished)
    const [hx, hy] = proj([this.o.home.lng, this.o.home.lat])!
    ctx.beginPath()
    ctx.arc(hx, hy, 3.5, 0, Math.PI * 2)
    ctx.fillStyle = INK
    ctx.fill()
    this.waterName(proj, [-2.6, 50.1], 'The Channel', 11)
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
    ctx.font = 'italic 600 13px Spectral, Georgia, serif'
    ctx.fillStyle = INK
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillText(`Home waters, ${uk.length} parcels`, r.x + r.w / 2, r.y + titleH / 2 + 1)
    ctx.textAlign = 'left'
  }

  /** Sea names in spaced italic, as charts letter water. */
  private waterName(proj: GeoProjection, at: [number, number], text: string, size: number) {
    const [x, y] = proj(at)!
    if (x < 60 || x > this.w - 60 || y < 50 || y > this.h - 40) return null
    const ctx = this.ctx
    ctx.font = `italic 400 ${size}px Spectral, Georgia, serif`
    ctx.letterSpacing = text === text.toUpperCase() ? '0.32em' : '0.08em'
    const half = ctx.measureText(text).width / 2
    const dry = Array.from({ length: 11 }, (_, i) => x - half + (i / 10) * half * 2)
      .some((px) => [y - size * 0.6, y, y + size * 0.6].some((py) => this.onLand(proj, px, py)))
    if (x - half < 34 || x + half > this.w - 34 || dry) {
      ctx.letterSpacing = '0px'
      return null
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#4f6b7a'
    ctx.fillText(text, x, y)
    ctx.letterSpacing = '0px'
    ctx.textAlign = 'left'
    return { x: x - half, y: y - size * 0.7, w: half * 2, h: size * 1.4 }
  }

  /** True when a canvas point falls on land (islets ignored). */
  private onLand(proj: GeoProjection, x: number, y: number) {
    const p = proj.invert?.([x, y])
    return !!p && geoContains(bigLand, p)
  }

  /** The box label() will letter, so other marks can keep clear of it. */
  private labelBox(text: string, x: number, y: number, font: string): Box {
    const ctx = this.ctx
    ctx.font = font
    ctx.letterSpacing = '0.12em'
    const w = ctx.measureText(text).width
    ctx.letterSpacing = '0px'
    const right = x + 12 + w < this.w - 28
    return { x: right ? x + 9 : x - 9 - w, y: y - 9, w, h: 16 }
  }

  /** A great-circle course, bowed slightly so short coastal runs still read as lines laid on a chart. */
  private course(proj: GeoProjection, from: [number, number], to: [number, number], t: number) {
    const interp = geoInterpolate(from, to)
    const steps = 32
    const pts: [number, number][] = []
    const [x0, y0] = proj(from)!
    const [x1, y1] = proj(to)!
    const len = Math.hypot(x1 - x0, y1 - y0)
    for (let i = 0; i <= Math.ceil(steps * t); i++) {
      const s = Math.min(t, i / steps)
      const [x, y] = proj(interp(s))!
      pts.push([x, y - Math.sin(Math.PI * s) * len * 0.12 * Math.max(0, 1 - len / 500)])
    }
    return pts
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
    const right = side === 'left' || x + 12 + w < this.w - 28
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

    const lngAt = (x: number) => proj.invert!([x, this.h / 2])![0]
    const latAt = (y: number) => proj.invert!([this.w / 2, y])![1]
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
      const x = Math.min(x1, proj([lng, latAt(this.h / 2)])![0])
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
      const x = proj([lng, latAt(this.h / 2)])![0]
      if (x < x0 + 40 || x > x1 - 40) continue
      letter(`${Math.abs(lng)}°${lng < 0 ? 'W' : lng > 0 ? 'E' : ''}`, x, y0 + band + 4)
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
