/**
 * "Ask this year": a visitor's question becomes one of a fixed set of query shapes. The text model only
 * fills in the shape (which grouping, which filters, which order); it never writes SQL and never states a
 * number. The SQL is built here from whitelisted pieces, every value the model chose is a bound parameter,
 * and the answer is worded from the rows the database returned.
 */

export const GROUPS = ['none', 'parcel', 'town', 'region', 'country', 'month', 'weekday', 'day', 'kind'] as const
export const SORTS = ['parcels', 'items', 'miles', 'date'] as const
export type Group = (typeof GROUPS)[number]
export type Sort = (typeof SORTS)[number]

export interface AskSpec {
  answerable: boolean
  group: Group
  sort: Sort
  direction: 'desc' | 'asc'
  limit: number
  place: string | null
  kind: string | null
  monthFrom: number | null
  monthTo: number | null
  abroad: boolean | null
  minMiles: number | null
  maxMiles: number | null
}

/** The JSON schema the model must fill (strict structured output: every key present, nulls for "not used"). */
export const ASK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['answerable', 'group', 'sort', 'direction', 'limit', 'place', 'kind', 'monthFrom', 'monthTo', 'abroad', 'minMiles', 'maxMiles'],
  properties: {
    answerable: { type: 'boolean' },
    group: { type: 'string', enum: [...GROUPS] },
    sort: { type: 'string', enum: [...SORTS] },
    direction: { type: 'string', enum: ['desc', 'asc'] },
    limit: { type: 'integer' },
    place: { type: ['string', 'null'] },
    kind: { type: ['string', 'null'] },
    monthFrom: { type: ['integer', 'null'] },
    monthTo: { type: ['integer', 'null'] },
    abroad: { type: ['boolean', 'null'] },
    minMiles: { type: ['number', 'null'] },
    maxMiles: { type: ['number', 'null'] },
  },
} as const

export const MAX_QUESTION = 160
/** Part of the key a question is remembered by, so a change to the prompt asks the model afresh. */
export const ASK_VERSION = 3

/** Lower case, single spaces, no trailing punctuation: the key a question is remembered by. */
export function normaliseQuestion(q: string): string {
  return q.toLowerCase().replace(/\s+/g, ' ').trim().replace(/[?.!\s]+$/, '').slice(0, MAX_QUESTION)
}

const text = (v: unknown, max = 60): string | null => {
  if (typeof v !== 'string') return null
  const t = v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max)
  return t ? t : null
}
const whole = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : null

/** Whatever the model sent, made into a spec that is safe to run, or null if it is not one. */
export function cleanSpec(raw: unknown): AskSpec | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!GROUPS.includes(r.group as Group) || !SORTS.includes(r.sort as Sort)) return null
  let monthFrom = whole(r.monthFrom, 1, 12)
  let monthTo = whole(r.monthTo, 1, 12)
  if (monthFrom === null && monthTo !== null) monthFrom = monthTo
  if (monthTo === null && monthFrom !== null) monthTo = monthFrom
  const group = r.group as Group
  // A single parcel has one parcel in it, so "most" means most items.
  const sort = group === 'parcel' && r.sort === 'parcels' ? 'items' : (r.sort as Sort)
  return {
    answerable: r.answerable === true,
    group,
    sort,
    direction: r.direction === 'asc' ? 'asc' : 'desc',
    // At least five rows, so the answer comes with its neighbours and a tie shows as a tie.
    // "Where did the parcels abroad go?" wants every place, not the top five.
    limit: group === 'none' ? 1 : r.abroad === true && (group === 'country' || group === 'region' || group === 'town') ? 12 : Math.max(5, whole(r.limit, 1, 12) ?? 5),
    place: text(r.place),
    kind: text(r.kind),
    monthFrom,
    monthTo,
    abroad: typeof r.abroad === 'boolean' ? r.abroad : null,
    minMiles: whole(r.minMiles, 0, 13000),
    maxMiles: whole(r.maxMiles, 0, 13000),
  }
}

/** LIKE treats % and _ as wildcards; a place or item name should match only itself. */
const likeSafe = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`)

const LABELS: Record<Group, string> = {
  none: `'all'`,
  parcel: `coalesce(nullif(p.town, ''), nullif(p.region, ''), 'a town not given') || ', ' || p.country`,
  town: `coalesce(nullif(p.town, ''), nullif(p.region, ''), 'a town not given') || ', ' || p.country`,
  region: `CASE WHEN p.region <> '' THEN p.region ELSE p.country END`,
  country: `p.country`,
  month: `to_char(p.sale_date, 'FMMonth')`,
  weekday: `to_char(p.sale_date, 'FMDay')`,
  day: `to_char(p.sale_date, 'FMDD FMMonth')`,
  kind: `CASE WHEN p.kind <> '' THEN p.kind ELSE p.item END`,
}

const ORDER: Record<Sort, string> = {
  parcels: 'parcels',
  items: 'items',
  miles: 'miles',
  date: 'first',
}

/**
 * The SQL for a spec, with its parameters. $1 is always the year, so a question can only ever read
 * the one shop's parcels. Every other value is a parameter; the only text spliced in comes from the
 * tables above, picked by an enum.
 */
export function buildAskQuery(yearId: number, spec: AskSpec): { sql: string; params: (string | number)[] } {
  if (!Number.isSafeInteger(yearId)) throw new Error('year id must be a whole number')
  const params: (string | number)[] = [yearId]
  const bind = (v: string | number) => {
    params.push(v)
    return `$${params.length}`
  }
  const where = ['p.year_id = $1']
  if (spec.place) {
    const exact = bind(likeSafe(spec.place))
    where.push(`(p.town ILIKE ${exact} OR p.region ILIKE '%' || ${exact} || '%' OR p.country ILIKE ${exact})`)
  }
  if (spec.kind) {
    const k = bind(likeSafe(spec.kind))
    where.push(`(p.kind ILIKE ${k} OR p.item ILIKE '%' || ${k} || '%')`)
  }
  if (spec.monthFrom !== null && spec.monthTo !== null) {
    const a = bind(spec.monthFrom)
    const b = bind(spec.monthTo)
    // A range like November to February wraps round the end of the year.
    where.push(
      spec.monthFrom <= spec.monthTo
        ? `extract(month FROM p.sale_date) BETWEEN ${a} AND ${b}`
        : `(extract(month FROM p.sale_date) >= ${a} OR extract(month FROM p.sale_date) <= ${b})`,
    )
  }
  if (spec.abroad === true) where.push(`p.country <> y.home_country`)
  if (spec.abroad === false) where.push(`p.country = y.home_country`)
  if (spec.minMiles !== null) where.push(`p.miles >= ${bind(spec.minMiles)}`)
  if (spec.maxMiles !== null) where.push(`p.miles <= ${bind(spec.maxMiles)}`)
  // A parcel with no town has no distance: it can't be the nearest or the furthest.
  if (spec.sort === 'miles' && spec.minMiles === null && spec.maxMiles === null) where.push('p.miles IS NOT NULL')

  // Asked about one kind of item, a comparison by kind compares that kind's own listings.
  const labelSql = spec.group === 'kind' && spec.kind ? 'p.item' : LABELS[spec.group]
  const key = spec.group === 'parcel' ? 'p.parcel::text' : 'label'
  const order = spec.group === 'none' ? '' : `\nORDER BY ${ORDER[spec.sort]} ${spec.direction.toUpperCase()}, first\nLIMIT ${spec.limit}`
  const sql = `WITH chosen AS (
  SELECT ${labelSql} AS label,
         ${key === 'label' ? labelSql : key} AS grp,
         p.parcel, p.sale_date, p.quantity, p.miles
  FROM parcels AS p
  JOIN years AS y ON y.id = p.year_id
  WHERE ${where.join('\n    AND ')}
),
one_row_per_parcel AS (
  -- Lines that shipped together are one parcel, and its miles count once
  SELECT grp, min(label) AS label, parcel, min(sale_date) AS day, sum(quantity) AS items, max(miles) AS miles
  FROM chosen
  GROUP BY grp, parcel
)
SELECT min(label) AS label, count(*)::int AS parcels, sum(items)::int AS items,
       coalesce(round(sum(miles)), 0)::int AS miles, to_char(min(day), 'YYYY-MM-DD') AS first,
       -- Which parcels to light up on the chart
       array_agg(parcel ORDER BY day) AS parcel_ids
FROM one_row_per_parcel
GROUP BY grp${order}`
  return { sql, params }
}

export interface AskRow {
  label: string
  parcels: number
  items: number
  miles: number
  first: string
  ids?: number[]
}

/** The parcels the answer is about: the top row, and any row level with it. */
export function litParcels(spec: AskSpec, rows: AskRow[]): number[] {
  if (!rows.length) return []
  const count = (r: AskRow) => (spec.sort === 'items' ? r.items : spec.sort === 'miles' ? r.miles : r.parcels)
  const top = rows[0]
  if (spec.group === 'none' || spec.group === 'parcel' || spec.sort === 'date') return top.ids ?? []
  // A question about the places abroad is about all of them, so every row's parcels light up.
  if (spec.abroad === true) return rows.flatMap((r) => r.ids ?? [])
  return rows.filter((r) => count(r) === count(top)).flatMap((r) => r.ids ?? [])
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const n = (v: number) => v.toLocaleString('en-GB')
const clipLabel = (t: string, max = 60) => (t.length <= max ? t : `${t.slice(0, t.lastIndexOf(' ', max) > 20 ? t.lastIndexOf(' ', max) : max).replace(/[\s,;:.-]+$/, '')}...`)
const longDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return y && m && d ? `${d} ${MONTHS[m - 1]}` : iso
}
const plural = (v: number, one: string, many = `${one}s`) => `${n(v)} ${v === 1 ? one : many}`

/** The filters in words: "curtain poles to London in December". */
export function describeFilters(spec: AskSpec): string {
  const parts: string[] = []
  if (spec.kind) parts.push(`with ${/s$/i.test(spec.kind) ? spec.kind : `${spec.kind}s`}`)
  if (spec.place) parts.push(`to ${spec.place}`)
  if (spec.abroad === true && !spec.place) parts.push('abroad')
  if (spec.abroad === false && !spec.place) parts.push('at home')
  if (spec.monthFrom !== null && spec.monthTo !== null) {
    parts.push(
      spec.monthFrom === spec.monthTo
        ? `in ${MONTHS[spec.monthFrom - 1]}`
        : `from ${MONTHS[spec.monthFrom - 1]} to ${MONTHS[spec.monthTo - 1]}`,
    )
  }
  if (spec.minMiles !== null && spec.maxMiles !== null) parts.push(`between ${n(spec.minMiles)} and ${n(spec.maxMiles)} miles away`)
  else if (spec.minMiles !== null) parts.push(`over ${n(spec.minMiles)} miles away`)
  else if (spec.maxMiles !== null) parts.push(`under ${n(spec.maxMiles)} miles away`)
  return parts.join(' ')
}

/** One plain sentence from the rows. Every number in it is one the database returned. */
export function answerFrom(spec: AskSpec, rows: AskRow[]): string {
  const filters = describeFilters(spec)
  if (!rows.length || (spec.group === 'none' && !rows[0].parcels)) return `None. No parcels ${filters || 'at all'} this year.`
  if (spec.group === 'none') {
    const r = rows[0]
    return `${filters ? `Parcels ${filters}` : 'All the parcels'}: ${plural(r.parcels, 'parcel')}, ${plural(r.items, 'item')}, ${n(r.miles)} miles as the crow flies.`
  }
  const of = filters ? `Of the parcels ${filters}, ` : ''
  const cap = (t: string) => (of ? t : t.charAt(0).toUpperCase() + t.slice(1))
  const top = { ...rows[0], label: clipLabel(rows[0].label) }
  const most = spec.direction === 'asc'
  if (spec.group === 'parcel') {
    const which =
      spec.sort === 'miles' ? (most ? 'nearest' : 'furthest')
      : spec.sort === 'date' ? (most ? 'first' : 'latest')
      : most ? `smallest` : 'biggest'
    const extra = spec.sort === 'miles' ? (top.miles < 1 ? ', under a mile away' : `: ${plural(top.miles, 'mile')}`) : spec.sort === 'items' ? `, with ${plural(top.items, 'item')}` : ''
    return `${of}${cap(`the ${which} parcel`)} went to ${top.label}, on ${longDate(top.first)}${extra}.`
  }
  if (spec.sort === 'date') {
    return `${of}${cap(top.label)} came ${most ? 'first' : 'last'}, on ${longDate(top.first)}.`
  }
  const count = (r: AskRow) => (spec.sort === 'items' ? r.items : spec.sort === 'miles' ? r.miles : r.parcels)
  const shown = n(count(top))
  const level = rows.slice(1).filter((r) => count(r) === count(top)).map((r) => clipLabel(r.label))
  const tie = level.length ? `, level with ${level.slice(0, 3).join(' and ')}${level.length > 3 ? ' and more' : ''}` : ''
  // The rows after the leader, so a list question gets its list: all of them for the places abroad, else up to four.
  const rest = rows.slice(1 + level.length)
  const next = spec.abroad === true ? rest : rest.slice(0, 4)
  const each = (r: AskRow) => `${clipLabel(r.label)} (${n(count(r))}${spec.sort === 'miles' ? ' miles' : ''})`
  const listed = next.length
    ? ` Next: ${next.length === 1 ? each(next[0]) : `${next.slice(0, -1).map(each).join(', ')} and ${each(next[next.length - 1])}`}${rest.length > next.length ? ', and more' : ''}.`
    : ''
  // "Where did the parcels abroad go?" is answered as places, not as a ranking.
  if (spec.abroad === true && !most && spec.sort === 'parcels' && (spec.group === 'country' || spec.group === 'region' || spec.group === 'town')) {
    const all = rows.map((r) => `${clipLabel(r.label)} (${n(r.parcels)})`)
    return `The ${plural(rows.reduce((t, r) => t + r.parcels, 0), 'parcel')} abroad went to ${all.length === 1 ? all[0] : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`}.`
  }
  return `${of}${cap(top.label)} had the ${most ? 'fewest' : 'most'} ${spec.sort}: ${shown}${tie}.${listed}`
}

export const UNANSWERABLE =
  'Shop Year only knows the date, town, county, country, item and quantity of each parcel, so it cannot answer that one. Try asking about places, months, items or miles.'

/** What the model is told: the shapes it may pick, and the names that are really in this year. */
export function buildAskPrompt(input: {
  question: string
  home: { town: string; country: string }
  year: number
  countries: string[]
  regions: string[]
  towns: string[]
  kinds: string[]
}): { instructions: string; input: string } {
  const instructions = `You turn a shop owner's question about their year of posted parcels into a query shape. You never answer the question yourself and never write SQL.

Each parcel has: a sale date, a town, a county or region, a country, the items in it (with a short kind name such as "curtain pole") and how many, and the miles as the crow flies from the shop's home town.

Fill in every field:
- answerable: false if the question needs anything else (prices, money, buyers, reviews, postage costs, other shops, other years) or is not a question about these parcels. Then fill the other fields with group "none", sort "parcels", direction "desc", limit 1 and nulls.
- group: "none" for one total ("how many", "how far in all"); "parcel" to list single parcels (for "furthest", "biggest", "first"); "town", "region", "country", "month", "weekday", "day" or "kind" to compare those. "What did I send" or "what sold" means "kind".
- sort: what "most" or "first" means: "parcels", "items", "miles" or "date". direction: "desc" for most, furthest, latest; "asc" for fewest, nearest, first.
- limit: how many rows to show, 1 to 12. Use 1 when the question asks for a single answer, about 5 when it asks for a list.
- place: a town, county, region or country named in the question, spelled exactly as in the lists below where it appears there, otherwise as asked. null if none.
- kind: a kind of item named in the question, using the kind names below where one fits. null if none.
- monthFrom and monthTo: months 1 to 12 when the question names a month, season or part of the year (summer is 6 to 8, winter is 12 to 2, Christmas is 11 to 12; "before" a time runs from 1, "after" a time runs to 12). Both null if none.
- abroad: true when the question says abroad, overseas or international without naming a place; false when it says at home or in ${input.home.country} without naming a place; otherwise null.
- minMiles and maxMiles: distance limits in miles if the question gives one, else null.

Reply with the JSON object only.`
  const list = (xs: string[], max: number) => (xs.length ? xs.slice(0, max).join('; ') : '(none)')
  const prompt = `The shop is in ${input.home.town}, ${input.home.country}. The year is ${input.year}.
Countries in this year: ${list(input.countries, 80)}
Counties and regions: ${list(input.regions, 120)}
Towns: ${list(input.towns, 200)}
Kinds of item: ${list(input.kinds, 40)}

Question: ${input.question}`
  return { instructions, input: prompt }
}
