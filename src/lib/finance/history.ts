import { addDays } from '../formatDate.ts'

/**
 * What a history of daily balances says, kept apart from the page so it
 * can be tested without one. Snapshots are always oldest first.
 */

export interface Snapshot {
  /** A DATE, "2026-12-15": the day in Kyiv. */
  day: string
  amount: number
  parts: { name: string; amount: number }[]
  takenAt: string
}

export type Range = 'month' | 'year' | 'all'

const HOUR_MS = 60 * 60 * 1000
/** A day and a half: one missed morning shows, a late one does not. */
const STALE_AFTER_MS = 36 * HOUR_MS
const RANGE_DAYS: Record<Exclude<Range, 'all'>, number> = { month: 30, year: 365 }

/**
 * How far the balance has moved, deposits and withdrawals included, so
 * never to be called profit. `full` is false while the history is
 * shorter than the period and the change is only since its first day.
 */
export function changeOver(
  snapshots: Snapshot[],
  today: string,
  days = 30,
): { amount: number; since: string; full: boolean } | null {
  const latest = snapshots[snapshots.length - 1]
  if (!latest) return null

  const start = addDays(today, -days)
  const before = snapshots.filter((snapshot) => snapshot.day <= start)
  const baseline = before[before.length - 1] ?? snapshots[0]
  if (baseline === latest) return null

  return { amount: latest.amount - baseline.amount, since: baseline.day, full: before.length > 0 }
}

export function inRange(snapshots: Snapshot[], range: Range, today: string): Snapshot[] {
  if (range === 'all') return snapshots
  const start = addDays(today, -RANGE_DAYS[range])
  return snapshots.filter((snapshot) => snapshot.day >= start)
}

/** Runs of consecutive days. A missed day is a gap, not a guess. */
export function segments(snapshots: Snapshot[]): Snapshot[][] {
  const runs: Snapshot[][] = []
  for (const snapshot of snapshots) {
    const run = runs[runs.length - 1]
    if (run && addDays(run[run.length - 1].day, 1) === snapshot.day) run.push(snapshot)
    else runs.push([snapshot])
  }
  return runs
}

export function isStale(lastSuccessAt: string | null, now: Date): boolean {
  return !lastSuccessAt || now.getTime() - Date.parse(lastSuccessAt) > STALE_AFTER_MS
}

export function keyDaysLeft(expiresAt: string | null, now: Date): number | null {
  if (!expiresAt) return null
  return Math.max(0, Math.floor((Date.parse(expiresAt) - now.getTime()) / (24 * HOUR_MS)))
}

/**
 * Reads page after page until one comes back short. The API stops at
 * 1000 rows without saying so, which a daily history reaches in under
 * three years.
 */
export async function loadPages<T>(
  page: (from: number, to: number) => Promise<T[]>,
  size = 1000,
): Promise<T[]> {
  const rows: T[] = []
  for (;;) {
    const next = await page(rows.length, rows.length + size - 1)
    rows.push(...next)
    if (next.length < size) return rows
  }
}
