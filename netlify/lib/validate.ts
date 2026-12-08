/**
 * Checking an upload before anything touches the database.
 *
 * Only the fields in the contract survive: anything else the browser sends (a buyer's name, a
 * street, an order number) is dropped here and never stored. Errors are plain English sentences.
 */
import { slugPart } from './normalise.ts'

export const LIMITS = {
  bodyBytes: 1_000_000,
  lines: 3_000,
  shopName: 60,
  shopUrl: 200,
  town: 80,
  region: 80,
  country: 60,
  item: 200,
  variation: 200,
  quantity: 1_000,
  parcel: 100_000,
} as const

export interface UploadLine {
  parcel: number
  date: string
  town: string
  region: string
  country: string
  item: string
  variation: string
  quantity: number
}

export interface Upload {
  shop: { name: string; url: string }
  home: { town: string; region: string; country: string }
  lines: UploadLine[]
}

export type Checked<T> = { ok: true; value: T } | { ok: false; status: 400 | 413; error: string }

class Invalid extends Error {
  constructor(message: string, readonly status: 400 | 413 = 400) {
    super(message)
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Plain text: control characters removed, runs of spaces collapsed, ends trimmed. */
export function cleanText(v: unknown): string {
  if (v === undefined || v === null) return ''
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v)
  if (typeof v !== 'string') throw new Invalid('Every name and title must be text.')
  return v.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim()
}

function capped(v: unknown, max: number, what: string): string {
  const s = cleanText(v)
  if (s.length > max) throw new Invalid(`${what} is longer than ${max} characters.`)
  return s
}

const truncated = (v: unknown, max: number) => cleanText(v).slice(0, max).trim()

function wholeNumber(v: unknown, min: number, max: number, what: string): number {
  const n = typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : v
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
    throw new Invalid(`${what} must be a whole number from ${min} to ${max.toLocaleString('en-GB')}.`)
  }
  return n
}

/** A calendar date written YYYY-MM-DD, between 2000 and 2100. */
export function isDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (y < 2000 || y > 2100) return false
  const t = new Date(Date.UTC(y, mo - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d
}

function shopUrl(v: unknown): string {
  const s = capped(v, LIMITS.shopUrl, 'The shop link')
  if (!s) return ''
  let url: URL
  try {
    url = new URL(s)
  } catch {
    throw new Invalid('The shop link is not a web address. It should start with https://')
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Invalid('The shop link should start with https://')
  return url.toString()
}

function line(v: unknown, i: number): UploadLine {
  const at = `Line ${i + 1}`
  if (!isObject(v)) throw new Invalid(`${at} is not an order line.`)
  const date = cleanText(v.date)
  if (!isDate(date)) throw new Invalid(`${at} has no sale date we can read. Dates should look like 2026-01-08.`)
  return {
    parcel: wholeNumber(v.parcel, 1, LIMITS.parcel, `${at}: the parcel number`),
    date,
    town: capped(v.town, LIMITS.town, `${at}: the town`),
    region: capped(v.region, LIMITS.region, `${at}: the region`),
    country: capped(v.country, LIMITS.country, `${at}: the country`),
    item: truncated(v.item, LIMITS.item),
    variation: truncated(v.variation, LIMITS.variation),
    quantity: wholeNumber(v.quantity ?? 1, 1, LIMITS.quantity, `${at}: the quantity`),
  }
}

/** Checks a parsed upload body and keeps only the whitelisted fields. */
export function validateUpload(body: unknown): Checked<Upload> {
  try {
    if (!isObject(body)) throw new Invalid('The upload should be a JSON object with shop, home and lines.')
    const shop = isObject(body.shop) ? body.shop : {}
    const home = isObject(body.home) ? body.home : null
    if (!home) throw new Invalid('Tell us where you post from: the home town and country are missing.')
    const value: Upload = {
      shop: { name: capped(shop.name, LIMITS.shopName, 'The shop name'), url: shopUrl(shop.url) },
      home: {
        town: capped(home.town, LIMITS.town, 'Your home town'),
        region: capped(home.region, LIMITS.region, 'Your home region'),
        country: capped(home.country, LIMITS.country, 'Your home country'),
      },
      lines: [],
    }
    if (!value.home.town || !value.home.country) throw new Invalid('Tell us where you post from: the home town and country are missing.')
    if (!Array.isArray(body.lines) || body.lines.length === 0) throw new Invalid('There are no order lines in this upload.')
    if (body.lines.length > LIMITS.lines) {
      throw new Invalid(`That is ${body.lines.length.toLocaleString('en-GB')} lines. One year can hold up to ${LIMITS.lines.toLocaleString('en-GB')}.`, 413)
    }
    value.lines = body.lines.map(line)
    return { ok: true, value }
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, status: e.status, error: e.message }
    throw e
  }
}

const SLUG_LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789'

/** Four random letters and digits (no 0, 1, l or o, which are easy to misread). */
export function randomId(length = 4, random: (n: number) => number = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n): string {
  let s = ''
  for (let i = 0; i < length; i++) s += SLUG_LETTERS[random(SLUG_LETTERS.length)]
  return s
}

/** A share link name: a short random id and the home town, such as "k3v9-whitstable". */
export const makeSlug = (homeTown: string, id = randomId()) => `${id}-${slugPart(homeTown)}`

export const isSlug = (s: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s) && s.length <= 64
