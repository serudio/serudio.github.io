import type { LiveRates } from './monobank.ts'
import { rateOn, type Rate } from './total.ts'

/** Something sold: what was received for it, and the dollar rate then. */
export interface Sale {
  id: string
  item: string
  amount: number
  currency: string
  soldOn: string
  /** How much of the currency made one dollar. */
  rate: number
  category: string | null
}

export type CategoryFilter = { show: 'all' } | { show: 'none' } | { show: 'category'; name: string }

export function inDollars({ amount, rate }: Pick<Sale, 'amount' | 'rate'>): number {
  return amount / rate
}

/**
 * The National Bank's rate for that day.
 * Null for a day before the first one saved: a later day's rate would
 * look right and not be.
 */
export function suggestedRate(rates: Rate[], currency: string, day: string): number | null {
  if (currency === 'USD') return 1

  const known = (code: string) =>
    code === 'UAH' || rates.some((rate) => rate.currency === code && rate.day <= day)
  const dollar = rateOn(rates, 'USD', day)
  const own = rateOn(rates, currency, day)
  if (!known('USD') || !known(currency) || dollar === null || own === null) return null
  return Number((dollar / own).toFixed(4))
}

/**
 * The rate to start a sale with, for the owner to change: what it would
 * cost to turn the money into dollars at monobank now. monobank has no
 * past rates, so an earlier day gets the National Bank's, as does today
 * when monobank cannot be reached (live is null). Undefined means still
 * being asked: nothing yet, rather than a number that then changes.
 */
export function saleRate(
  currency: string,
  day: string,
  today: string,
  live: LiveRates | null | undefined,
  rates: Rate[],
): { rate: number; source: 'monobank' | 'nbu' } | null {
  if (day === today && currency !== 'USD') {
    if (live === undefined) return null
    if (live) {
      const own = currency === 'EUR' ? live.eurBuy : 1
      return { rate: Number((live.usdSell / own).toFixed(4)), source: 'monobank' }
    }
  }
  const rate = suggestedRate(rates, currency, day)
  return rate === null ? null : { rate, source: 'nbu' }
}

/**
 * What a year's sales brought in. Dollars at each sale's own rate.
 * Hryvnias as received, or at the rate of the day for other currencies;
 * null when there is no rate at all.
 */
export function salesTotal(
  sales: Sale[],
  year: number,
  rates: Rate[],
): { usd: number; uah: number | null } {
  let usd = 0
  let uah: number | null = 0
  for (const sale of sales) {
    if (!sale.soldOn.startsWith(`${year}-`)) continue
    const dollars = inDollars(sale)
    usd += dollars

    const rate = rateOn(rates, 'USD', sale.soldOn)
    const hryvnias = sale.currency === 'UAH' ? sale.amount : rate === null ? null : dollars * rate
    uah = uah === null || hryvnias === null ? null : uah + hryvnias
  }
  return { usd, uah }
}

/** Null for anything that is not a positive number. */
export function parseRate(text: string): number | null {
  const compact = text.replace(/\s/g, '')
  if (!/^\d{1,6}([.,]\d{1,6})?$/.test(compact)) return null
  const rate = Number(compact.replace(',', '.'))
  return rate > 0 ? rate : null
}

export function categoriesOf(sales: Sale[]): string[] {
  return [...new Set(sales.flatMap(({ category }) => category ?? []))].sort((a, b) =>
    a.localeCompare(b),
  )
}

export function inCategory(sales: Sale[], filter: CategoryFilter): Sale[] {
  if (filter.show === 'all') return sales
  const wanted = filter.show === 'none' ? null : filter.name
  return sales.filter(({ category }) => category === wanted)
}

/** What was typed, in the spelling already in use if there is one. */
export function sameCategory(known: string[], typed: string): string | null {
  const name = typed.trim()
  if (name === '') return null
  return known.find((one) => one.toLowerCase() === name.toLowerCase()) ?? name
}
