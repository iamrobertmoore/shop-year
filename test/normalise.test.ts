import { describe, expect, it } from 'vitest'
import { asciiKey, countryKey, placeKey, regionKey, slugPart, townVariants } from '../netlify/lib/normalise'

describe('placeKey', () => {
  it('folds accents, case and punctuation', () => {
    expect(placeKey('Küsnacht')).toBe('kusnacht')
    expect(placeKey('  KENDAL ')).toBe('kendal')
    expect(placeKey('Burton-in-Kendal')).toBe('burton in kendal')
    expect(placeKey('Łódź')).toBe('lodz')
    expect(placeKey('Straße')).toBe('strasse')
  })

  it('drops apostrophes, so both spellings of a name meet', () => {
    expect(placeKey("King's Lynn")).toBe('kings lynn')
    expect(placeKey('King’s Lynn')).toBe('kings lynn')
    expect(placeKey("'s-Hertogenbosch")).toBe('s hertogenbosch')
  })

  it('writes Saint as St and & as and', () => {
    expect(placeKey('Saint Ives')).toBe('st ives')
    expect(placeKey('St. Ives')).toBe('st ives')
    expect(placeKey('Sainte-Maxime')).toBe('st maxime')
    expect(placeKey('Saintfield')).toBe('saintfield')
    expect(placeKey('Bath & Wells')).toBe('bath and wells')
  })

  it('gives the same answer as the SQL place_key steps for plain ASCII', () => {
    for (const s of ['Richmond upon Thames', "St. Mary's Bay", 'Newcastle-under-Lyme', 'A&B']) {
      expect(placeKey(s)).toBe(asciiKey(s))
    }
  })
})

describe('townVariants', () => {
  it('tries the whole name, then the parts, then shorter names', () => {
    expect(townVariants('Burley in Wharfedale, Ilkley')).toEqual([
      'burley in wharfedale ilkley', 'burley in wharfedale', 'ilkley', 'burley in', 'burley',
    ])
  })

  it('tries New York City as New York', () => {
    expect(townVariants('New York City').slice(0, 2)).toEqual(['new york city', 'new york'])
  })

  it('returns nothing for an empty town and never repeats a name', () => {
    expect(townVariants('')).toEqual([])
    const v = townVariants('London / London')
    expect(new Set(v).size).toBe(v.length)
  })
})

describe('regionKey', () => {
  it('strips the filler words counties come with', () => {
    expect(regionKey('Co. Wicklow')).toBe('wicklow')
    expect(regionKey('County Durham')).toBe('durham')
    expect(regionKey('City Of Bristol')).toBe('bristol')
    expect(regionKey('City And County Of Swansea')).toBe('swansea')
    expect(regionKey('Sir Powys')).toBe('powys')
    expect(regionKey('Mayo County')).toBe('mayo')
    expect(regionKey('Provincie Zuid-Holland')).toBe('zuid holland')
  })

  it('keeps short codes and plain names', () => {
    expect(regionKey('CA')).toBe('ca')
    expect(regionKey('Kent')).toBe('kent')
    expect(regionKey('West Yorkshire')).toBe('west yorkshire')
  })
})

describe('countryKey and slugPart', () => {
  it('ignores a leading The', () => {
    expect(countryKey('The Netherlands')).toBe('netherlands')
    expect(countryKey('United Kingdom')).toBe('united kingdom')
  })

  it('makes URL-safe town names', () => {
    expect(slugPart('Burton-in-Kendal')).toBe('burton-in-kendal')
    expect(slugPart('Küsnacht')).toBe('kusnacht')
    expect(slugPart('東京')).toBe('shop')
    expect(slugPart('Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch').length).toBeLessThanOrEqual(30)
  })
})
