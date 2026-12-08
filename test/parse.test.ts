import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { detectDateFormat, findColumns, parseOrders, toIsoDate } from '../src/lib/parse'

const csv = readFileSync(new URL('./fixtures/sample-export.csv', import.meta.url), 'utf8')

describe('parseOrders', () => {
  const result = parseOrders(csv)

  it('keeps rows with a date and country, and counts the rest', () => {
    expect(result.parcels).toHaveLength(3)
    expect(result.skipped).toBe(1)
  })

  it('reads US-style dates', () => {
    expect(result.dateFormat).toBe('MDY')
    expect(result.parcels.map((p) => p.date)).toEqual(['2026-01-08', '2026-02-14', '2026-12-04'])
  })

  it('keeps only town, region, country, item, variation, quantity and date', () => {
    for (const p of result.parcels) {
      expect(Object.keys(p).sort()).toEqual(['country', 'date', 'item', 'parcel', 'quantity', 'region', 'town', 'variation'])
    }
  })

  it('never lets a buyer name, street, postcode or order number through', () => {
    const out = JSON.stringify(result)
    for (const secret of ['Example', 'testbuyer', 'Street', 'Road', 'Lane', 'ZZ1', '99999', '1001', 'Flat 3']) {
      expect(out).not.toContain(secret)
    }
  })

  it('reads quantity, item and variation', () => {
    expect(result.parcels[2]).toMatchObject({ town: 'Haxby', region: 'York', quantity: 3, variation: 'Pole length:300 cm' })
  })

  it('rejects a file without the columns it needs', () => {
    expect(() => parseOrders('Name,Total\nA,1\n')).toThrow(/sale date/)
  })

  it('numbers parcels by order without keeping the order number', () => {
    const r = parseOrders('Sale Date,Order ID,Ship City,Ship Country,Item Name\n01/02/26,9001,York,United Kingdom,Mug\n01/02/26,9001,York,United Kingdom,Vase\n01/03/26,9002,Leeds,United Kingdom,Mug\n')
    expect(r.parcels.map((p) => p.parcel)).toEqual([1, 1, 2])
    expect(JSON.stringify(r)).not.toContain('900')
  })

  it('strips a byte-order mark', () => {
    expect(parseOrders('﻿' + csv).parcels).toHaveLength(3)
  })
})

describe('dates', () => {
  it('detects day-first and year-first files', () => {
    expect(detectDateFormat(['25/12/2026'])).toBe('DMY')
    expect(detectDateFormat(['2026-12-25'])).toBe('YMD')
  })
  it('rejects impossible dates', () => {
    expect(toIsoDate('02/30/26', 'MDY')).toBeNull()
  })
})

describe('findColumns', () => {
  it('matches other export spellings', () => {
    expect(findColumns(['Created at', 'Shipping City', 'Shipping Country', 'Lineitem name', 'Lineitem quantity'])).toEqual({
      date: 'Created at',
      town: 'Shipping City',
      country: 'Shipping Country',
      item: 'Lineitem name',
      quantity: 'Lineitem quantity',
    })
  })
})

describe('a Shopify orders export', () => {
  it('reads the shipping columns, the line item and the timestamp, and keeps nothing personal', () => {
    const csv = [
      'Name,Email,Paid at,Created at,Lineitem quantity,Lineitem name,Shipping Name,Shipping Street,Shipping City,Shipping Zip,Shipping Province,Shipping Country',
      '#1001,a@example.com,2026-03-04 10:11:12 +0000,2026-03-04 10:11:12 +0000,2,Tea towel - Blue,Sample Buyer,1 Example St,Leeds,LS1 1AA,ENG,GB',
      '#1001,a@example.com,2026-03-04 10:11:12 +0000,2026-03-04 10:11:12 +0000,1,Mug,Sample Buyer,1 Example St,Leeds,LS1 1AA,ENG,GB',
      '#1002,b@example.com,2026-04-05 10:11:12 +0000,2026-04-05 10:11:12 +0000,1,Mug,Sample Two,2 Example St,Austin,78701,TX,US',
    ].join('\n')
    const { parcels } = parseOrders(csv)
    expect(parcels).toEqual([
      { parcel: 1, date: '2026-03-04', town: 'Leeds', region: 'ENG', country: 'GB', item: 'Tea towel - Blue', variation: '', quantity: 2 },
      { parcel: 1, date: '2026-03-04', town: 'Leeds', region: 'ENG', country: 'GB', item: 'Mug', variation: '', quantity: 1 },
      { parcel: 2, date: '2026-04-05', town: 'Austin', region: 'TX', country: 'US', item: 'Mug', variation: '', quantity: 1 },
    ])
    expect(JSON.stringify(parcels)).not.toMatch(/Sample|Example|LS1|#100|@/)
  })
})
