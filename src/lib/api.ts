import type { PlacedLine } from './stats'
import type { Parcel as OutgoingLine } from './parse'

/** A year as the database returns it (see the contract in the server functions). */
export interface ApiYear {
  slug: string
  shop: { name: string; url: string }
  home: { town: string; region: string; country: string; lat: number; lng: number }
  createdAt: string
  lines: PlacedLine[]
  stats: {
    parcels: number
    items: number
    miles: number
    countries: { country: string; parcels: number }[]
    unplaced: number
    furthest: { town: string; country: string; miles: number } | null
    busiestDay: { date: string; parcels: number; tied?: number } | null
    bestSeller: { item: string; kind: string; quantity: number } | null
    longestStreak: { from: string; to: string; days: number; tied?: number } | null
    byMonth: number[]
    towns?: number
    topTown?: { town: string; country: string; parcels: number; tied?: number; level?: string[] } | null
    biggestParcel?: { town: string; country: string; date: string; items: number } | null
  }
  workings: Working[]
  story: Story | null
  card: string | null
}

export interface Working {
  key: string
  label: string
  sql: string
  rows: Record<string, unknown>[]
}

export interface Story {
  title: string
  paragraphs: string[]
  notes: { town: string; text: string }[]
  names: Record<string, string>
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, init)
  } catch {
    throw new ApiError('The connection dropped. Check you are online and try again.', 0)
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(body?.error ?? `Something went wrong on our side (${res.status}). Try again in a minute.`, res.status)
  return body as T
}

export const getYear = (slug: string) => call<ApiYear>(`/api/years/${encodeURIComponent(slug)}`)

export const createYear = (payload: {
  shop: { name: string; url: string }
  home: { town: string; region: string; country: string }
  lines: OutgoingLine[]
}) =>
  call<{ slug: string; url: string }>('/api/years', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })

export const tellStory = (slug: string) =>
  call<{ story: Story; model: string; cached: boolean }>(`/api/years/${encodeURIComponent(slug)}/story`, { method: 'POST' })

export const drawCard = (slug: string) =>
  call<{ url: string }>(`/api/years/${encodeURIComponent(slug)}/card`, { method: 'POST' })

export interface AskReply {
  answerable: boolean
  answer: string
  sql?: string
  params?: (string | number)[]
  rows?: { label: string; parcels: number; items: number; miles: number; first: string }[]
  lit?: number[]
  /** The query shape the model filled in, and which model it was. */
  spec?: Record<string, unknown>
  model?: string
  remembered: boolean
}

/** Asked as a GET with the question tidied, so the same question from anyone is answered from the edge. */
export const askYear = (slug: string, question: string) => {
  const q = question.replace(/\s+/g, ' ').trim().replace(/[?!.\s]+$/, '').toLowerCase()
  return call<AskReply>(`/api/years/${encodeURIComponent(slug)}/ask?q=${encodeURIComponent(q)}`)
}
