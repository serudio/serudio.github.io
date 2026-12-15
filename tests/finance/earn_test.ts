import assert from 'node:assert/strict'
import { parsePayouts, readPayouts } from '../../supabase/functions/_shared/bybitEarn.ts'

const DAY = 86_400_000
const NOW = Date.parse('2026-12-15T10:00:00Z')
const payout = (id: string, at: number, coin = 'USDT', amount = '0.5', status = 'Success') =>
  ({ id, coin, amount, status, createdAt: String(at) })

/** A Bybit that holds these payouts and answers the way the real one does. */
function bybit(
  payouts: ReturnType<typeof payout>[],
  options: { oldest?: number; pageSize?: number; prices?: Record<string, string>; priceCode?: number } = {},
) {
  const calls: URL[] = []
  const reply = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)))
  const fetcher = ((input: string | URL | Request) => {
    const url = new URL(String(input))
    calls.push(url)
    const query = url.searchParams
    if (url.pathname === '/v5/market/kline') {
      if (options.priceCode) return reply({ retCode: options.priceCode, result: {} })
      const list = Object.entries(options.prices ?? {}).map(([day, open]) => [String(Date.parse(day)), open])
      return reply({ retCode: 0, result: { list } })
    }
    const start = Number(query.get('startTime')), end = Number(query.get('endTime'))
    assert.ok(end - start <= 7 * DAY, 'Bybit refuses more than seven days')
    if (options.oldest && start < options.oldest) return reply({ retCode: 10001, result: {} })
    const all = query.get('category') === 'FlexibleSaving'
      ? payouts.filter((p) => Number(p.createdAt) >= start && Number(p.createdAt) <= end) : []
    const size = options.pageSize ?? 100
    const from = Number(query.get('cursor') ?? 0)
    return reply({ retCode: 0, result: { list: all.slice(from, from + size), nextPageCursor: from + size < all.length ? String(from + size) : '' } })
  }) as typeof fetch
  return { fetcher, calls, read: (since: number | null) => readPayouts({ key: 'k', secret: 's' }, since, fetcher, () => NOW) }
}

Deno.test('only payouts that went through are kept', () => {
  const rows = [payout('1', NOW), payout('2', NOW, 'USDT', '1', 'Pending'), payout('3', NOW, 'USDT', '1', 'Fail')]
  assert.deepEqual(parsePayouts({ list: rows }, 'FlexibleSaving').map((p) => p.id), ['FlexibleSaving:1'])
})

Deno.test('the list is read under either of the names Bybit gives it', () => {
  assert.equal(parsePayouts({ yield: [payout('1', NOW)] }, 'OnChain').length, 1)
})

Deno.test('a reply without a list, or with a broken amount or time, is an error', () => {
  for (const bad of [{}, { list: [payout('1', NOW, 'USDT', '')] }, { list: [{ ...payout('1', NOW), createdAt: 'x' }] }]) {
    assert.throws(() => parsePayouts(bad, 'OnChain'), { code: 'bad_reply' })
  }
})

Deno.test('the first read goes back until a month has nothing in it', async () => {
  const old = NOW - 120 * DAY
  const { read } = bybit([payout('new', NOW - DAY), payout('mid', NOW - 100 * DAY), payout('old', old)])
  // 100 days back is past an empty month, so it is out of reach; with steady payouts it is not.
  assert.deepEqual((await read(null)).map((p) => p.id), ['FlexibleSaving:new'])
  const steady = bybit(Array.from({ length: 120 }, (_, n) => payout(String(n), NOW - (n + 0.5) * DAY)))
  assert.equal((await steady.read(null)).length, 120)
})

Deno.test('being refused data older than three months ends the search', async () => {
  const steady = Array.from({ length: 200 }, (_, n) => payout(String(n), NOW - (n + 0.5) * DAY))
  const payouts = await bybit(steady, { oldest: NOW - 100 * DAY }).read(null)
  assert.ok(payouts.length >= 91 && payouts.length <= 100)
})

Deno.test('being refused recent data is a failure, so no hole is left', async () => {
  await assert.rejects(bybit([], { oldest: NOW - 20 * DAY }).read(null))
})

Deno.test('a later read only covers the time since the last payout, and a week more', async () => {
  const { read, calls } = bybit([payout('1', NOW - DAY)])
  await read(NOW - DAY)
  const starts = calls.map((url) => Number(url.searchParams.get('startTime')))
  assert.ok(Math.min(...starts) <= NOW - 8 * DAY)
  assert.ok(Math.min(...starts) > NOW - 16 * DAY)
})

Deno.test('every page is read', async () => {
  const many = Array.from({ length: 5 }, (_, n) => payout(String(n), NOW - DAY - n))
  assert.equal((await bybit(many, { pageSize: 2 }).read(NOW - DAY)).length, 5)
})

Deno.test('dollar coins count at face value and others at the price that day', async () => {
  const at = Date.parse('2026-12-14T00:30:00Z')
  const { read } = bybit([payout('1', at, 'USDT', '0.5'), payout('2', at, 'BTC', '0.001')], {
    prices: { '2026-12-14': '90000', '2026-12-13': '1' },
  })
  assert.deepEqual((await read(at)).map((p) => [p.coin, p.usd]).sort(), [['BTC', 90], ['USDT', 0.5]])
})

Deno.test('a coin Bybit has no price for is kept without a value', async () => {
  const { read } = bybit([payout('1', NOW - DAY, 'ODD')], { priceCode: 10001 })
  assert.equal((await read(NOW - DAY))[0].usd, null)
})

Deno.test('prices being down is a failure, so nothing is saved without its value', async () => {
  await assert.rejects(bybit([payout('1', NOW - DAY, 'BTC')], { priceCode: 10016 }).read(NOW - DAY))
})
