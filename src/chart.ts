import { geoGraticule10, geoInterpolate, geoMercator, geoPath, type GeoProjection } from 'd3-geo'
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

const land = feature(landTopo as unknown as Topology, (landTopo as unknown as Topology).objects.land)

type Bounds = [[number, number], [number, number]] // [[west, south], [east, north]]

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
    const bottom = overlays ? Math.min(safe.height + pad * 0.5, this.h * 0.42) : 0
    // Long ocean courses arc north of their ends on a Mercator chart: leave headroom for them.
    const headroom = bounds[1][0] - bounds[0][0] > 40 ? this.h * 0.15 : 0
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

    // Sea, graticule, shallow-water bands, land, coast.
    ctx.fillStyle = SEA
    ctx.fillRect(0, 0, this.w, this.h)
    ctx.beginPath()
    path(zoom > 3 ? geoGraticule10Fine() : geoGraticule10())
    ctx.strokeStyle = GRID
    ctx.lineWidth = 0.6
    ctx.stroke()
    ctx.lineJoin = 'round'
    ctx.beginPath()
    path(land)
    ctx.strokeStyle = SHALLOW_FAR
    ctx.lineWidth = 22
    ctx.stroke()
    ctx.strokeStyle = SHALLOW
    ctx.lineWidth = 10
    ctx.stroke()
    ctx.fillStyle = LAND
    ctx.fill()
    ctx.strokeStyle = INK
    ctx.lineWidth = 0.7
    ctx.stroke()

    // Courses: finished ones quiet, the one being plotted at full weight.
    const home = [this.o.home.lng, this.o.home.lat] as [number, number]
    const [hx, hy] = proj(home)!
    let miles = 0
    for (const p of shownPlaced) {
      const age = day - dayOfYear(p.date)
      const drawT = Math.min(1, age / 2.2)
      miles += (p.miles ?? 0) * easeOut(drawT)
      const pts = this.course(proj, home, [p.lng!, p.lat!], easeOut(drawT))
      ctx.beginPath()
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      const live = p === current
      ctx.strokeStyle = MAGENTA
      ctx.globalAlpha = live ? 1 : 0.55
      ctx.lineWidth = live ? 2.4 : 1.1
      ctx.stroke()
      ctx.globalAlpha = 1
      if (drawT >= 1) {
        const [x, y] = pts.at(-1)!
        ctx.beginPath()
        ctx.arc(x, y, live ? 4.5 : 2.6, 0, Math.PI * 2)
        ctx.fillStyle = SEA
        ctx.fill()
        ctx.strokeStyle = MAGENTA
        ctx.lineWidth = live ? 1.8 : 1.1
        ctx.stroke()
      }
    }

    // Home port, and a compass rose out in open water as on a real chart.
    ctx.beginPath()
    ctx.arc(hx, hy, 3.5, 0, Math.PI * 2)
    ctx.fillStyle = INK
    ctx.fill()
    this.label('WHITSTABLE', hx, hy, 'auto', '700 12px Spectral, Georgia, serif')
    const r = Math.max(24, Math.min(54, this.w * 0.034))
    for (const spot of [[-40, 47], [-12.5, 48.5]] as [number, number][]) {
      const [rx, ry] = proj(spot)!
      if (rx > r + 30 && rx < this.w - r - 30 && ry > r + 30 && ry < this.h - r - 30) {
        this.compassRose(rx, ry, r)
        break
      }
    }
    if (current && progress < 1 && day - dayOfYear(current.date) > 2) this.placeName(proj, current)
    this.neatline(proj)
    this.o.onTick({ shown, current, date: shown.at(-1)?.date ?? '', miles, done: progress >= 1 && this.cameraT >= 1 })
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
    for (let lng = firstLng; lng <= lngAt(x1); lng += step) {
      const x = proj([lng, latAt(this.h / 2)])![0]
      if (x < x0 + 40 || x > x1 - 40) continue
      ctx.fillText(`${Math.abs(lng)}°${lng < 0 ? 'W' : lng > 0 ? 'E' : ''}`, x, y0 + band + 4)
    }
    ctx.textAlign = 'left'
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
