export interface PlacedLine {
  parcel: number
  date: string
  town: string
  region: string
  country: string
  item: string
  kind: string
  variation: string
  quantity: number
  lat: number | null
  lng: number | null
  miles: number | null
}

export interface Year {
  home: { town: string; region: string; country: string; lat: number; lng: number }
  parcels: PlacedLine[]
}

/** One physical parcel: the order lines that shipped together. */
export interface Parcel {
  id: number
  date: string
  town: string
  region: string
  country: string
  lat: number | null
  lng: number | null
  miles: number | null
  items: number
  lines: PlacedLine[]
}

export function groupParcels(lines: PlacedLine[]): Parcel[] {
  const byId = new Map<number, Parcel>()
  for (const l of lines) {
    let p = byId.get(l.parcel)
    if (!p) {
      p = { id: l.parcel, date: l.date, town: l.town, region: l.region, country: l.country, lat: l.lat, lng: l.lng, miles: l.miles, items: 0, lines: [] }
      byId.set(l.parcel, p)
    }
    p.items += l.quantity
    p.lines.push(l)
  }
  return [...byId.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
}

export interface YearStats {
  parcels: number
  items: number
  miles: number
  countries: string[]
  unplaced: number
  furthest: Parcel | null
  busiestDay: { date: string; parcels: number } | null
  bestSeller: { kind: string; quantity: number } | null
  poleMetres: number
  byMonth: number[]
}

const POLE_LENGTH = /length:\s*(\d+(?:\.\d+)?)\s*cm/i

export function yearStats(lines: PlacedLine[]): YearStats {
  const parcels = groupParcels(lines)
  const countries = [...new Set(parcels.map((p) => p.country))]
  countries.sort((a, b) => parcels.filter((p) => p.country === b).length - parcels.filter((p) => p.country === a).length)

  const perDay = new Map<string, number>()
  for (const p of parcels) perDay.set(p.date, (perDay.get(p.date) ?? 0) + 1)
  let busiestDay: YearStats['busiestDay'] = null
  for (const [date, n] of perDay) if (!busiestDay || n > busiestDay.parcels) busiestDay = { date, parcels: n }

  const perKind = new Map<string, number>()
  for (const l of lines) perKind.set(l.kind, (perKind.get(l.kind) ?? 0) + l.quantity)
  let bestSeller: YearStats['bestSeller'] = null
  for (const [kind, quantity] of perKind) if (!bestSeller || quantity > bestSeller.quantity) bestSeller = { kind, quantity }

  const poleCm = lines.reduce((sum, l) => {
    const m = POLE_LENGTH.exec(l.variation)
    return m ? sum + Number(m[1]) * l.quantity : sum
  }, 0)

  const byMonth = Array.from({ length: 12 }, () => 0)
  for (const p of parcels) byMonth[Number(p.date.slice(5, 7)) - 1]++

  const placed = parcels.filter((p) => p.miles !== null)
  return {
    parcels: parcels.length,
    items: lines.reduce((s, l) => s + l.quantity, 0),
    miles: Math.round(placed.reduce((s, p) => s + (p.miles ?? 0), 0)),
    countries,
    unplaced: parcels.length - placed.length,
    furthest: placed.reduce<Parcel | null>((f, p) => (!f || (p.miles ?? 0) > (f.miles ?? 0) ? p : f), null),
    busiestDay,
    bestSeller,
    poleMetres: Math.round(poleCm / 100),
    byMonth,
  }
}

/** Longest run of consecutive days with at least one parcel. */
export function longestStreak(dates: string[]): { from: string; to: string; days: number } | null {
  const days = [...new Set(dates)].sort().map((d) => Date.parse(`${d}T00:00:00Z`) / 86_400_000)
  if (!days.length) return null
  let best = { start: days[0], end: days[0] }
  let start = days[0]
  for (let i = 1; i <= days.length; i++) {
    if (i < days.length && days[i] === days[i - 1] + 1) continue
    if (days[i - 1] - start > best.end - best.start) best = { start, end: days[i - 1] }
    start = days[i]
  }
  const iso = (d: number) => new Date(d * 86_400_000).toISOString().slice(0, 10)
  return { from: iso(best.start), to: iso(best.end), days: best.end - best.start + 1 }
}
