/**
 * Turning place names into matching keys.
 *
 * The gazetteer stores a key for every place, made in SQL by place_key() (migration 0002) from the
 * GeoNames ASCII name. placeKey() below does the same steps in TypeScript, plus folding accents first,
 * so "Küsnacht", "KUSNACHT" and "Kusnacht" all become "kusnacht". Keep the two in step: for plain
 * ASCII input they must give the same answer.
 */

const FOLD: Record<string, string> = {
  ß: 'ss', ẞ: 'ss', æ: 'ae', Æ: 'ae', œ: 'oe', Œ: 'oe', ø: 'o', Ø: 'o', ł: 'l', Ł: 'l',
  đ: 'd', Đ: 'd', ð: 'd', Ð: 'd', þ: 'th', Þ: 'th', ı: 'i', ħ: 'h', Ħ: 'h',
}
const FOLD_RE = new RegExp(`[${Object.keys(FOLD).join('')}]`, 'g')

/** The SQL place_key() steps, for text that is already ASCII. */
export function asciiKey(text: string): string {
  const t = text
    .toLowerCase()
    .replace(/['`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return (' ' + t + ' ').replace(/ saint /g, ' st ').replace(/ sainte /g, ' st ').replace(/ ste /g, ' st ').trim()
}

/** Matching key for any place name: accents folded, case and punctuation dropped, "Saint" as "St". */
export function placeKey(text: string): string {
  const ascii = text
    .replace(FOLD_RE, (c) => FOLD[c])
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’ʼ´]/g, "'")
  return asciiKey(ascii)
}

const REGION_PREFIXES = [
  'royal borough of', 'metropolitan borough of', 'city and borough of', 'city and county of', 'borough of',
  'district of', 'county of', 'city of', 'county', 'co', 'sir', 'the', 'provincie', 'province of', 'state of',
]
const REGION_SUFFIXES = [
  'city and county council', 'county council', 'county borough', 'county', 'council', 'city', 'province', 'state',
]

/**
 * Matching key for a region: the place key without the filler words people and gazetteers add,
 * so "Co. Wicklow", "County Wicklow" and "Wicklow" all become "wicklow", and "City Of Bristol" "bristol".
 */
export function regionKey(text: string): string {
  let key = placeKey(text)
  for (let changed = true; changed; ) {
    changed = false
    for (const p of REGION_PREFIXES) {
      if (key.startsWith(p + ' ') && key.length > p.length + 2) {
        key = key.slice(p.length + 1)
        changed = true
      }
    }
    for (const s of REGION_SUFFIXES) {
      if (key.endsWith(' ' + s) && key.length > s.length + 2) {
        key = key.slice(0, -(s.length + 1))
        changed = true
      }
    }
  }
  return key
}

/** Matching key for a country: the place key without a leading "the" ("The Netherlands"). */
export function countryKey(text: string): string {
  return placeKey(text).replace(/^the /, '')
}

/**
 * The names to try for one town, best first: the whole name, then each part between commas or
 * slashes, then the name with words dropped from the end ("Burley in Wharfedale Village" finds
 * "Burley in Wharfedale"). The SQL tries them in this order and stops at the first that matches.
 */
export function townVariants(town: string, max = 8): string[] {
  const out: string[] = []
  const add = (key: string) => {
    if (key.length >= 2 && !out.includes(key)) out.push(key)
  }
  add(placeKey(town))
  for (const part of town.split(/[,/;]|\s-\s|\(|\)/)) add(placeKey(part))
  const words = placeKey(town).split(' ')
  for (let n = words.length - 1; n > 0; n--) {
    const key = words.slice(0, n).join(' ')
    if (key.length >= 3) add(key)
  }
  return out.slice(0, max)
}

/** A short URL-safe form of a town name for share links: "Burton-in-Kendal" gives "burton-in-kendal". */
export function slugPart(town: string, max = 30): string {
  const s = placeKey(town).replace(/ /g, '-').slice(0, max).replace(/-+$/, '')
  return s || 'shop'
}
