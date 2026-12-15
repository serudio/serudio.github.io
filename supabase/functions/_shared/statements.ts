import { SyncError } from './bybit.ts'

/**
 * Reading monobank payments, one step at a time.
 *
 * monobank gives at most 31 days of one card for each request, and
 * allows one request a minute. So each call does a single step, and a
 * schedule keeps calling until nothing is left to do.
 *
 * A payment comes with the other side's name, IBAN and a private
 * comment. None of that is passed on: rows are built field by field.
 */

const STATEMENT_URL = 'https://api.monobank.ua/personal/statement'
const REQUEST_TIMEOUT_MS = 20_000
const DAY_MS = 24 * 60 * 60 * 1000
/** monobank allows one a minute; the rest is room for clocks to differ. */
const COOLDOWN_MS = 65_000
const RETRY_AFTER_MS = 60 * 60 * 1000
/** Held payments settle, change or disappear, so recent days are read again. */
const OVERLAP_DAYS = 14
/** The most monobank puts in one reply. */
const FULL_REPLY = 500
/** 05:00 UTC, when the balances are read too. Repeated in migration 0032. */
const MORNING_MS = 5 * 60 * 60 * 1000

/** Midnight in Kyiv on 1 January 2026. Repeated in migration 0032. */
export const START = '2025-12-31T22:00:00.000Z'

export interface Source {
  id: string
  /** Everything between these two is saved. Null before the first read. */
  coveredFrom: string | null
  coveredTo: string | null
  /** How much to ask for at once: halved when a reply comes back full. */
  spanDays: number
  lastAttemptAt: string | null
  lastError: string | null
}

export interface Step {
  id: string
  from: Date
  to: Date
  /** What is covered once this is saved. */
  coveredFrom: Date
  coveredTo: Date
}

/** The next thing to read, or null when all is read or it is too soon. */
export function nextStep(sources: Source[], now: Date): Step | null {
  const time = now.getTime()
  const since = (at: string | null) => (at === null ? Infinity : time - Date.parse(at))
  if (sources.some(({ lastAttemptAt }) => since(lastAttemptAt) < COOLDOWN_MS)) return null

  const start = Date.parse(START)
  const morning = Math.floor((time - MORNING_MS) / DAY_MS) * DAY_MS + MORNING_MS
  const ready = sources
    .filter(({ lastError, lastAttemptAt }) => !lastError || since(lastAttemptAt) >= RETRY_AFTER_MS)
    .sort((a, b) => since(b.lastAttemptAt) - since(a.lastAttemptAt) || 0)

  // What is new comes before what is old, on every card.
  for (const { id, coveredFrom, coveredTo, spanDays } of ready) {
    const span = spanDays * DAY_MS
    if (coveredFrom === null || coveredTo === null) {
      const from = new Date(Math.max(start, time - span))
      return { id, from, to: now, coveredFrom: from, coveredTo: now }
    }
    const covered = Date.parse(coveredTo)
    if (covered < morning) {
      // Less than the span, or a short one would never move on.
      const overlap = Math.min(OVERLAP_DAYS, spanDays / 2) * DAY_MS
      const from = new Date(Math.max(start, covered - overlap))
      const to = new Date(Math.min(time, from.getTime() + span))
      return { id, from, to, coveredFrom: new Date(Math.min(Date.parse(coveredFrom), from.getTime())), coveredTo: to }
    }
  }
  for (const { id, coveredFrom, coveredTo, spanDays } of ready) {
    const to = new Date(coveredFrom!)
    if (to.getTime() <= start) continue
    const from = new Date(Math.max(start, to.getTime() - spanDays * DAY_MS))
    return { id, from, to, coveredFrom: from, coveredTo: new Date(coveredTo!) }
  }
  return null
}

export interface PaymentRow {
  id: string
  paid_at: string
  day: string
  amount: string
  mcc: number
  description: string
  hold: boolean
}

const kyivDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Kyiv',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function parseItem(item: Record<string, unknown>): PaymentRow {
  const { id, time, amount, mcc, description, hold } = item
  if (
    typeof id !== 'string' || id === '' || !Number.isSafeInteger(time) ||
    !Number.isSafeInteger(amount) || !Number.isSafeInteger(mcc)
  ) throw new SyncError('bad_reply')

  const at = new Date((time as number) * 1000)
  return {
    id,
    paid_at: at.toISOString(),
    day: kyivDate.format(at),
    amount: ((amount as number) / 100).toFixed(2),
    mcc: mcc as number,
    description: String(description ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
    hold: hold === true,
  }
}

/** Null when the reply was full, so some of it may be missing. */
export async function readStatement(
  token: string,
  source: string,
  from: Date,
  to: Date,
  fetcher: typeof fetch = fetch,
): Promise<PaymentRow[] | null> {
  const seconds = (at: Date) => Math.floor(at.getTime() / 1000)
  let response: Response
  let text: string
  try {
    response = await fetcher(`${STATEMENT_URL}/${source}/${seconds(from)}/${seconds(to)}`, {
      headers: { 'X-Token': token },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    text = await response.text()
  } catch {
    throw new SyncError('provider_unavailable')
  }
  if (response.status === 401 || response.status === 403) throw new SyncError('key_rejected')
  if (!response.ok) throw new SyncError('provider_unavailable')

  let items: unknown
  try {
    items = JSON.parse(text)
  } catch {
    throw new SyncError('bad_reply')
  }
  if (!Array.isArray(items)) throw new SyncError('bad_reply')
  return items.length >= FULL_REPLY ? null : items.map(parseItem)
}
