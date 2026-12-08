import { addDays, daysInMonth, isoDate } from '../formatDate'
import type { Exercise, WorkoutSet } from './db'

/**
 * The spreadsheet: days down, exercises across.
 *
 * The same records the day totals are made of, laid out the way they
 * were already being kept — which is the only reason this file exists
 * separately from the page. It is all arithmetic, so it can be checked
 * on its own.
 */

export interface DayRow {
  /** "2026-11-13". */
  date: string
  /** Per exercise, the sets of that day indexed by the column they sit in. */
  slots: Record<string, (WorkoutSet | undefined)[]>
  /** Per exercise, that day's reps — every set, drawn or not. */
  totals: Record<string, number>
  /**
   * Per exercise, how many of that day's sets have no cell to sit in.
   *
   * Only ever non-zero when the columns are capped. The total still
   * counts them, so without this the row would show four cells of 20
   * beside a total of 100 and read as a bug.
   */
  hidden: Record<string, number>
  /** Every exercise together. */
  total: number
}

export interface MonthBlock {
  month: number
  days: DayRow[]
  totals: Record<string, number>
  total: number
}

export interface YearGrid {
  year: number
  months: MonthBlock[]
  totals: Record<string, number>
  total: number
  /** How many set columns each exercise gets this year. */
  width: Record<string, number>
  /**
   * Per exercise, the biggest single set of the year.
   *
   * The year total says how much work was done; this says how much was
   * done at once, which is the number that moves when someone is
   * getting stronger rather than just turning up more often.
   */
  best: Record<string, number>
}

/**
 * One column always, and a ceiling so one odd day cannot stretch the
 * page.
 *
 * The floor is one rather than none so that every exercise keeps a cell
 * to type into. With none, an exercise with no sets yet this year would
 * draw only its total column, and the sole way to record anything
 * against it would be the bar at the top — which only ever writes to
 * today.
 */
const MIN_COLUMNS = 1
const MAX_COLUMNS = 12

/**
 * How wide each exercise's block of set columns is: as many as were
 * actually done that year, and no more.
 *
 * It used to pad every exercise out to four columns on the grounds that
 * four sets is the usual day. An exercise that is done once or twice a
 * session carried two empty columns all year for it, and across seven
 * exercises that is most of the width of the page spent on cells that
 * were never going to hold anything.
 *
 * There is no spare column past the last one used either. Adding a set
 * beyond the current width goes through the bar at the top, and the
 * column it creates then stays for the rest of that year.
 */
export function widthFor(
  sets: WorkoutSet[],
  exercises: Exercise[],
  cap = MAX_COLUMNS,
): Record<string, number> {
  const used: Record<string, number> = {}
  for (const set of sets) {
    used[set.exerciseId] = Math.max(used[set.exerciseId] ?? 0, set.slot + 1)
  }

  const width: Record<string, number> = {}
  for (const exercise of exercises) {
    width[exercise.id] = Math.min(Math.max(used[exercise.id] ?? 0, MIN_COLUMNS), cap)
  }
  return width
}

/**
 * Which days get a row.
 *
 * Every day that has a set, plus every day of the current month — the
 * month in progress is a worksheet and needs its empty rows to type
 * into, while a past month is a record and empty days in it say
 * nothing.
 *
 * With `weekFrom` given, every day of that week as well. A month whose
 * 1st is not a Monday leaves the first days of the current week behind
 * in the month before, and those days are the current week's however
 * the calendar divides them. They get their rows here so the week can
 * arrive whole; which of them are drawn is the view's business, not
 * this one's.
 */
function datesFor(
  sets: WorkoutSet[],
  year: number,
  today: string,
  weekFrom: string | null,
): string[] {
  const dates = new Set(sets.map((set) => set.doneOn))

  const todayYear = Number(today.slice(0, 4))
  if (todayYear === year) {
    const month = Number(today.slice(5, 7))
    for (let day = 1; day <= daysInMonth(year, month); day += 1) {
      dates.add(isoDate(year, month, day))
    }
  }

  if (weekFrom) {
    for (let day = 0; day < 7; day += 1) {
      const date = addDays(weekFrom, day)
      // A week that straddles New Year has its earlier half in another
      // year's grid, which is built — and fetched — separately.
      if (Number(date.slice(0, 4)) === year) dates.add(date)
    }
  }

  return [...dates].sort()
}

export function buildYearGrid(
  sets: WorkoutSet[],
  exercises: Exercise[],
  year: number,
  today: string,
  columnCap = MAX_COLUMNS,
  /** Monday of the week being trained in, when the view asks for one. */
  weekFrom: string | null = null,
): YearGrid {
  const width = widthFor(sets, exercises, columnCap)

  // Every set of the year, drawn or not: a set past the last column is
  // still a set that was done, and hiding it from the best would make
  // the figure depend on how wide the page happens to be.
  const best: Record<string, number> = {}
  for (const set of sets) {
    best[set.exerciseId] = Math.max(best[set.exerciseId] ?? 0, set.reps)
  }

  const byDate = new Map<string, WorkoutSet[]>()
  for (const set of sets) {
    const list = byDate.get(set.doneOn)
    if (list) list.push(set)
    else byDate.set(set.doneOn, [set])
  }

  const yearTotals: Record<string, number> = {}
  let yearTotal = 0
  const months: MonthBlock[] = []

  // Ascending, like the records they came from — and the page does not
  // jump anywhere on load. Only the month in progress starts unfolded,
  // so today is near the top without the year having to be turned
  // around or the reader having to be moved.
  for (const date of datesFor(sets, year, today, weekFrom)) {
    const month = Number(date.slice(5, 7))
    let block = months[months.length - 1]
    if (!block || block.month !== month) {
      block = { month, days: [], totals: {}, total: 0 }
      months.push(block)
    }

    const slots: Record<string, (WorkoutSet | undefined)[]> = {}
    const totals: Record<string, number> = {}
    const hidden: Record<string, number> = {}
    let total = 0

    for (const exercise of exercises) {
      slots[exercise.id] = Array.from({ length: width[exercise.id] })
      totals[exercise.id] = 0
      hidden[exercise.id] = 0
    }

    for (const set of byDate.get(date) ?? []) {
      const row = slots[set.exerciseId]
      // A set past the last column still counts towards every total; it
      // just has nowhere to be drawn, and the row says as much.
      if (row && set.slot < row.length) row[set.slot] = set
      else if (row) hidden[set.exerciseId] = (hidden[set.exerciseId] ?? 0) + 1
      totals[set.exerciseId] = (totals[set.exerciseId] ?? 0) + set.reps
      total += set.reps
    }

    block.days.push({ date, slots, totals, hidden, total })
    block.total += total
    yearTotal += total

    for (const exercise of exercises) {
      const reps = totals[exercise.id] ?? 0
      block.totals[exercise.id] = (block.totals[exercise.id] ?? 0) + reps
      yearTotals[exercise.id] = (yearTotals[exercise.id] ?? 0) + reps
    }
  }

  return { year, months, totals: yearTotals, total: yearTotal, width, best }
}

/** The next free column for an exercise on a day, for appending. */
export function nextSlot(sets: WorkoutSet[], exerciseId: string, day: string): number {
  return sets
    .filter((set) => set.exerciseId === exerciseId && set.doneOn === day)
    .reduce((max, set) => Math.max(max, set.slot + 1), 0)
}

/** A day's reps for one exercise, in column order — what a copy copies. */
export function repsOf(sets: WorkoutSet[], exerciseId: string, day: string): number[] {
  return sets
    .filter((set) => set.exerciseId === exerciseId && set.doneOn === day)
    .sort((a, b) => a.slot - b.slot)
    .map((set) => set.reps)
}
