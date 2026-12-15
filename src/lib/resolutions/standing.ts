import type { Mark, Resolution } from './db'

/** How one resolution is doing. */
export interface Standing {
  sum: number
  left: number
  kept: boolean
  /** The day the target was reached. */
  keptOn: string | null
  /** 0 to 1, never past 1 however far the target was beaten. */
  fraction: number
  /**
   * Where an even pace would have it by now, 0 to 1. Null when there is
   * no pace to speak of: done once, already kept, or not this year.
   */
  expected: number | null
  /** What an even finish takes from here, in the calmest unit that fits. */
  rate: { per: 'day' | 'week' | 'month'; amount: number } | null
}

const DAY_MS = 86_400_000

/** Whole days from one DATE to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)
}

/** Amounts carry two decimals in the database; sums must not grow more. */
function tidy(value: number): number {
  return Math.round(value * 100) / 100
}

function rateFor(left: number, daysLeft: number): Standing['rate'] {
  const daily = left / daysLeft
  // In the last week "a week" and "in all" are the same number.
  if (daily > 1) return { per: 'day', amount: Math.ceil(daily) }
  if (daysLeft > 7 && daily * 7 > 1) return { per: 'week', amount: Math.ceil(daily * 7) }
  if (daysLeft > 31) return { per: 'month', amount: Math.ceil(daily * 30.4) }
  return null
}

/** `marks` are this resolution's own. */
export function standingOf(resolution: Resolution, marks: Mark[], today: string): Standing {
  const { target, year } = resolution
  let sum = 0
  let keptOn: string | null = null
  for (const mark of marks) {
    sum = tidy(sum + mark.amount)
    if (keptOn === null && sum >= target) keptOn = mark.doneOn
  }

  const kept = sum >= target
  const left = kept ? 0 : tidy(target - sum)
  const current = Number(today.slice(0, 4)) === year

  let expected: number | null = null
  let rate: Standing['rate'] = null
  if (current && !kept && target > 1) {
    const end = `${year}-12-31`
    const added = resolution.createdAt.slice(0, 10)
    // From the day it was made, not from January: one added in autumn
    // is not eight months behind on arrival.
    const start = added > `${year}-01-01` ? added : `${year}-01-01`
    const span = Math.max(1, daysBetween(start, end) + 1)
    expected = Math.min(1, Math.max(0, daysBetween(start, today) / span))
    rate = rateFor(left, daysBetween(today, end) + 1)
  }

  return { sum, left, kept, keptOn, fraction: Math.min(1, sum / target), expected, rate }
}

/**
 * What it takes to make the marks add up to `total`.
 *
 * Going up adds the difference as a step taken on `day`. Going down
 * takes back the newest steps until the rest fit, and returns whatever
 * was cut too deep on the day it was made, so the older history stands.
 */
export function adjustTo(
  marks: readonly Mark[],
  total: number,
  day: string,
): { drop: string[]; add: { doneOn: string; amount: number } | null } {
  const keep = [...marks]
  const drop: string[] = []
  const goal = tidy(total)
  let sum = keep.reduce((all, mark) => tidy(all + mark.amount), 0)
  let doneOn = day
  while (sum > goal) {
    const last = keep.pop()
    if (!last) break
    drop.push(last.id)
    sum = tidy(sum - last.amount)
    doneOn = last.doneOn
  }
  const amount = tidy(goal - sum)
  return { drop, add: amount > 0 ? { doneOn, amount } : null }
}

/** Amounts by month of the year they were made in, January first. */
export function byMonth(marks: readonly Mark[]): number[] {
  const months = Array.from({ length: 12 }, () => 0)
  for (const mark of marks) {
    const month = Number(mark.doneOn.slice(5, 7)) - 1
    months[month] = tidy(months[month] + mark.amount)
  }
  return months
}
