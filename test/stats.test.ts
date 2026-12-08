import { describe, expect, it } from 'vitest'
import { groupParcels, longestStreak, yearStats, type PlacedLine } from '../src/lib/stats'

const line = (o: Partial<PlacedLine>): PlacedLine => ({
  parcel: 1, date: '2026-01-08', town: 'York', region: 'North Yorkshire', country: 'United Kingdom',
  item: 'Oak pole', kind: 'curtain pole', variation: '', quantity: 1, lat: 53.96, lng: -1.08, miles: 230, ...o,
})

const lines: PlacedLine[] = [
  line({ parcel: 1, variation: 'Pole length:300 cm', quantity: 2 }),
  line({ parcel: 1, kind: 'holdback', variation: 'Size:Small', quantity: 2 }),
  line({ parcel: 2, date: '2026-03-02', town: 'Portland', country: 'United States', miles: 4950, variation: 'Pole length:150 cm' }),
  line({ parcel: 3, date: '2026-03-02', town: 'Leeds', miles: 200, kind: 'holdback', quantity: 3 }),
  line({ parcel: 4, date: '2026-12-01', town: '', lat: null, lng: null, miles: null }),
]

describe('groupParcels', () => {
  it('joins lines that shipped together and keeps date order', () => {
    const p = groupParcels(lines)
    expect(p.map((x) => x.id)).toEqual([1, 2, 3, 4])
    expect(p[0].items).toBe(4)
    expect(p[0].lines).toHaveLength(2)
  })
})

describe('yearStats', () => {
  const s = yearStats(lines)
  it('counts parcels, items and miles per parcel, not per line', () => {
    expect(s.parcels).toBe(4)
    expect(s.items).toBe(9)
    expect(s.miles).toBe(230 + 4950 + 200)
  })
  it('counts parcels it could not place', () => {
    expect(s.unplaced).toBe(1)
  })
  it('finds the furthest parcel, busiest day and best seller', () => {
    expect(s.furthest?.town).toBe('Portland')
    expect(s.busiestDay).toEqual({ date: '2026-03-02', parcels: 2 })
    expect(s.bestSeller).toEqual({ kind: 'holdback', quantity: 5 })
  })
  it('adds up metres of pole from the variations', () => {
    expect(s.poleMetres).toBe(8) // 2 x 300 cm + 150 cm = 7.5 m, rounded
  })
  it('orders countries by parcels and tallies months', () => {
    expect(s.countries[0]).toBe('United Kingdom')
    expect(s.byMonth[0]).toBe(1)
    expect(s.byMonth[2]).toBe(2)
    expect(s.byMonth[11]).toBe(1)
  })
})

describe('longestStreak', () => {
  it('finds the longest run of consecutive sale days', () => {
    expect(longestStreak(['2026-03-01', '2026-03-02', '2026-03-02', '2026-03-03', '2026-03-09', '2026-03-10'])).toEqual({ from: '2026-03-01', to: '2026-03-03', days: 3 })
    expect(longestStreak(['2026-05-05'])).toEqual({ from: '2026-05-05', to: '2026-05-05', days: 1 })
    expect(longestStreak([])).toBeNull()
  })
})
