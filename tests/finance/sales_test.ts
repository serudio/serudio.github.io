import assert from 'node:assert/strict'
import { earnedSummary } from '../../src/lib/finance/earnings.ts'
import { categoriesOf, inCategory, inDollars, sameCategory, parseRate, salesTotal, suggestedRate, type Sale } from '../../src/lib/finance/sales.ts'
import type { Rate } from '../../src/lib/finance/total.ts'

const rates: Rate[] = [
  { day: '2026-12-01', currency: 'USD', uah: 45 }, { day: '2026-12-01', currency: 'EUR', uah: 50 },
  { day: '2026-12-10', currency: 'USD', uah: 46 },
]
const sale = (over: Partial<Sale>): Sale =>
  ({ id: 'x', item: 'Bike', amount: 4500, currency: 'UAH', soldOn: '2026-12-02', rate: 45, category: null, ...over })

Deno.test('a sale is worth its amount at its own rate', () => {
  assert.equal(inDollars(sale({})), 100)
  assert.equal(inDollars(sale({ amount: 20, currency: 'USD', rate: 1 })), 20)
})

Deno.test('the suggested rate is how much of the currency made a dollar that day', () => {
  assert.equal(suggestedRate(rates, 'UAH', '2026-12-05'), 45)
  assert.equal(suggestedRate(rates, 'UAH', '2026-12-10'), 46)
  assert.equal(suggestedRate(rates, 'EUR', '2026-12-05'), 0.9)
  assert.equal(suggestedRate([], 'USD', '2026-12-05'), 1)
})

Deno.test('a day from before the first saved rate gets no suggestion, not a wrong one', () => {
  assert.equal(suggestedRate(rates, 'UAH', '2026-11-30'), null)
  assert.equal(suggestedRate(rates, 'EUR', '2026-11-30'), null)
})

Deno.test('the year adds up in dollars and in what was really received in hryvnia', () => {
  const sales = [sale({}), sale({ amount: 9200, rate: 46 }), sale({ soldOn: '2025-12-31' })]
  assert.deepEqual(salesTotal(sales, 2026, rates), { usd: 300, uah: 13700 })
})

Deno.test('a sale in another currency turns into hryvnia at the rate of its day', () => {
  const sales = [sale({ amount: 10, currency: 'EUR', rate: 0.5 }), sale({ amount: 10, currency: 'USD', rate: 1, soldOn: '2026-12-11' })]
  assert.deepEqual(salesTotal(sales, 2026, rates), { usd: 30, uah: 20 * 45 + 10 * 46 })
})

Deno.test('without a rate the hryvnia sum is left out, not guessed', () => {
  assert.deepEqual(salesTotal([sale({ amount: 10, currency: 'USD', rate: 1 })], 2026, []), { usd: 10, uah: null })
})

Deno.test('a rate can have more decimals than money can', () => {
  assert.equal(parseRate('45,3354'), 45.3354)
  assert.equal(parseRate('0.9293'), 0.9293)
  for (const text of ['', '0', '-1', 'abc', '1e3', '1.2.3']) assert.equal(parseRate(text), null, text)
})

const paid = (paidAt: string, usd: number | null, coin = 'USDT') => ({ paidAt, usd, coin })
const now = new Date('2026-12-15T10:00:00Z')

Deno.test('earnings are summed for 30 days and for all time', () => {
  assert.deepEqual(
    earnedSummary([paid('2026-10-01T00:30:00Z', 5), paid('2026-12-01T00:30:00Z', 2), paid('2026-12-15T00:30:00Z', 1)], now),
    { month: 3, all: 8, since: '2026-10-01T00:30:00Z', last: '2026-12-15T00:30:00Z', unpriced: [] },
  )
})

Deno.test('coins without a price are named rather than passed over', () => {
  assert.deepEqual(earnedSummary([paid('2026-12-01T00:30:00Z', null, 'ODD'), paid('2026-12-02T00:30:00Z', null, 'ODD')], now)?.unpriced, ['ODD'])
})

Deno.test('no payouts is no summary', () => assert.equal(earnedSummary([], now), null))

Deno.test('categories are listed once each, in order, without the blanks', () => {
  const sales = [sale({ category: 'Tech' }), sale({ category: 'Books' }), sale({ category: 'Tech' }), sale({})]
  assert.deepEqual(categoriesOf(sales), ['Books', 'Tech'])
})

Deno.test('the filter keeps one category, the ones without, or everything', () => {
  const sales = [sale({ id: '1', category: 'Tech' }), sale({ id: '2' }), sale({ id: '3', category: 'Books' })]
  const ids = (filter: Parameters<typeof inCategory>[1]) => inCategory(sales, filter).map(({ id }) => id)
  assert.deepEqual(ids({ show: 'all' }), ['1', '2', '3'])
  assert.deepEqual(ids({ show: 'category', name: 'Tech' }), ['1'])
  assert.deepEqual(ids({ show: 'none' }), ['2'])
})

Deno.test('a category typed again in other capitals is the same category', () => {
  assert.equal(sameCategory(['Tech', 'Одяг'], ' tech '), 'Tech')
  assert.equal(sameCategory(['Tech', 'Одяг'], 'одяг'), 'Одяг')
  assert.equal(sameCategory(['Tech'], 'Books '), 'Books')
  assert.equal(sameCategory(['Tech'], '  '), null)
})
