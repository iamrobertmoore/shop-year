import { describe, expect, it } from 'vitest'
import { answerFrom, buildAskPrompt, litParcels, buildAskQuery, cleanSpec, normaliseQuestion, type AskSpec } from '../netlify/lib/ask.ts'

const base: AskSpec = {
  answerable: true, group: 'none', sort: 'parcels', direction: 'desc', limit: 1,
  place: null, kind: null, monthFrom: null, monthTo: null, abroad: null, minMiles: null, maxMiles: null,
}
const spec = (over: Partial<AskSpec>) => cleanSpec({ ...base, ...over })!

describe('cleanSpec', () => {
  it('refuses a shape that is not on the list', () => {
    expect(cleanSpec({ ...base, group: 'buyer' })).toBeNull()
    expect(cleanSpec({ ...base, sort: 'price; DROP TABLE years' })).toBeNull()
    expect(cleanSpec('SELECT * FROM years')).toBeNull()
  })
  it('clamps numbers and fills a half-given month range', () => {
    const s = cleanSpec({ ...base, group: 'town', limit: 500, monthFrom: 14, monthTo: null, minMiles: -5 })!
    expect(s.limit).toBe(12)
    expect([s.monthFrom, s.monthTo]).toEqual([12, 12])
    expect(s.minMiles).toBe(0)
  })
  it('shows one row for a total and at least five for a comparison', () => {
    expect(cleanSpec({ ...base, limit: 9 })!.limit).toBe(1)
    expect(cleanSpec({ ...base, group: 'month', limit: 1 })!.limit).toBe(5)
  })
  it('reads the most parcels in a single parcel as the most items', () => {
    expect(cleanSpec({ ...base, group: 'parcel', sort: 'parcels' })!.sort).toBe('items')
  })
})

describe('buildAskQuery', () => {
  it('binds every value the model chose, and scopes to the one year', () => {
    const { sql, params } = buildAskQuery(7, spec({ place: "x' OR 1=1 --", kind: 'mug', monthFrom: 6, monthTo: 8, minMiles: 100 }))
    expect(sql).toContain('p.year_id = $1')
    expect(sql).not.toContain('OR 1=1')
    expect(params).toEqual([7, "x' OR 1=1 --", 'mug', 6, 8, 100])
  })
  it('makes LIKE wildcards in a name match only themselves', () => {
    const { params } = buildAskQuery(1, spec({ place: '100%_town' }))
    expect(params[1]).toBe('100\\%\\_town')
  })
  it('wraps a winter range round the end of the year', () => {
    const { sql } = buildAskQuery(1, spec({ monthFrom: 12, monthTo: 2 }))
    expect(sql).toContain('>= $2 OR extract(month FROM p.sale_date) <= $3')
  })
  it('orders and limits only when grouping', () => {
    expect(buildAskQuery(1, spec({})).sql).not.toContain('LIMIT')
    expect(buildAskQuery(1, spec({ group: 'month', limit: 7 })).sql).toMatch(/ORDER BY parcels DESC, first\nLIMIT 7$/)
  })
  it('compares listings when asked about one kind of item', () => {
    expect(buildAskQuery(1, spec({ group: 'kind', kind: 'mug' })).sql).toContain('SELECT p.item AS label')
  })
  it('leaves parcels with no distance out of a nearest or furthest question', () => {
    expect(buildAskQuery(1, spec({ group: 'parcel', sort: 'miles', direction: 'asc' })).sql).toContain('p.miles IS NOT NULL')
    expect(buildAskQuery(1, spec({ group: 'month' })).sql).not.toContain('p.miles IS NOT NULL')
  })
  it('never letters a parcel as going to a blank town', () => {
    expect(buildAskQuery(1, spec({ group: 'parcel', sort: 'miles' })).sql).toContain("'a town not given'")
  })
  it('refuses a year id that is not a whole number', () => {
    expect(() => buildAskQuery(Number.NaN, spec({}))).toThrow()
  })
})

describe('answerFrom', () => {
  const row = (label: string, parcels: number, items = parcels, miles = 0, first = '2026-01-08') => ({ label, parcels, items, miles, first })
  it('words a total from the rows', () => {
    expect(answerFrom(spec({ place: 'London' }), [row('all', 6, 9, 304)])).toBe('Parcels to London: 6 parcels, 9 items, 304 miles as the crow flies.')
  })
  it('says a tie as a tie', () => {
    expect(answerFrom(spec({ group: 'month', limit: 3 }), [row('January', 11), row('April', 11), row('May', 9)])).toBe(
      'January had the most parcels: 11, level with April. Next: May (9).',
    )
  })
  it('lists every place abroad and lights them all', () => {
    const rows = [row('United States', 7), row('Italy', 3), row('Netherlands', 3), row('Germany', 1), row('Ireland', 1), row('Switzerland', 1)]
    expect(answerFrom(spec({ group: 'country', abroad: true, limit: 12 }), rows)).toBe(
      'Of the parcels abroad, United States had the most parcels: 7. Next: Italy (3), Netherlands (3), Germany (1), Ireland (1) and Switzerland (1).',
    )
    expect(cleanSpec({ answerable: true, group: 'country', sort: 'parcels', direction: 'desc', limit: 5, abroad: true })?.limit).toBe(12)
  })
  it('names the furthest parcel with its date', () => {
    expect(answerFrom(spec({ group: 'parcel', sort: 'miles' }), [row('Costa Mesa, United States', 1, 6, 5497, '2026-05-02')])).toBe(
      'The furthest parcel went to Costa Mesa, United States, on 2 May: 5,497 miles.',
    )
  })
  it('says under a mile rather than 0 miles', () => {
    expect(answerFrom(spec({ group: 'parcel', sort: 'miles', direction: 'asc' }), [row('Whitstable, United Kingdom', 1, 1, 0, '2026-03-02')])).toBe(
      'The nearest parcel went to Whitstable, United Kingdom, on 2 March, under a mile away.',
    )
  })
  it('does not say abroad when a place is named', () => {
    expect(answerFrom(spec({ place: 'Italy', abroad: true }), [row('all', 3, 5, 2650)])).toBe('Parcels to Italy: 3 parcels, 5 items, 2,650 miles as the crow flies.')
  })
  it('says none when nothing matches', () => {
    expect(answerFrom(spec({ place: 'Mars' }), [])).toBe('None. No parcels to Mars this year.')
  })
})

describe('litParcels', () => {
  const row = (label: string, parcels: number, ids: number[]) => ({ label, parcels, items: parcels, miles: 0, first: '2026-01-01', ids })
  it('lights every place abroad when the question is about them all', () => {
    expect(litParcels(spec({ group: 'country', abroad: true }), [row('United States', 7, [1, 2]), row('Italy', 3, [3]), row('Ireland', 1, [4])])).toEqual([1, 2, 3, 4])
  })
  it('lights the top row and any row level with it', () => {
    expect(litParcels(spec({ group: 'town' }), [row('York', 2, [1, 2]), row('Leeds', 2, [3, 4]), row('Bath', 1, [5])])).toEqual([1, 2, 3, 4])
  })
  it('lights one parcel for a furthest question', () => {
    expect(litParcels(spec({ group: 'parcel', sort: 'miles' }), [row('A', 1, [9]), row('B', 1, [8])])).toEqual([9])
  })
})

describe('prompt and questions', () => {
  it('remembers a question however it was typed', () => {
    expect(normaliseQuestion('  Where did   most go?? ')).toBe('where did most go')
  })
  it('gives the model the real names in the year', () => {
    const p = buildAskPrompt({ question: 'How many to Italy?', home: { town: 'Whitstable', country: 'United Kingdom' }, year: 2026, countries: ['Italy'], regions: [], towns: ['Rome'], kinds: ['holdback'] })
    expect(p.input).toContain('Countries in this year: Italy')
    expect(p.instructions).toContain('never write SQL')
  })
})
