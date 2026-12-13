import { describe, expect, it } from 'vitest'
import {
  ASK_MODEL, FALLBACK_STORY_MODEL, STORY_MODEL,
  BANNED_WORDS, STORY_INSTRUCTIONS, buildCardPrompt, buildStoryPrompt, cleanStory, envCap, fallbackName, limitWords,
  parseJsonLoose, plainName, plainText, statsFromLines, summariseItems, summariseTowns, yearMoments, type AiLine,
} from '../netlify/lib/ai'
import year2026 from '../src/data/year-2026.json'

const EM = String.fromCharCode(0x2014)
const EN = String.fromCharCode(0x2013)

const line = (o: Partial<AiLine>): AiLine => ({
  parcel: 1, date: '2026-01-08', town: 'York', region: 'North Yorkshire', country: 'United Kingdom',
  item: 'Oak curtain pole, cut to size', variation: '', quantity: 1, miles: 230, ...o,
})

const lines: AiLine[] = [
  line({ parcel: 1, variation: 'Pole length:300 cm', quantity: 2 }),
  line({ parcel: 1, item: 'Oak holdback', variation: 'Size:Small', quantity: 2 }),
  line({ parcel: 2, date: '2026-01-09', town: 'Portland', region: 'Oregon', country: 'United States', miles: 4950, variation: 'Pole length:150 cm' }),
  line({ parcel: 3, date: '2026-01-10', town: 'Küsnacht', region: 'Zurich', country: 'Switzerland', miles: 560, item: 'Oak holdback', quantity: 3 }),
  line({ parcel: 4, date: '2026-03-02', town: 'York', miles: 230, variation: 'Pole length:300 cm' }),
  line({ parcel: 5, date: '2026-12-01', town: '', miles: null }),
]

const prompt = buildStoryPrompt({ home: { town: 'Whitstable', region: 'Kent', country: 'United Kingdom' }, lines, stats: statsFromLines(lines) })

const good = {
  title: 'Where my poles went in 2026',
  paragraphs: [
    'I sent 5 parcels this year from Whitstable. Most were curtain poles, and a few holdbacks went with them.',
    'The furthest went to Portland in Oregon, 4,950 miles away. York ordered twice, in January and again in March.',
  ],
  notes: [
    { town: 'Portland', text: 'The furthest parcel of the year, 4,950 miles.' },
    { town: 'York', text: 'Two parcels, January and March.' },
    { town: 'Küsnacht', text: 'Three holdbacks in one parcel.' },
  ],
  names: [{ item: 1, name: 'curtain pole' }, { item: 2, name: 'holdback' }],
}

describe('summaries for the prompt', () => {
  it('lists each item title once, most sold first, with variations and quantities', () => {
    const items = summariseItems(lines)
    expect(items.map((i) => [i.n, i.title, i.quantity, i.parcels])).toEqual([
      [1, 'Oak curtain pole, cut to size', 5, 4],
      [2, 'Oak holdback', 5, 2],
    ])
    expect(items[0].variations[0]).toEqual({ variation: 'Pole length:300 cm', quantity: 3 })
  })

  it('counts parcels per town, not lines, and leaves out blank towns', () => {
    const towns = summariseTowns(lines)
    expect(towns.map((t) => t.town)).toEqual(['York', 'Portland', 'Küsnacht'])
    expect(towns[0]).toMatchObject({ parcels: 2, items: 5, first: '2026-01-08', last: '2026-03-02' })
  })

  it('works out stats in the contract shape, miles once per parcel', () => {
    const s = statsFromLines(lines)
    expect(s.parcels).toBe(5)
    expect(s.items).toBe(10)
    expect(s.miles).toBe(230 + 4950 + 560 + 230)
    expect(s.unplaced).toBe(1)
    expect(s.furthest).toEqual({ town: 'Portland', country: 'United States', miles: 4950 })
    expect(s.longestStreak).toEqual({ from: '2026-01-08', to: '2026-01-10', days: 3 })
    expect(s.byMonth[0]).toBe(3)
    expect(s.byMonth[11]).toBe(1)
    expect(s.countries[0]).toEqual({ country: 'United Kingdom', parcels: 3 })
  })
})

describe('buildStoryPrompt', () => {
  it('gives the model numbered titles, variations, figures and towns', () => {
    expect(prompt.input).toContain('1. "Oak curtain pole, cut to size": 5 sold in 4 parcels.')
    expect(prompt.input).toContain('Pole length:300 cm (3)')
    expect(prompt.input).toContain('Furthest parcel: Portland, United States, 4,950 miles.')
    expect(prompt.input).toContain('- Portland, Oregon, United States: 1 parcel, 1 item, 4,950 miles, 9 January 2026.')
    expect(prompt.input).toContain('Best seller: item 1')
  })

  it('asks for the maker voice and no dashes, and holds no dash itself', () => {
    expect(STORY_INSTRUCTIONS).toMatch(/first person/)
    expect(STORY_INSTRUCTIONS).toMatch(/UK English/)
    for (const t of [prompt.instructions, prompt.input]) {
      expect(t).not.toContain(EM)
      expect(t).not.toContain(EN)
    }
  })

  it('builds a prompt from the real 2026 year', () => {
    const real = buildStoryPrompt({ home: year2026.home, lines: year2026.parcels, stats: statsFromLines(year2026.parcels) })
    expect(real.items).toHaveLength(3)
    expect(real.towns.find((t) => t.town === 'London')?.parcels).toBe(6)
    expect(real.input).toContain('Whitstable, Kent, United Kingdom')
  })
})

describe('plainText', () => {
  it('replaces em dashes and en dashes with commas, and number ranges with "to"', () => {
    expect(plainText(`My poles went far ${EM} as far as Oregon.`)).toBe('My poles went far, as far as Oregon.')
    expect(plainText(`Poles${EM}and holdbacks`)).toBe('Poles, and holdbacks')
    expect(plainText(`Lengths 120${EN}360 cm`)).toBe('Lengths 120 to 360 cm')
    expect(plainText(`${EM} Opening words`)).toBe('Opening words')
  })

  it('turns exclamation marks into full stops', () => {
    expect(plainText('What a year!')).toBe('What a year.')
    expect(plainText('Seven countries!! Then more.')).toBe('Seven countries. Then more.')
  })
})

describe('limitWords', () => {
  it('leaves short text alone and cuts long text at a sentence or a word', () => {
    expect(limitWords('One two three.', 5)).toBe('One two three.')
    expect(limitWords('One two three. Four five six seven eight.', 5)).toBe('One two three.')
    expect(limitWords('one two three four five six', 4, { sentence: false })).toBe('one two three four.')
    expect(limitWords('one two three four five six', 4, { sentence: false, stop: false })).toBe('one two three four')
  })
})

describe('parseJsonLoose', () => {
  it('reads plain JSON, fenced JSON and JSON with words around it', () => {
    expect(parseJsonLoose('{"a":1}')).toEqual({ a: 1 })
    expect(parseJsonLoose('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(parseJsonLoose('Here it is: {"a":1} Hope that helps')).toEqual({ a: 1 })
    expect(parseJsonLoose('not json')).toBeNull()
  })
})

describe('cleanStory', () => {
  it('accepts a good reply on the first, strict try and maps names to titles', () => {
    const { story, problems } = cleanStory(good, prompt, true)
    expect(problems).toEqual([])
    expect(story?.names).toEqual({ 'Oak curtain pole, cut to size': 'curtain pole', 'Oak holdback': 'holdback' })
    expect(story?.notes.map((n) => n.town)).toEqual(['Portland', 'York', 'Küsnacht'])
  })

  it('drops notes on towns that are not in the data', () => {
    const raw = { ...good, notes: [...good.notes, { town: 'Paris', text: 'A parcel to Paris.' }] }
    expect(cleanStory(raw, prompt, true).story).toBeNull()
    const { story, problems } = cleanStory(raw, prompt, false)
    expect(problems.join(' ')).toMatch(/Paris/)
    expect(story?.notes.map((n) => n.town)).not.toContain('Paris')
    expect(story?.notes).toHaveLength(3)
  })

  it('matches towns without accents or with the country added, and writes the data spelling', () => {
    const raw = { ...good, notes: [{ town: 'Kusnacht', text: 'Holdbacks.' }, { town: 'York, United Kingdom', text: 'Twice.' }, { town: 'portland', text: 'Far.' }] }
    expect(cleanStory(raw, prompt, true).story?.notes.map((n) => n.town)).toEqual(['Küsnacht', 'York', 'Portland'])
  })

  it('needs a name for every item title: strict asks again, lenient fills the gap', () => {
    const raw = { ...good, names: [{ item: 1, name: 'Curtain Pole!' }] }
    const strict = cleanStory(raw, prompt, true)
    expect(strict.story).toBeNull()
    expect(strict.problems).toContain('"names" has no entry for item 2.')
    const lenient = cleanStory(raw, prompt, false)
    expect(lenient.story?.names).toEqual({ 'Oak curtain pole, cut to size': 'curtain pole', 'Oak holdback': 'oak holdback' })
  })

  it('also reads names given as an object keyed by title or number', () => {
    const raw = { ...good, names: { 'Oak curtain pole, cut to size': 'curtain pole', 2: 'holdback' } }
    expect(cleanStory(raw, prompt, true).story?.names).toEqual({ 'Oak curtain pole, cut to size': 'curtain pole', 'Oak holdback': 'holdback' })
  })

  it('strips dashes and exclamation marks and keeps to the word limits', () => {
    const raw = {
      ...good,
      title: `My year ${EM} every pole I posted from home this year!`,
      paragraphs: [`Poles went out ${EM} lots of them!`, 'Second.'],
      notes: [...good.notes.slice(0, 2), { town: 'Küsnacht', text: 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen' }],
    }
    const strict = cleanStory(raw, prompt, true)
    expect(strict.story).toBeNull()
    expect(strict.problems.join(' ')).toMatch(/title has 10 words/)
    const { story } = cleanStory(raw, prompt, false)
    expect(story?.title).toBe('My year, every pole I posted from home this')
    expect(story?.paragraphs[0]).toBe('Poles went out, lots of them.')
    expect(story?.notes[2].text.split(' ')).toHaveLength(16)
    const all = JSON.stringify(story)
    expect(all).not.toContain(EM)
    expect(all).not.toContain('!')
  })

  it('flags marketing words and too few paragraphs', () => {
    const raw = { ...good, paragraphs: ['My gorgeous poles went everywhere.'] }
    const { story, problems } = cleanStory(raw, prompt, true)
    expect(story).toBeNull()
    expect(problems.join(' ')).toMatch(/1 paragraphs/)
    expect(problems.join(' ')).toMatch(/"gorgeous"/)
    expect(BANNED_WORDS).toContain('gorgeous')
  })

  it('refuses a reply that is not an object or has no title', () => {
    expect(cleanStory(null, prompt, false).story).toBeNull()
    expect(cleanStory({ ...good, title: '' }, prompt, false).story).toBeNull()
  })
})

describe('names', () => {
  it('makes short plain lower-case names', () => {
    expect(plainName(`Curtain Pole ${EM} Oak!`)).toBe('curtain pole oak')
    expect(plainName("Maker's TEA towel, linen, extra long")).toBe("maker's tea towel linen")
    expect(fallbackName('Rustic Holdback / Tieback')).toBe('rustic holdback tieback')
  })
})

describe('buildCardPrompt', () => {
  const card = buildCardPrompt({
    home: { town: 'Whitstable', region: 'Kent', country: 'United Kingdom' },
    items: ['Oak curtain pole, cut to size', 'Oak holdback'],
    names: { 'Oak curtain pole, cut to size': 'curtain pole', 'Oak holdback': 'holdback' },
  })

  it('draws the goods as parcels on the home quay in chart-vignette style, with no text or people', () => {
    expect(card).toContain('curtain poles and holdbacks')
    expect(card).toContain('"Oak curtain pole, cut to size"')
    expect(card).toContain('Whitstable, Kent, United Kingdom')
    expect(card).toMatch(/engraving/)
    expect(card).toMatch(/cream paper/)
    expect(card).toMatch(/No text, no lettering/)
    expect(card).toMatch(/no people/)
    expect(card).not.toContain(EM)
  })

  it('works from the titles alone before the story has named them', () => {
    const bare = buildCardPrompt({ home: { town: 'Whitstable', region: '', country: '' }, items: ['Oak holdback "large"'] })
    expect(bare).toContain('"Oak holdback large"')
    expect(bare).toContain('home town, Whitstable, with')
  })
})

describe('envCap', () => {
  it('reads a cap from the environment or falls back', () => {
    expect(envCap(undefined, 6)).toBe(6)
    expect(envCap('nonsense', 6)).toBe(6)
    expect(envCap('0', 6)).toBe(0)
    expect(envCap('40', 6)).toBe(40)
  })
})

describe('biggestParcel', () => {
  it('adds the lines of one parcel and keeps the earliest of a tie', async () => {
    const { biggestParcel } = await import('../netlify/lib/ai.ts')
    const line = (parcel: number, town: string, date: string, quantity: number) =>
      ({ parcel, town, region: '', country: 'United Kingdom', date, item: 'x', variation: '', quantity, lat: 1, lng: 1, miles: 10 }) as never
    expect(biggestParcel([line(1, 'York', '2026-01-02', 2), line(1, 'York', '2026-01-02', 3), line(2, 'Bath', '2026-01-01', 5)])).toEqual({
      town: 'Bath', country: 'United Kingdom', date: '2026-01-01', items: 5,
    })
  })
})

describe('yearMoments', () => {
  const line = (parcel: number, date: string, town: string, country = 'United Kingdom') =>
    ({ parcel, date, town, region: '', country, item: 'pole', variation: '', quantity: 1, miles: 10 })
  it('finds the first parcel abroad, a town that came back, the quiet spell and the last parcel', () => {
    const m = yearMoments(
      [line(1, '2026-01-05', 'York'), line(2, '2026-02-01', 'Lyon', 'France'), line(3, '2026-04-20', 'York'), line(4, '2026-04-21', 'Bath')],
      { town: 'Whitstable', country: 'United Kingdom' },
    )
    expect(m[0]).toBe('First parcel abroad: Lyon, France, on 1 February 2026.')
    expect(m[1]).toBe('York, United Kingdom came back: a parcel on 5 January 2026, then another 105 days later, on 20 April 2026.')
    expect(m[2]).toBe('Longest quiet spell: 77 days with nothing posted after 1 February 2026; the next parcel went to York, United Kingdom on 20 April 2026.')
    expect(m[3]).toContain('Last so far: Bath, United Kingdom, on 21 April 2026.')
  })
  it('tells the story which moments are notes on the chart, so it tells at most one', () => {
    const ls = [line(1, '2026-01-05', 'York'), line(2, '2026-02-01', 'Lyon', 'France'), line(3, '2026-04-20', 'York'), line(4, '2026-04-21', 'Bath')]
    const p = buildStoryPrompt({ home: { town: 'Whitstable', region: 'Kent', country: 'United Kingdom' }, lines: ls, stats: statsFromLines(ls) })
    const [usable, printed] = p.input.split('Also marked as notes on the chart')
    expect(printed).toContain('First parcel abroad: Lyon, France')
    expect(printed).toContain('York, United Kingdom came back')
    expect(usable).toContain('Longest quiet spell')
    expect(usable).not.toContain('First parcel abroad')
    expect(STORY_INSTRUCTIONS).not.toContain('by hand')
    expect(STORY_INSTRUCTIONS).toContain('thanking the people who ordered')
  })

  it('writes the story with the stronger model, with the fast one behind it and for questions', () => {
    expect(STORY_MODEL).toMatch(/^claude-/)
    expect(FALLBACK_STORY_MODEL).not.toBe(STORY_MODEL)
    expect(ASK_MODEL).toBe(FALLBACK_STORY_MODEL)
    expect(STORY_INSTRUCTIONS).toContain('at most twice, never the same way twice, and never say how you felt')
  })
})
