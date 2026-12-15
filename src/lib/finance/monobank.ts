/**
 * monobank's current exchange rates. Public, so the page asks for them
 * itself: no key, and nothing about the owner is sent.
 */

const RATES_URL = 'https://api.monobank.ua/bank/currency'
const REQUEST_TIMEOUT_MS = 8_000
/** monobank refreshes these about this often, and refuses frequent callers. */
const KEEP_MS = 5 * 60 * 1000
const HRYVNIA = 980
const DOLLAR = 840
const EURO = 978

/** In hryvnia, from the bank's side: it sells dollars and buys euros. */
export interface LiveRates {
  usdSell: number
  eurBuy: number
}

export function parseLiveRates(reply: unknown): LiveRates {
  const rows: Record<string, unknown>[] = Array.isArray(reply) ? reply : []
  const find = (currency: number, side: 'rateBuy' | 'rateSell'): number => {
    const value = rows.find(
      (row) => row.currencyCodeA === currency && row.currencyCodeB === HRYVNIA,
    )?.[side]
    if (typeof value !== 'number' || !(value > 0)) throw new Error('monobank reply not understood')
    return value
  }
  return { usdSell: find(DOLLAR, 'rateSell'), eurBuy: find(EURO, 'rateBuy') }
}

let saved: { at: number; rates: Promise<LiveRates | null> } | null = null

/** Null when monobank cannot be reached. Shared, so two forms ask once. */
export function getLiveRates(): Promise<LiveRates | null> {
  if (!saved || Date.now() - saved.at > KEEP_MS) {
    saved = {
      at: Date.now(),
      rates: fetch(RATES_URL, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
        .then((response) => response.json())
        .then(parseLiveRates)
        .catch(() => null),
    }
  }
  return saved.rates
}
