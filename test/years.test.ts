import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { geocodeInput } from '../netlify/lib/geocode'
import { clientHash, rateSalt } from '../netlify/lib/limits'
import { statQueries, statsFromRows } from '../netlify/lib/years'

const MIGRATIONS = join(__dirname, '..', 'netlify', 'database', 'migrations')

describe('statQueries', () => {
  const queries = statQueries(17)

  it('has one query for every stat in the contract', () => {
    expect(queries.map((q) => q.key).sort()).toEqual(
      ['bestSeller', 'biggestParcel', 'busiestDay', 'byMonth', 'countries', 'furthest', 'items', 'longestStreak', 'miles', 'parcels', 'topTown', 'towns', 'unplaced'],
    )
  })

  it('writes the year into the SQL so the text shown is the text that ran', () => {
    for (const q of queries) {
      expect(q.sql).toContain('year_id = 17')
      expect(q.sql).not.toContain('$1')
      expect(q.label.length).toBeGreaterThan(5)
    }
  })

  it('works out miles with the haversine formula, once per parcel', () => {
    const miles = queries.find((q) => q.key === 'miles')!.sql
    expect(miles).toContain('DISTINCT ON (p.parcel)')
    expect(miles).toContain('3958.8 * asin')
  })

  it('finds the longest streak with gaps and islands', () => {
    const streak = queries.find((q) => q.key === 'longestStreak')!.sql
    expect(streak).toContain('row_number() OVER (ORDER BY sale_date)')
  })

  it('refuses a year id that is not a whole number', () => {
    expect(() => statQueries(Number('1; DROP TABLE years'))).toThrow()
  })
})

describe('statsFromRows', () => {
  it('shapes the query rows into the contract stats', () => {
    const s = statsFromRows({
      parcels: [{ parcels: 3 }],
      items: [{ items: 5 }],
      miles: [{ miles: 1234 }],
      countries: [{ country: 'United Kingdom', parcels: 2 }, { country: 'Italy', parcels: 1 }],
      unplaced: [{ unplaced: 0 }],
      furthest: [{ town: 'Empoli', country: 'Italy', miles: 812.4 }],
      busiestDay: [{ date: '2026-01-13', parcels: 2 }],
      bestSeller: [{ item: 'Oak shelf', kind: '', quantity: 4 }],
      longestStreak: [{ from: '2026-01-12', to: '2026-01-14', days: 3 }],
      byMonth: [{ month: 1, parcels: 3 }],
    })
    expect(s.byMonth).toEqual([3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(s.furthest).toEqual({ town: 'Empoli', country: 'Italy', miles: 812.4 })
    expect(s.longestStreak?.days).toBe(3)
    expect(s.countries[1]).toEqual({ country: 'Italy', parcels: 1 })
  })

  it('gives nulls and zeros for an empty year', () => {
    const s = statsFromRows({})
    expect(s).toMatchObject({ parcels: 0, items: 0, miles: 0, furthest: null, busiestDay: null, bestSeller: null, longestStreak: null })
    expect(s.byMonth).toHaveLength(12)
  })
})

describe('geocodeInput', () => {
  it('sends the SQL matching keys only', () => {
    expect(geocodeInput({ town: 'Burton-in-Kendal', region: 'Co. Durham', country: 'The Netherlands' }, 3)).toEqual({
      n: 3, country: 'netherlands', region: 'durham', variants: 'burton in kendal|burton in|burton',
    })
  })
})

describe('rate limit hashing', () => {
  it('never keeps the address and changes every day', () => {
    const a = clientHash('203.0.113.7', '2026-12-08', 'salt')
    expect(a).toHaveLength(32)
    expect(a).not.toContain('203')
    expect(clientHash('203.0.113.7', '2026-12-09', 'salt')).not.toBe(a)
    expect(clientHash('203.0.113.7', '2026-12-08', 'other')).not.toBe(a)
  })

  it('uses RATE_SALT, a fixed salt only in local development, and otherwise a private one', () => {
    expect(rateSalt({ RATE_SALT: 'abc' })).toBe('abc')
    expect(rateSalt({ NETLIFY_DEV: 'true' })).toBe('shop-year-local-development')
    const derived = rateSalt({}, () => 'postgres://secret')
    expect(derived).toHaveLength(64)
    expect(derived).not.toContain('secret')
  })
})

describe('migrations', () => {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql'))

  it('have names the Netlify build accepts, each with its own number', () => {
    const numbers = files.map((f) => {
      expect(f).toMatch(/^\d+_[a-z0-9_-]+\.sql$/)
      return Number(/^(\d+)_/.exec(f)![1])
    })
    expect(new Set(numbers).size).toBe(numbers.length)
  })

  it('seed every line of the published year', () => {
    const year = JSON.parse(readFileSync(join(__dirname, '..', 'src', 'data', 'year-2026.json'), 'utf8'))
    const seed = readFileSync(join(MIGRATIONS, '0005_robert_year.sql'), 'utf8')
    expect(seed.match(/^ {2}\(\d+, DATE /gm)).toHaveLength(year.parcels.length)
    expect(seed).toContain("'whitstable-2026'")
  })

  it('keep the gazetteer files under 3 MB each', () => {
    for (const f of files) expect(readFileSync(join(MIGRATIONS, f)).length).toBeLessThan(3_000_000)
  })
})
