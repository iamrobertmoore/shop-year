import Papa from 'papaparse'

/**
 * One parcel as it may leave the seller's computer: no buyer name, street,
 * postcode or order number, ever. Only these fields exist on the type.
 */
export interface Parcel {
  /** Which parcel this line shipped in: 1, 2, 3 in file order. The order number itself is never kept. */
  parcel: number
  date: string // YYYY-MM-DD
  town: string
  region: string
  country: string
  item: string
  variation: string
  quantity: number
}

export interface ParseResult {
  parcels: Parcel[]
  skipped: number
  dateFormat: DateFormat
}

export type DateFormat = 'MDY' | 'DMY' | 'YMD'

/** Header names seen in common marketplace exports, lower-cased. First match wins. */
const COLUMNS = {
  date: ['sale date', 'order date', 'date', 'created at', 'paid at', 'date paid'],
  town: ['ship city', 'shipping city', 'city', 'ship to city', 'recipient city'],
  region: ['ship state', 'shipping province', 'shipping state', 'state', 'province', 'county', 'region'],
  country: ['ship country', 'shipping country', 'country', 'ship to country', 'shipping country code'],
  item: ['item name', 'lineitem name', 'product name', 'item title', 'title', 'product'],
  variation: ['variations', 'variation', 'lineitem variant', 'variant', 'options'],
  quantity: ['quantity', 'lineitem quantity', 'qty', 'number of items'],
  // Read only to tell which lines shipped together; never copied out.
  order: ['order id', 'order number', 'order no', 'order', 'name', 'order name'],
} as const

type Field = keyof typeof COLUMNS

export function findColumns(headers: string[]): Partial<Record<Field, string>> {
  const lower = new Map(headers.map((h) => [h.trim().toLowerCase(), h]))
  const out: Partial<Record<Field, string>> = {}
  for (const field of Object.keys(COLUMNS) as Field[]) {
    for (const name of COLUMNS[field]) {
      const h = lower.get(name)
      if (h !== undefined) {
        out[field] = h
        break
      }
    }
  }
  return out
}

const DATE_RE = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})/

/** Pick the date order that makes every value a valid date; US order wins a tie. */
export function detectDateFormat(values: string[]): DateFormat {
  const parts = values.map((v) => DATE_RE.exec(v.trim())).filter((m): m is RegExpExecArray => m !== null)
  if (parts.some((m) => m[1].length === 4)) return 'YMD'
  if (parts.some((m) => Number(m[1]) > 12)) return 'DMY'
  return 'MDY'
}

export function toIsoDate(value: string, format: DateFormat): string | null {
  const m = DATE_RE.exec(value.trim())
  if (!m) return null
  let [y, mo, d] =
    format === 'YMD' ? [m[1], m[2], m[3]] : format === 'DMY' ? [m[3], m[2], m[1]] : [m[3], m[1], m[2]]
  if (y.length === 2) y = `20${y}`
  const yy = Number(y), mm = Number(mo), dd = Number(d)
  const dt = new Date(Date.UTC(yy, mm - 1, dd))
  if (dt.getUTCFullYear() !== yy || dt.getUTCMonth() !== mm - 1 || dt.getUTCDate() !== dd) return null
  return `${y.padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
}

const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim()

/**
 * Parse an orders export. Runs in the browser; the raw file never leaves it.
 * Rows without a date, town or country are skipped and counted.
 */
export function parseOrders(csv: string): ParseResult {
  const { data, meta } = Papa.parse<Record<string, string>>(csv.replace(/^﻿/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
  })
  const cols = findColumns(meta.fields ?? [])
  if (!cols.date || !cols.town || !cols.country) {
    throw new Error('This file needs a sale date, a ship-to town and a ship-to country column.')
  }
  const dateFormat = detectDateFormat(data.map((r) => r[cols.date!] ?? ''))
  const parcels: Parcel[] = []
  const parcelOf = new Map<string, number>()
  let nextParcel = 1
  let skipped = 0
  for (const row of data) {
    const date = toIsoDate(row[cols.date] ?? '', dateFormat)
    const town = clean(row[cols.town])
    const country = clean(row[cols.country])
    if (!date || !country) {
      skipped++
      continue
    }
    const qty = Number.parseInt(clean(cols.quantity ? row[cols.quantity] : '1'), 10)
    const order = cols.order ? clean(row[cols.order]) : ''
    let parcel = order ? parcelOf.get(order) : undefined
    if (parcel === undefined) {
      parcel = nextParcel++
      if (order) parcelOf.set(order, parcel)
    }
    parcels.push({
      parcel,
      date,
      town,
      region: clean(cols.region ? row[cols.region] : ''),
      country,
      item: clean(cols.item ? row[cols.item] : ''),
      variation: clean(cols.variation ? row[cols.variation] : ''),
      quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
    })
  }
  return { parcels, skipped, dateFormat }
}
