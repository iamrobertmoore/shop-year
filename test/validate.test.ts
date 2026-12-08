import { describe, expect, it } from 'vitest'
import { isDate, isSlug, LIMITS, makeSlug, randomId, validateUpload } from '../netlify/lib/validate'

const good = () => ({
  shop: { name: 'Oak and Iron', url: 'https://example.com/shop' },
  home: { town: 'Saltmarsh', region: 'Kent', country: 'United Kingdom' },
  lines: [
    { parcel: 1, date: '2026-01-08', town: 'Ashwick', region: 'Somerset', country: 'United Kingdom', item: 'Oak shelf', variation: 'Length:60 cm', quantity: 2 },
  ],
})

describe('validateUpload', () => {
  it('accepts a good upload', () => {
    const r = validateUpload(good())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.lines[0]).toEqual(good().lines[0])
  })

  it('drops every field the contract does not list', () => {
    const body = good() as any
    body.lines[0] = { ...body.lines[0], buyer: 'A Person', street: '1 High Street', postcode: 'AB1 2CD', orderId: '123456' }
    body.home.street = '2 Low Road'
    body.secret = 'x'
    const r = validateUpload(body)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const all = JSON.stringify(r.value)
    for (const word of ['A Person', 'High Street', 'AB1 2CD', '123456', 'Low Road', 'secret']) expect(all).not.toContain(word)
    expect(Object.keys(r.value.lines[0]).sort()).toEqual(['country', 'date', 'item', 'parcel', 'quantity', 'region', 'town', 'variation'])
  })

  it('cleans text and caps long titles', () => {
    const body = good()
    body.lines[0].town = '  Ash\twick \n'
    body.lines[0].item = 'x'.repeat(500)
    const r = validateUpload(body)
    expect(r.ok && r.value.lines[0].town).toBe('Ash wick')
    expect(r.ok && r.value.lines[0].item.length).toBe(LIMITS.item)
  })

  it('refuses long town names with the line number', () => {
    const body = good()
    body.lines[0].town = 'y'.repeat(81)
    expect(validateUpload(body)).toEqual({ ok: false, status: 400, error: 'Line 1: the town is longer than 80 characters.' })
  })

  it('needs a home town and country', () => {
    const body = good() as any
    body.home.town = ''
    const r = validateUpload(body)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toMatch(/home town/)
  })

  it('refuses bad dates, quantities and parcel numbers in plain English', () => {
    const date = good(); date.lines[0].date = '2026-02-30'
    expect(!validateUpload(date).ok && (validateUpload(date) as any).error).toMatch(/Line 1 has no sale date/)
    const qty = good(); qty.lines[0].quantity = 0
    expect((validateUpload(qty) as any).error).toMatch(/quantity must be a whole number/)
    const parcel = good() as any; parcel.lines[0].parcel = 1.5
    expect((validateUpload(parcel) as any).error).toMatch(/parcel number/)
  })

  it('refuses more than 3,000 lines with 413', () => {
    const body = good()
    body.lines = Array.from({ length: LIMITS.lines + 1 }, () => good().lines[0])
    const r = validateUpload(body)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.status).toBe(413)
  })

  it('refuses an empty upload and a shop link that is not https', () => {
    expect(validateUpload({}).ok).toBe(false)
    const body = good(); body.lines = []
    expect((validateUpload(body) as any).error).toBe('There are no order lines in this upload.')
    const link = good(); link.shop.url = 'http://example.com'
    expect((validateUpload(link) as any).error).toMatch(/https/)
    const js = good(); js.shop.url = 'javascript:alert(1)'
    expect(validateUpload(js).ok).toBe(false)
  })

  it('accepts a missing shop and an empty country on a line', () => {
    const body = good() as any
    delete body.shop
    body.lines[0].country = ''
    const r = validateUpload(body)
    expect(r.ok).toBe(true)
    expect(r.ok && r.value.shop).toEqual({ name: '', url: '' })
  })

  it('refuses objects where text should be', () => {
    const body = good() as any
    body.lines[0].town = { $gt: '' }
    expect(validateUpload(body).ok).toBe(false)
  })
})

describe('dates and slugs', () => {
  it('reads only real calendar dates', () => {
    expect(isDate('2026-12-31')).toBe(true)
    expect(isDate('2024-02-29')).toBe(true)
    expect(isDate('2026-02-29')).toBe(false)
    expect(isDate('26-01-08')).toBe(false)
    expect(isDate('1999-01-01')).toBe(false)
  })

  it('makes short random share links from the home town', () => {
    expect(makeSlug('Whitstable', 'k3v9')).toBe('k3v9-whitstable')
    const id = randomId()
    expect(id).toMatch(/^[a-km-np-z2-9]{4}$/)
    expect(isSlug(makeSlug('Burton-in-Kendal'))).toBe(true)
    expect(isSlug('whitstable-2026')).toBe(true)
    expect(isSlug('../etc')).toBe(false)
    expect(isSlug('Whitstable')).toBe(false)
  })
})
