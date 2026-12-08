import { HarbourChart, type Bounds } from './chart'
import type { Parcel } from './lib/stats'

const INK = '#151515'
const SOFT = '#3d3a33'
const SEA = '#f7f8f4'
const MAGENTA = '#c2185b'

export interface CardInput {
  home: { lat: number; lng: number; town: string; country: string }
  parcels: Parcel[]
  homeWaters?: Bounds
  miles: string
  what: string // "of curtain poles and holdbacks, posted from Whitstable in 2026."
  facts: string // "77 parcels to 7 countries"
  shop: string // "creationsfromrob"
  site: string // "shop-year.netlify.app"
  picture: HTMLImageElement | null
}

/**
 * The card a maker posts to customers: 1080 x 1350, the shape social feeds show whole.
 * The chart and every figure are drawn here from the year itself; only the small picture is drawn by a model.
 */
export async function drawCard(input: CardInput): Promise<HTMLCanvasElement> {
  await document.fonts.ready
  const W = 1080, H = 1350, M = 54
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = SEA
  ctx.fillRect(0, 0, W, H)

  // The chart, drawn fresh at card size.
  const chartH = 800
  const off = document.createElement('canvas')
  const chart = new HarbourChart({
    canvas: off,
    home: input.home,
    parcels: input.parcels,
    homeWaters: input.homeWaters,
    duration: 1,
    size: { w: W - M * 2, h: chartH },
    safeArea: () => null,
    onTick: () => {},
  })
  chart.showFinished()
  ctx.drawImage(off, M, M)

  // Double rule round the whole card, as on the page's cartouche.
  ctx.strokeStyle = INK
  ctx.lineWidth = 3
  ctx.strokeRect(M, M, W - M * 2, H - M * 2)
  ctx.lineWidth = 1
  ctx.strokeRect(M - 9, M - 9, W - M * 2 + 18, H - M * 2 + 18)
  ctx.beginPath()
  ctx.moveTo(M, M + chartH)
  ctx.lineTo(W - M, M + chartH)
  ctx.lineWidth = 2
  ctx.stroke()

  // Lettering.
  const left = M + 44
  const picSize = 250
  const textRight = input.picture ? W - M - 44 - picSize - 36 : W - M - 44
  ctx.fillStyle = INK
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  let size = 112
  const milesLine = `${input.miles} miles`
  do {
    ctx.font = `700 ${size}px Spectral, Georgia, serif`
    size -= 4
  } while (ctx.measureText(milesLine).width > textRight - left && size > 60)
  ctx.letterSpacing = '-2px'
  ctx.fillText(milesLine, left, M + chartH + 150)
  ctx.letterSpacing = '0px'

  ctx.font = 'italic 400 38px Spectral, Georgia, serif'
  const lines = wrap(ctx, input.what, textRight - left)
  lines.slice(0, 3).forEach((l, i) => ctx.fillText(l, left, M + chartH + 212 + i * 48))

  ctx.font = '400 30px Spectral, Georgia, serif'
  ctx.fillStyle = SOFT
  ctx.fillText(input.facts, left, H - M - 44)
  ctx.textAlign = 'right'
  ctx.fillStyle = MAGENTA
  ctx.font = '600 30px Spectral, Georgia, serif'
  ctx.fillText(input.shop || input.site, W - M - 44, H - M - 44)
  ctx.textAlign = 'left'

  if (input.picture) {
    const x = W - M - 44 - picSize, y = M + chartH + 56
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, picSize, picSize)
    ctx.clip()
    const img = input.picture
    const s = Math.max(picSize / img.naturalWidth, picSize / img.naturalHeight)
    ctx.drawImage(img, x + (picSize - img.naturalWidth * s) / 2, y + (picSize - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s)
    ctx.restore()
    ctx.strokeStyle = INK
    ctx.lineWidth = 2
    ctx.strokeRect(x, y, picSize, picSize)
  }
  return canvas
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const out: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width > width && line) {
      out.push(line)
      line = word
    } else line = next
  }
  if (line) out.push(line)
  return out
}

export function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}
