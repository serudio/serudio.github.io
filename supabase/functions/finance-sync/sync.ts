import { SyncError, type Balance, type Part, type SyncErrorCode } from '../_shared/bybit.ts'

export interface Store {
  recordAttempt(at: string): Promise<void>
  saveSuccess(row: {
    day: string
    takenAt: string
    amount: string
    parts: Part[]
    keyExpiresAt: string | null
    asOf: string | null
  }): Promise<void>
  /** Must leave every saved balance alone: the last good one stays on show. */
  saveFailure(code: SyncErrorCode): Promise<void>
}

export type SyncResult = { status: 'ok' } | { status: 'error'; code: SyncErrorCode }

// en-CA writes a date as YYYY-MM-DD, which is what a DATE column takes.
const kyivDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Kyiv',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** The owner's day, which is already tomorrow for the last hours of a UTC one. */
export function kyivDay(at: Date): string {
  return kyivDate.format(at)
}

/** monobank answers once a minute, and IBKR ten times; the rest is room for clocks to differ. */
const COOLDOWN_MS = 65_000

export function isTooSoon(lastAttemptAt: string | null, now: Date): boolean {
  return lastAttemptAt !== null && now.getTime() - Date.parse(lastAttemptAt) < COOLDOWN_MS
}

export async function runSync(
  store: Store,
  read: () => Promise<Balance>,
  now: () => Date = () => new Date(),
): Promise<SyncResult> {
  const at = now()
  await store.recordAttempt(at.toISOString())

  let balance: Balance
  try {
    balance = await read()
  } catch (error) {
    const code = error instanceof SyncError ? error.code : 'provider_unavailable'
    await store.saveFailure(code)
    return { status: 'error', code }
  }

  await store.saveSuccess({
    day: kyivDay(at),
    takenAt: at.toISOString(),
    amount: balance.total,
    parts: balance.parts,
    keyExpiresAt: balance.keyExpiresAt,
    asOf: balance.asOf ?? null,
  })
  return { status: 'ok' }
}
