import type { WorkoutSet } from './db'

/** Reps per exercise id, for one year. */
export type RepsByExercise = Record<string, number>

export interface Progress {
  reps: number
  /** Where this year stands among the years trained, 1 being the best. */
  rank: number
  ranked: number
  /** The next past year up; null once this year is ahead of them all. */
  target: { year: number; reps: number } | null
  /** Reps still needed to pass the target, not merely equal it. */
  left: number
  /** That, spread over the days left in the year, today included. */
  perDay: number
  /** The best past year, for saying how far ahead a record is. */
  runnerUp: { year: number; reps: number } | null
  /** Every year from the first trained to this one, gaps as zero. */
  years: { year: number; reps: number }[]
}

const DAY_MS = 86_400_000

/** Days from today to 31 December, counting both. */
function daysLeft(today: string): number {
  const end = Date.parse(`${today.slice(0, 4)}-12-31T00:00:00Z`)
  return Math.round((end - Date.parse(`${today}T00:00:00Z`)) / DAY_MS) + 1
}

/**
 * How this year is going for one exercise, measured against the next
 * year up rather than the record.
 *
 * The record can be thousands of reps away for most of a year, and a
 * target that far off is a reason to stop. The next year up is always
 * the nearest thing worth doing, and passing it reveals the one after.
 *
 * Null when the exercise has never been trained.
 */
export function progressFor(
  byYear: ReadonlyMap<number, RepsByExercise>,
  exerciseId: string,
  today: string,
): Progress | null {
  const thisYear = Number(today.slice(0, 4))
  const reps = byYear.get(thisYear)?.[exerciseId] ?? 0
  const past = [...byYear]
    .map(([year, line]) => ({ year, reps: line[exerciseId] ?? 0 }))
    .filter((row) => row.year < thisYear && row.reps > 0)
    .sort((a, b) => a.reps - b.reps || b.year - a.year)
  if (reps === 0 && past.length === 0) return null

  const target = past.find((row) => row.reps >= reps) ?? null
  const left = target ? target.reps - reps + 1 : 0

  const first = Math.min(thisYear, ...past.map((row) => row.year))
  const years = Array.from({ length: thisYear - first + 1 }, (_ignored, index) => {
    const year = first + index
    return { year, reps: byYear.get(year)?.[exerciseId] ?? 0 }
  })

  return {
    reps,
    rank: past.filter((row) => row.reps > reps).length + 1,
    ranked: past.length + 1,
    target,
    left,
    perDay: Math.ceil(left / daysLeft(today)),
    runnerUp: past[past.length - 1] ?? null,
    years,
  }
}

/** Reps of one exercise in each month, January first. */
export function repsByMonth(sets: readonly WorkoutSet[], exerciseId: string): number[] {
  const months = Array.from({ length: 12 }, () => 0)
  for (const set of sets) {
    if (set.exerciseId === exerciseId) months[Number(set.doneOn.slice(5, 7)) - 1] += set.reps
  }
  return months
}
