import { get, SyncError, type Credentials } from './bybit.ts'

/**
 * What Bybit Earn has paid out, each payout valued in dollars on its day.
 *
 * Only call this after readBybit() has succeeded: that is what confirms
 * the key is read-only. Covers Easy Earn and On-Chain Earn; Bybit reports
 * fixed-term and structured products elsewhere and in other shapes.
 */

const DAY_MS = 86_400_000
/** The most Bybit accepts in one request. */
const WINDOW_MS = 7 * DAY_MS
/** Documented as the limit, though older payouts are often still served. */
const PROMISED_MS = 90 * DAY_MS
const EMPTY_WINDOWS_TO_STOP = 4
const MAX_WINDOWS = 260
const MAX_PAGES = 50
const CATEGORIES = ['FlexibleSaving', 'OnChain']
const DOLLAR_COINS = ['USDT', 'USDC', 'USD', 'USDE', 'DAI']
const PRICES_URL = 'https://api.bybit.com/v5/market/kline'
const UNKNOWN_SYMBOL = 10001
const REQUEST_TIMEOUT_MS = 15_000

export interface Payout {
  id: string
  paidAt: string
  coin: string
  /** A decimal string, as Bybit gives it. */
  amount: string
  /** Null when Bybit has no price for the coin. */
  usd: number | null
}

type Unpriced = Omit<Payout, 'usd'>

export function parsePayouts(result: unknown, category: string): Unpriced[] {
  const reply = (result ?? {}) as Record<string, unknown>
  // Documented as "list" in the table and "yield" in the example.
  const rows = reply.list ?? reply.yield
  if (!Array.isArray(rows)) throw new SyncError('bad_reply')

  return rows
    .filter((row) => row?.status === 'Success')
    .map(({ id, coin, amount, createdAt }) => {
      const at = Number(createdAt)
      const usable = id && typeof coin === 'string' && coin !== '' &&
        typeof amount === 'string' && amount.trim() !== '' && Number.isFinite(Number(amount)) && at > 0
      if (!usable) throw new SyncError('bad_reply')
      return { id: `${category}:${id}`, coin, amount, paidAt: new Date(at).toISOString() }
    })
}

async function readWindow(
  credentials: Credentials,
  category: string,
  start: number,
  end: number,
  fetcher: typeof fetch,
  now: () => number,
): Promise<Unpriced[]> {
  const payouts: Unpriced[] = []
  let cursor = ''
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({
      category,
      startTime: String(start),
      endTime: String(end),
      limit: '100',
      ...(cursor && { cursor }),
    })
    const result = await get(credentials, '/v5/earn/yield', query.toString(), fetcher, now)
    payouts.push(...parsePayouts(result, category))
    cursor = String((result as { nextPageCursor?: string }).nextPageCursor ?? '')
    if (!cursor) return payouts
  }
  throw new SyncError('bad_reply')
}

/** The coin's price at the start of each day, or null if Bybit has none. */
async function readPrices(
  coin: string,
  from: number,
  to: number,
  fetcher: typeof fetch,
): Promise<Map<string, number> | null> {
  const query = new URLSearchParams({
    category: 'spot',
    symbol: `${coin}USDT`,
    interval: 'D',
    start: String(from - DAY_MS),
    end: String(to),
    limit: '1000',
  })
  let body: { retCode?: number; result?: { list?: string[][] } }
  try {
    const response = await fetcher(`${PRICES_URL}?${query}`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    body = await response.json()
  } catch {
    throw new SyncError('provider_unavailable')
  }
  if (body.retCode === UNKNOWN_SYMBOL) return null
  if (body.retCode !== 0 || !Array.isArray(body.result?.list)) {
    throw new SyncError('provider_unavailable')
  }
  return new Map(
    body.result.list.map(([start, open]) => [
      new Date(Number(start)).toISOString().slice(0, 10),
      Number(open),
    ]),
  )
}

async function addPrices(payouts: Unpriced[], fetcher: typeof fetch): Promise<Payout[]> {
  const prices = new Map<string, Map<string, number> | null>()
  for (const coin of new Set(payouts.map((payout) => payout.coin))) {
    if (DOLLAR_COINS.includes(coin)) continue
    const times = payouts.filter((payout) => payout.coin === coin).map(({ paidAt }) => Date.parse(paidAt))
    prices.set(coin, await readPrices(coin, Math.min(...times), Math.max(...times), fetcher))
  }
  return payouts.map((payout) => {
    const price = DOLLAR_COINS.includes(payout.coin)
      ? 1
      : prices.get(payout.coin)?.get(payout.paidAt.slice(0, 10))
    return { ...payout, usd: price && price > 0 ? Number(payout.amount) * price : null }
  })
}

/**
 * Payouts since the last one saved, or as far back as there are any when
 * none is. It reads a week more than it has to, for a payout that was
 * still pending last time. All or nothing: half a history that was then
 * taken for a whole one would never be filled in.
 */
export async function readPayouts(
  credentials: Credentials,
  lastPaidAt: number | null,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<Payout[]> {
  const today = now()
  const payouts: Unpriced[] = []

  for (const category of CATEGORIES) {
    let empty = 0
    for (let index = 0; index < MAX_WINDOWS && empty < EMPTY_WINDOWS_TO_STOP; index++) {
      const end = today - index * WINDOW_MS
      const start = end - WINDOW_MS + 1
      if (lastPaidAt !== null && end < lastPaidAt - WINDOW_MS) break

      let found: Unpriced[]
      try {
        found = await readWindow(credentials, category, start, end, fetcher, now)
      } catch (error) {
        if (lastPaidAt === null && start < today - PROMISED_MS) break
        throw error
      }
      payouts.push(...found)
      // Only a first read is looking for where the history begins.
      if (lastPaidAt === null) empty = found.length > 0 ? 0 : empty + 1
    }
  }
  return addPrices(payouts, fetcher)
}
