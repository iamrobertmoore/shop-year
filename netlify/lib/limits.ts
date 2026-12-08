/**
 * Daily upload limits. A client is a salted hash of its address and the day, so the database never
 * holds an address and one day's hashes cannot be matched with another day's.
 */
import { createHash } from 'node:crypto'
import { getConnectionString } from '@netlify/database'
import type { Queryable } from './geocode.ts'

export const PER_CLIENT_PER_DAY = 20
export const ALL_CLIENTS_PER_DAY = 500

const DEV_SALT = 'shop-year-local-development'

/**
 * The salt: RATE_SALT if set. Without it, a deployed site derives one from its private database
 * address (never sent anywhere); only local development falls back to a fixed value.
 */
export function rateSalt(env: Record<string, string | undefined> = process.env, connection: () => string = getConnectionString): string {
  if (env.RATE_SALT) return env.RATE_SALT
  if (env.NETLIFY_DEV === 'true') return DEV_SALT
  return createHash('sha256').update('rate-salt|' + connection()).digest('hex')
}

/** The hashed client id for one address on one day (YYYY-MM-DD). */
export function clientHash(ip: string, day: string, salt: string): string {
  return createHash('sha256').update(`${salt}|${day}|${ip}`).digest('hex').slice(0, 32)
}

export type LimitResult = { ok: true } | { ok: false; error: string }

/** Counts one upload for this client and for everyone, refusing when either is over today's limit. */
export async function countUpload(db: Queryable, ip: string, salt = rateSalt()): Promise<LimitResult> {
  const { rows: today } = await db.query(`SELECT to_char(current_date, 'YYYY-MM-DD') AS day`)
  const client = clientHash(ip || 'unknown', today[0].day, salt)
  const bump = async (who: string) => {
    const { rows } = await db.query(
      `INSERT INTO upload_counts (day, client, uploads) VALUES (current_date, $1, 1)
       ON CONFLICT (day, client) DO UPDATE SET uploads = upload_counts.uploads + 1
       RETURNING uploads`,
      [who],
    )
    return Number(rows[0].uploads)
  }
  if ((await bump(client)) > PER_CLIENT_PER_DAY) {
    return { ok: false, error: `You have made ${PER_CLIENT_PER_DAY} years today, which is the daily limit. Please try again tomorrow.` }
  }
  if ((await bump('all')) > ALL_CLIENTS_PER_DAY) {
    return { ok: false, error: 'Shop Year has made as many years as it can today. Please try again tomorrow.' }
  }
  if (Math.random() < 0.05) await db.query(`DELETE FROM upload_counts WHERE day < current_date - 7`)
  return { ok: true }
}
