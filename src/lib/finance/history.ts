import { addDays } from '../formatDate.ts'

/**
 * What a history of daily balances says, kept apart from the page so it
 * can be tested without one. Snapshots are always oldest first.
 */

export interface Part {
  name: string
  amount: number
  /** Only when it is not the place's own. */
  currency?: string
  kind?: 'card' | 'fop' | 'jar'
}

export interface Snapshot {
  /** A DATE, "2026-12-15": the day in Kyiv. */
  day: string
  amount: number
  parts: Part[]
  takenAt: string
  /** The day it is really from, when it comes from a report; null when read live. */
  asOf?: string | null
}

/** The part of a snapshot that a history is measured and drawn from. */
export type DayAmount = Pick<Snapshot, 'day' | 'amount'>

export interface Change {
  amount: number
  since: string
  until: string
  full: boolean
}

export type Range = 'month' | 'year' | 'all'

const HOUR_MS = 60 * 60 * 1000
/** A day and a half: one missed morning shows, a late one does not. */
const STALE_AFTER_MS = 36 * HOUR_MS
const RANGE_DAYS: Record<Exclude<Range, 'all'>, number> = { month: 30, year: 365 }

/** A missed morning or two either side still reads as "30 days". */
const PERIOD_TOLERANCE_DAYS = 3

/**
 * How far the balance has moved, deposits and withdrawals included, so
 * never to be called profit.
 *
 * Measured back from the latest figure rather than from today, so a
 * history that has stopped is not passed off as recent. `full` is false
 * when there is no figure from about `days` before it, because the
 * history is too short or has a gap there: the change is then only
 * between the two days given.
 */
export function changeOver(snapshots: DayAmount[], days = 30): Change | null {
  if (snapshots.length < 2) return null

  const latest = snapshots[snapshots.length - 1]
  const start = addDays(latest.day, -days)
  const before = snapshots.filter((snapshot) => snapshot.day <= start)
  const baseline = before[before.length - 1] ?? snapshots[0]

  return {
    amount: latest.amount - baseline.amount,
    since: baseline.day,
    until: latest.day,
    full: before.length > 0 && baseline.day >= addDays(start, -PERIOD_TOLERANCE_DAYS),
  }
}

/** Which sentence is true of a change, as the key under `finance.*`. */
export function changeWording(
  change: { until: string; full: boolean },
  today: string,
): 'changeMonth' | 'changeSince' | 'changeBetween' {
  if (change.until < addDays(today, -1)) return 'changeBetween'
  return change.full ? 'changeMonth' : 'changeSince'
}

export function inRange<T extends DayAmount>(snapshots: T[], range: Range, today: string): T[] {
  if (range === 'all') return snapshots
  const start = addDays(today, -RANGE_DAYS[range])
  return snapshots.filter((snapshot) => snapshot.day >= start)
}

/** Runs of consecutive days. A missed day is a gap, not a guess. */
export function segments<T extends DayAmount>(snapshots: T[]): T[][] {
  const runs: T[][] = []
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
