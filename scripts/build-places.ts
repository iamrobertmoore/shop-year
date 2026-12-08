/**
 * Writes the gazetteer migrations (netlify/database/migrations/0010_places_data_*.sql) from the
 * GeoNames dumps. Place data: GeoNames (https://www.geonames.org), CC BY 4.0.
 *
 *   node scripts/build-places.ts <folder with cities500.txt, GB/GB.txt, NL/NL.txt, admin2Codes.txt> [leave-out.txt]
 *
 * leave-out.txt (optional, kept outside the repo): one word per line; any place whose name contains
 * one of them is left out, for words the repo's pre-commit check does not allow in committed files.
 *
 * Download from https://download.geonames.org/export/dump/: cities500.zip, GB.zip, NL.zip, admin2Codes.txt.
 * The output is committed, so a deploy loads the gazetteer with no manual step.
 */
import { readFileSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { countryKey, placeKey, regionKey } from '../netlify/lib/normalise.ts'

const raw = process.argv[2]
if (!raw) throw new Error('Usage: node scripts/build-places.ts <geonames folder> [leave-out.txt]')
const leaveOut = (process.argv[3] ? readFileSync(process.argv[3], 'utf8').split('\n') : [])
  .map((w) => w.trim().toLowerCase())
  .filter(Boolean)
const allowed = (text: string) => !leaveOut.some((w) => text.toLowerCase().includes(w))
const OUT = join(import.meta.dirname, '..', 'netlify', 'database', 'migrations')
const MAX_FILE_BYTES = 2_900_000
const ALIAS_MIN_POPULATION = 15_000
/** Countries whose second-level codes people write (IT provinces such as "FI") or that we name. */
const KEEP_A2 = new Set(['GB', 'US', 'IE', 'IT'])
const SKIP_CODES = new Set(['PPLH', 'PPLQ', 'PPLW', 'PPLCH'])
const LATIN = /^[\p{Script=Latin}\p{M}\s'’\-.,()]+$/u

interface Place { id: number; cc: string; name: string; ascii: string; a1: string; a2: string; lat: number; lng: number; pop: number; alt: string }

// ---------- places ----------
const places = new Map<number, Place>()
function load(file: string, populatedOnly: boolean) {
  for (const line of readFileSync(join(raw, file), 'utf8').split('\n')) {
    if (!line) continue
    const f = line.split('\t')
    if (populatedOnly && (f[6] !== 'P' || SKIP_CODES.has(f[7]))) continue
    const id = Number(f[0])
    if (places.has(id) || !allowed(f[1]) || !allowed(f[2])) continue
    places.set(id, {
      id, cc: f[8], name: f[1], ascii: f[2] || f[1], a1: f[10] ?? '', a2: KEEP_A2.has(f[8]) ? (f[11] ?? '') : '',
      lat: Number(f[4]), lng: Number(f[5]), pop: Number(f[14] || 0), alt: f[3] ?? '',
    })
  }
}
load('cities500.txt', false)
load('GB/GB.txt', true)
load('NL/NL.txt', true)

const clean = (s: string) => s.replace(/[\t\n\r]/g, ' ').trim()
const num = (n: number) => String(Number(n.toFixed(4)))
const sorted = [...places.values()].sort((a, b) => a.cc.localeCompare(b.cc) || a.id - b.id)
const placeRows = sorted.map((p) =>
  [p.id, p.cc, clean(p.name), p.ascii === p.name ? '' : clean(p.ascii), p.a1, p.a2, num(p.lat), num(p.lng), p.pop || ''].join('\t'),
)

// ---------- other names for bigger towns ----------
const aliasRows: string[] = []
for (const p of sorted) {
  if (p.pop < ALIAS_MIN_POPULATION || !p.alt) continue
  const keys = new Set([placeKey(p.ascii)])
  for (const a of p.alt.split(',')) {
    if (!LATIN.test(a)) continue
    const k = placeKey(a)
    if (k.length < 2 || keys.has(k) || !allowed(k)) continue
    keys.add(k)
    aliasRows.push([p.id, p.cc, k].join('\t'))
  }
}

// ---------- countries ----------
const codes = new Set(sorted.map((p) => p.cc))
const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' })
const EXTRA: Record<string, string[]> = {
  GB: ['UK', 'U.K.', 'Great Britain', 'Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland', 'United Kingdom of Great Britain and Northern Ireland'],
  US: ['USA', 'U.S.A.', 'US', 'U.S.', 'United States of America', 'America'],
  NL: ['Holland', 'Nederland'], DE: ['Deutschland'], IE: ['Republic of Ireland', 'Eire', 'Éire'],
  CH: ['Schweiz', 'Suisse', 'Svizzera'], AT: ['Österreich'], ES: ['España'], IT: ['Italia'], BE: ['Belgie', 'Belgique'],
  CZ: ['Czech Republic'], TR: ['Turkey'], RU: ['Russian Federation'], VN: ['Viet Nam'], KR: ['Korea', 'Republic of Korea'],
  HK: ['Hong Kong'], MO: ['Macau', 'Macao'], MM: ['Myanmar', 'Burma'], CD: ['Democratic Republic of the Congo', 'DR Congo'],
  CG: ['Republic of the Congo', 'Congo'], CI: ['Ivory Coast'], CV: ['Cape Verde'], PS: ['Palestine'], MK: ['Macedonia'],
  SZ: ['Swaziland'], VA: ['Vatican', 'Holy See'], AE: ['UAE'], DK: ['Danmark'], SE: ['Sverige'], NO: ['Norge'],
  PL: ['Polska'], PT: ['Portugal'], FR: ['France'], GR: ['Hellas'],
}
const countryRows = new Map<string, string>()
for (const cc of [...codes].sort()) {
  const name = names.of(cc)
  if (!name) continue
  for (const n of [name, cc, ...(EXTRA[cc] ?? [])]) {
    const k = countryKey(n)
    if (k && !countryRows.has(k)) countryRows.set(k, [k, cc, clean(name)].join('\t'))
  }
}

// ---------- regions ----------
const regionRows = new Map<string, string>()
function region(cc: string, a1: string, a2: string, name: string, ...also: string[]) {
  for (const n of [name, ...also]) {
    const k = regionKey(n)
    if (!k) continue
    const id = [cc, k, a1, a2].join('|')
    if (!regionRows.has(id)) regionRows.set(id, [cc, a1, a2, k, clean(name)].join('\t'))
  }
}
// First-level regions people write. GeoNames codes; US codes are the postal codes.
const US: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
}
for (const [code, name] of Object.entries(US)) region('US', code, '', name, code)
region('US', 'DC', '', 'District of Columbia', 'Washington DC', 'Washington D.C.')
for (const [code, name] of Object.entries({ ENG: 'England', SCT: 'Scotland', WLS: 'Wales', NIR: 'Northern Ireland' })) region('GB', code, '', name)
region('GB', 'WLS', '', 'Wales', 'Cymru')
region('GB', 'SCT', '', 'Scotland', 'Alba')
for (const [code, name] of Object.entries({ C: 'Connacht', L: 'Leinster', M: 'Munster', U: 'Ulster' })) region('IE', code, '', name)
const CA: Record<string, [string, string]> = {
  '01': ['Alberta', 'AB'], '02': ['British Columbia', 'BC'], '03': ['Manitoba', 'MB'], '04': ['New Brunswick', 'NB'],
  '05': ['Newfoundland and Labrador', 'NL'], '07': ['Nova Scotia', 'NS'], '08': ['Ontario', 'ON'], '09': ['Prince Edward Island', 'PE'],
  '10': ['Quebec', 'QC'], '11': ['Saskatchewan', 'SK'], '12': ['Yukon', 'YT'], '13': ['Northwest Territories', 'NT'], '14': ['Nunavut', 'NU'],
}
for (const [code, [name, abbr]] of Object.entries(CA)) region('CA', code, '', name, abbr)
const AU: Record<string, [string, string]> = {
  '01': ['Australian Capital Territory', 'ACT'], '02': ['New South Wales', 'NSW'], '03': ['Northern Territory', 'NT'],
  '04': ['Queensland', 'QLD'], '05': ['South Australia', 'SA'], '06': ['Tasmania', 'TAS'], '07': ['Victoria', 'VIC'], '08': ['Western Australia', 'WA'],
}
for (const [code, [name, abbr]] of Object.entries(AU)) region('AU', code, '', name, abbr)
const DE: Record<string, string[]> = {
  '01': ['Baden-Württemberg', 'BW'], '02': ['Bavaria', 'Bayern', 'BY'], '03': ['Bremen', 'HB'], '04': ['Hamburg', 'HH'],
  '05': ['Hesse', 'Hessen', 'HE'], '06': ['Lower Saxony', 'Niedersachsen', 'NI'], '07': ['North Rhine-Westphalia', 'Nordrhein-Westfalen', 'NRW'],
  '08': ['Rhineland-Palatinate', 'Rheinland-Pfalz', 'RP'], '09': ['Saarland', 'SL'], '10': ['Schleswig-Holstein', 'SH'],
  '11': ['Brandenburg', 'BB'], '12': ['Saxony', 'Sachsen', 'SN'], '13': ['Mecklenburg-Vorpommern', 'MV'],
  '14': ['Saxony-Anhalt', 'Sachsen-Anhalt', 'ST'], '15': ['Thuringia', 'Thüringen', 'TH'], '16': ['Berlin', 'BE'],
}
for (const [code, [name, ...also]] of Object.entries(DE)) region('DE', code, '', name, ...also)
const NL: Record<string, string[]> = {
  '01': ['Drenthe'], '02': ['Friesland', 'Fryslân'], '03': ['Gelderland'], '04': ['Groningen'], '05': ['Limburg'],
  '06': ['North Brabant', 'Noord-Brabant', 'Brabant'], '07': ['North Holland', 'Noord-Holland'], '09': ['Utrecht'],
  '10': ['Zeeland'], '11': ['South Holland', 'Zuid-Holland'], '15': ['Overijssel'], '16': ['Flevoland'],
}
for (const [code, [name, ...also]] of Object.entries(NL)) region('NL', code, '', name, ...also)

// Second-level regions for GB, US and IE, from admin2Codes.txt.
const admin2 = new Map<string, { cc: string; a1: string; a2: string; name: string }>()
for (const line of readFileSync(join(raw, 'admin2Codes.txt'), 'utf8').split('\n')) {
  if (!line) continue
  const [code, name, ascii] = line.split('\t')
  const [cc, a1, a2] = code.split('.')
  if (!['GB', 'US', 'IE'].includes(cc)) continue
  admin2.set(code, { cc, a1, a2, name })
  region(cc, a1, a2, name, ascii)
}
// Irish counties GeoNames names in Irish, and county names in common use.
const IE_NAMES: Record<string, string[]> = {
  'IE.L.23': ['Offaly'], 'IE.L.18': ['Longford'], 'IE.U.02': ['Cavan'], 'IE.L.33': ['Dublin'], 'IE.L.35': ['Dublin'],
  'IE.L.34': ['Dublin'], 'IE.L.39': ['Dublin'], 'IE.M.04': ['Cork'], 'IE.M.32': ['Cork'], 'IE.C.10': ['Galway'], 'IE.C.36': ['Galway'],
  'IE.M.42': ['Limerick'], 'IE.M.26': ['Tipperary'],
}
for (const [code, also] of Object.entries(IE_NAMES)) {
  const r = admin2.get(code)
  if (r) region(r.cc, r.a1, r.a2, r.name, ...also)
}
// UK counties as people write them (ceremonial, historic and short forms), mapped onto the
// GeoNames second-level areas that make them up.
const GB_COUNTIES: Record<string, string[]> = {
  'West Yorkshire': ['City and Borough of Leeds', 'Bradford', 'Kirklees', 'Calderdale', 'City and Borough of Wakefield'],
  'South Yorkshire': ['Barnsley', 'Doncaster', 'Rotherham', 'Sheffield'],
  'Yorkshire': ['North Yorkshire', 'East Riding of Yorkshire', 'City of York', 'City and Borough of Leeds', 'Bradford', 'Kirklees', 'Calderdale', 'City and Borough of Wakefield', 'Barnsley', 'Doncaster', 'Rotherham', 'Sheffield', 'City of Kingston upon Hull'],
  'Greater Manchester': ['Borough of Bolton', 'Borough of Bury', 'Manchester', 'Borough of Oldham', 'Borough of Rochdale', 'City and Borough of Salford', 'Borough of Stockport', 'Borough of Tameside', 'Trafford', 'Borough of Wigan'],
  'Merseyside': ['Knowsley', 'Liverpool', 'Sefton', 'St. Helens', 'Metropolitan Borough of Wirral'],
  'Tyne and Wear': ['Gateshead', 'Newcastle upon Tyne', 'North Tyneside', 'South Tyneside', 'Sunderland'],
  'West Midlands': ['City and Borough of Birmingham', 'Coventry', 'Dudley', 'Sandwell', 'Solihull', 'Walsall', 'Wolverhampton'],
  'Berkshire': ['Bracknell Forest', 'Reading', 'Slough', 'West Berkshire', 'Royal Borough of Windsor and Maidenhead', 'Wokingham'],
  'Northamptonshire': ['North Northamptonshire', 'West Northamptonshire'],
  'Bedfordshire': ['Bedford', 'Central Bedfordshire', 'Luton'],
  'Cheshire': ['Cheshire East', 'Cheshire West and Chester', 'Borough of Halton', 'Warrington'],
  'Middlesex': ['Greater London'], 'Surrey': ['Surrey', 'Greater London'], 'Kent': ['Kent', 'Medway'],
  'Avon': ['City of Bristol', 'Bath and North East Somerset', 'North Somerset', 'South Gloucestershire'],
  'Somerset': ['Somerset', 'Bath and North East Somerset', 'North Somerset'],
  'Gloucestershire': ['Gloucestershire', 'South Gloucestershire'],
  'Cleveland': ['Hartlepool', 'Middlesbrough', 'Redcar and Cleveland', 'Stockton-on-Tees'],
  'Durham': ['County Durham', 'Darlington', 'Hartlepool', 'Stockton-on-Tees'],
  'Humberside': ['East Riding of Yorkshire', 'City of Kingston upon Hull', 'North Lincolnshire', 'North East Lincolnshire'],
  'Lincolnshire': ['Lincolnshire', 'North Lincolnshire', 'North East Lincolnshire'],
  'Lancashire': ['Lancashire', 'Blackburn with Darwen', 'Blackpool'],
  'Dorset': ['Dorset', 'Bournemouth, Christchurch and Poole Council'],
  'Hampshire': ['Hampshire', 'Southampton', 'Portsmouth'],
  'Devon': ['Devon', 'Plymouth', 'Borough of Torbay'],
  'Essex': ['Essex', 'Borough of Thurrock', 'Southend-on-Sea'],
  'Buckinghamshire': ['Buckinghamshire', 'Milton Keynes'],
  'Cambridgeshire': ['Cambridgeshire', 'Peterborough'],
  'Derbyshire': ['Derbyshire', 'Derby'], 'Leicestershire': ['Leicestershire', 'City of Leicester'],
  'Nottinghamshire': ['Nottinghamshire', 'Nottingham'], 'Staffordshire': ['Staffordshire', 'Stoke-on-Trent'],
  'Shropshire': ['Shropshire', 'Telford and Wrekin'], 'Wiltshire': ['Wiltshire', 'Borough of Swindon'],
  'East Sussex': ['East Sussex', 'Brighton and Hove'], 'Sussex': ['East Sussex', 'West Sussex', 'Brighton and Hove'],
  'Cumberland': ['Cumbria'], 'Westmorland': ['Cumbria'], 'Rutland': ['District of Rutland'],
  'Northumbria': ['Northumberland'], 'Hull': ['City of Kingston upon Hull'],
  'Glamorgan': ['Cardiff', 'Vale of Glamorgan', 'City and County of Swansea', 'Neath Port Talbot', 'Bridgend county borough', 'Rhondda Cynon Taf', 'Merthyr Tydfil County Borough', 'Caerphilly County Borough'],
  'South Glamorgan': ['Cardiff', 'Vale of Glamorgan'], 'West Glamorgan': ['City and County of Swansea', 'Neath Port Talbot'],
  'Mid Glamorgan': ['Bridgend county borough', 'Rhondda Cynon Taf', 'Merthyr Tydfil County Borough', 'Caerphilly County Borough'],
  'Gwent': ['Blaenau Gwent', 'Caerphilly County Borough', 'Monmouthshire', 'Newport', 'Torfaen County Borough'],
  'Dyfed': ['Carmarthenshire', 'County of Ceredigion', 'Pembrokeshire'], 'Clwyd': ['Conwy', 'Denbighshire', 'County of Flintshire', 'Wrexham'],
  'Lanarkshire': ['North Lanarkshire', 'South Lanarkshire', 'Glasgow City'], 'Ayrshire': ['East Ayrshire', 'North Ayrshire', 'South Ayrshire'],
  'Dunbartonshire': ['East Dunbartonshire', 'West Dunbartonshire'], 'Edinburgh': ['City of Edinburgh'], 'Glasgow': ['Glasgow City'],
  'Lothian': ['City of Edinburgh', 'East Lothian', 'Midlothian', 'West Lothian'], 'Borders': ['The Scottish Borders'],
  'Western Isles': ['Eilean Siar'], 'Isle of Anglesey': ['Anglesey'],
  'Antrim': ['Antrim and Newtownabbey', 'Mid and East Antrim', 'Causeway Coast and Glens', 'City of Belfast', 'Lisburn and Castlereagh'],
  'Down': ['Ards and North Down', 'Newry Mourne and Down', 'Lisburn and Castlereagh'], 'Armagh': ['Armagh City Banbridge and Craigavon'],
  'Fermanagh': ['Fermanagh and Omagh'], 'Tyrone': ['Fermanagh and Omagh', 'Mid Ulster', 'Derry City and Strabane'],
  'Londonderry': ['Derry City and Strabane', 'Causeway Coast and Glens'], 'Belfast': ['City of Belfast'],
}
const SHORT: Record<string, string> = {
  Northants: 'Northamptonshire', Glos: 'Gloucestershire', Hants: 'Hampshire', Yorks: 'Yorkshire', Herts: 'Hertfordshire',
  Beds: 'Bedfordshire', Bucks: 'Buckinghamshire', Berks: 'Berkshire', Oxon: 'Oxfordshire', Wilts: 'Wiltshire',
  Lancs: 'Lancashire', Notts: 'Nottinghamshire', Leics: 'Leicestershire', Worcs: 'Worcestershire', Cambs: 'Cambridgeshire',
  Staffs: 'Staffordshire', Derbys: 'Derbyshire', Shrops: 'Shropshire', Lincs: 'Lincolnshire', Warks: 'Warwickshire',
  Northd: 'Northumberland', Cumb: 'Cumbria', 'Co Durham': 'Durham',
}
const gbByName = new Map([...admin2.values()].filter((r) => r.cc === 'GB').map((r) => [r.name, r]))
const counties = new Map<string, string[]>(Object.entries(GB_COUNTIES))
for (const [short, full] of Object.entries(SHORT)) counties.set(short, counties.get(full) ?? [gbByName.has(full) ? full : ''])
for (const [county, parts] of counties) {
  for (const part of parts) {
    const r = gbByName.get(part)
    if (!r) {
      if (part) throw new Error(`No GB admin2 area named ${part}`)
      continue
    }
    region('GB', r.a1, r.a2, r.name, county)
  }
}
// Fill in short forms whose county is a single area named like the county ("Glos").
for (const [short, full] of Object.entries(SHORT)) {
  const r = gbByName.get(full)
  if (r) region('GB', r.a1, r.a2, r.name, short)
}

// ---------- write ----------
for (const f of readdirSync(OUT)) if (/^0010_places_data_\d+\.sql$/.test(f) || /^001\d_places_data_\d+\.sql$/.test(f)) unlinkSync(join(OUT, f))

const header = (n: number, total: number) =>
  `-- Gazetteer data, part ${n} of ${total}. Written by scripts/build-places.ts; do not edit by hand.\n` +
  `-- Place data: GeoNames (https://www.geonames.org), CC BY 4.0.\n` +
  `-- Each block is tab-separated rows inside a $rows$ string, split and inserted by SQL.\n` +
  `-- ON CONFLICT DO NOTHING makes every block safe to run twice.\n\n`

function block(table: string, columns: string, select: string, rows: string[], conflict: string) {
  for (const r of rows) if (r.includes('$rows$')) throw new Error('row contains the block marker')
  return `INSERT INTO ${table} (${columns})\nSELECT ${select}\nFROM string_to_table($rows$\n${rows.join('\n')}\n$rows$, E'\\n') AS line,\n     string_to_array(line, E'\\t') AS f\nWHERE line <> ''\n${conflict};\n\n`
}
const placeBlock = (rows: string[]) => block(
  'places', 'id, cc, name, ascii_name, a1, a2, lat, lng, population',
  "f[1]::int, f[2], f[3], nullif(f[4], ''), f[5], f[6], f[7]::float8, f[8]::float8, coalesce(nullif(f[9], '')::int, 0)",
  rows, 'ON CONFLICT (id) DO NOTHING')
const aliasBlock = (rows: string[]) => block(
  'place_aliases', 'place_id, cc, key', 'f[1]::int, f[2], f[3]', rows, 'ON CONFLICT DO NOTHING')

// Countries and regions go first; places fill files up to the size limit; other names go last.
const files: string[] = []
let current = block('countries', 'key, cc, name', 'f[1], f[2], f[3]', [...countryRows.values()], 'ON CONFLICT DO NOTHING') +
  block('regions', 'cc, a1, a2, key, name', 'f[1], f[2], f[3], f[4], f[5]', [...regionRows.values()], 'ON CONFLICT DO NOTHING')

function addRows(rows: string[], make: (rows: string[]) => string) {
  let pending: string[] = []
  let pendingBytes = 0
  const flush = (force: boolean) => {
    if (pending.length) current += make(pending)
    pending = []
    pendingBytes = 0
    if (force) {
      files.push(current)
      current = ''
    }
  }
  for (const r of rows) {
    const bytes = Buffer.byteLength(r) + 1
    if (Buffer.byteLength(current) + pendingBytes + bytes > MAX_FILE_BYTES - 1000) flush(true)
    pending.push(r)
    pendingBytes += bytes
  }
  flush(false)
}
addRows(placeRows, placeBlock)
addRows(aliasRows, aliasBlock)
current += 'ANALYZE countries;\nANALYZE regions;\nANALYZE places;\nANALYZE place_aliases;\n'
files.push(current)

files.forEach((body, i) => {
  const name = `${String(10 + i).padStart(4, '0')}_places_data_${i + 1}.sql`
  writeFileSync(join(OUT, name), header(i + 1, files.length) + body)
  console.log(name, (Buffer.byteLength(body) / 1e6).toFixed(2), 'MB')
})
console.log({ places: placeRows.length, aliases: aliasRows.length, countries: countryRows.size, regions: regionRows.size })
