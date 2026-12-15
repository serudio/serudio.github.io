import { changeOver, type Change, type DayAmount, type Snapshot } from './history.ts'

/**
 * One total out of places in different currencies, in dollars.
 *
 * Each day is valued at its own day's rate, so an old total does not
 * shift when today's rate does.
 */

/** What one unit of a currency was worth in hryvnia on a day. */
export interface Rate {
  day: string
  currency: string
  uah: number
}

export interface Holding {
  currency: string
  /** Oldest first. */
  snapshots: Snapshot[]
}

const HRYVNIA = 'UAH'
const DOLLAR = 'USD'
/** Matches the limit in migration 0028. */
const MAX_AMOUNT = 1e12

/** In hryvnia, which is how rates are published: the day's rate, else the last one before it, else the first there is. */
export function rateOn(rates: Rate[], currency: string, day: string): number | null {
  if (currency === HRYVNIA) return 1

  let before: Rate | null = null
  let earliest: Rate | null = null
  for (const rate of rates) {
    if (rate.currency !== currency) continue
    if (rate.day <= day && (!before || rate.day > before.day)) before = rate
    if (!earliest || rate.day < earliest.day) earliest = rate
  }
  return (before ?? earliest)?.uah ?? null
}

/** What one unit was worth in dollars that day. Dollars need no rate. */
export function dollarsFor(rates: Rate[], currency: string, day: string): number | null {
  if (currency === DOLLAR) return 1
  const own = rateOn(rates, currency, day)
  const dollar = rateOn(rates, DOLLAR, day)
  return own === null || dollar === null ? null : own / dollar
}

/**
 * The total for every day that has a figure from anywhere.
 *
 * A place with no figure that day counts with its last one: cash is
 * typed in once and is still there the day after. Null when a rate is
 * missing, because a total that silently left money out would be worse
 * than none.
 */
export function totalHistory(holdings: Holding[], rates: Rate[]): DayAmount[] | null {
  const days = [
    ...new Set(holdings.flatMap(({ snapshots }) => snapshots.map(({ day }) => day))),
  ].sort()
  const next = holdings.map(() => 0)

  const history: DayAmount[] = []
  for (const day of days) {
    let amount = 0
    for (const [index, { currency, snapshots }] of holdings.entries()) {
      while (next[index] < snapshots.length && snapshots[next[index]].day <= day) next[index] += 1
      if (next[index] === 0) continue

      const rate = dollarsFor(rates, currency, day)
      if (rate === null) return null
      amount += snapshots[next[index] - 1].amount * rate
    }
    history.push({ day, amount })
  }
  return history
}

/**
 * How the total has moved, counting only places that were already there
 * at the start: entering cash for the first time is not a gain.
 */
export function totalChange(holdings: Holding[], rates: Rate[]): Change | null {
  const all = changeOver(totalHistory(holdings, rates) ?? [])
  if (!all) return null

  const lasting = holdings.filter(({ snapshots }) => snapshots[0]?.day <= all.since)
  const history = totalHistory(lasting, rates) ?? []
  const start = history.find(({ day }) => day === all.since)
  const end = history[history.length - 1]
  return { ...all, amount: end.amount - (start?.amount ?? 0) }
}

/**
 * An amount as people write it: "1 200,50", "1200.5", "1,200.50".
 *
 * Null for blank, NaN for anything unclear. "1,200" is unclear on
 * purpose: it is twelve hundred to one reader and 1.2 to another, and
 * guessing wrong would be out by a thousand times.
 */
export function parseAmount(text: string): number | null {
  const compact = text.replace(/\s/g, '')
  if (compact === '') return null

  let plain = compact
  if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(compact)) plain = compact.replace(/,/g, '')
  else if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(compact)) plain = compact.replace(/\./g, '')

  if (!/^\d+([.,]\d{1,2})?$/.test(plain)) return NaN
  const amount = Number(plain.replace(',', '.'))
  return amount < MAX_AMOUNT ? amount : NaN
}
