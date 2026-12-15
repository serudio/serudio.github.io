/** One payout from a place that pays interest. */
export interface Earning {
  paidAt: string
  coin: string
  /** Its value on the day. Null when there was no price for the coin. */
  usd: number | null
}

export interface EarnedSummary {
  month: number
  all: number
  since: string
  last: string
  /** Coins left out of the sums. */
  unpriced: string[]
}

const MONTH_MS = 30 * 24 * 60 * 60 * 1000

/** Expects the oldest first. */
export function earnedSummary(earnings: Earning[], now: Date): EarnedSummary | null {
  if (earnings.length === 0) return null

  const sum = (rows: Earning[]) => rows.reduce((total, { usd }) => total + (usd ?? 0), 0)
  const monthAgo = now.getTime() - MONTH_MS
  return {
    month: sum(earnings.filter(({ paidAt }) => Date.parse(paidAt) > monthAgo)),
    all: sum(earnings),
    since: earnings[0].paidAt,
    last: earnings[earnings.length - 1].paidAt,
    unpriced: [...new Set(earnings.filter(({ usd }) => usd === null).map(({ coin }) => coin))],
  }
}
