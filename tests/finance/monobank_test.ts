import assert from 'node:assert/strict'
import { parseLiveRates } from '../../src/lib/finance/monobank.ts'
import { saleRate } from '../../src/lib/finance/sales.ts'
import type { Rate } from '../../src/lib/finance/total.ts'

const row = (a: number, rateBuy: unknown, rateSell: unknown, b = 980) => ({ currencyCodeA: a, currencyCodeB: b, rateBuy, rateSell })
const live = { usdSell: 46, eurBuy: 50 }
const rates: Rate[] = [
  { day: '2026-12-01', currency: 'USD', uah: 45 }, { day: '2026-12-01', currency: 'EUR', uah: 50 },
]
const today = '2026-12-15'

Deno.test('the hryvnia rates are picked out of the whole list', () => {
  const list = [row(978, 1.1, 1.2, 840), row(978, 50, 51), row(840, 45, 46), { currencyCodeA: 826, currencyCodeB: 980, rateCross: 60 }]
  assert.deepEqual(parseLiveRates(list), live)
})

Deno.test('a reply without usable rates is an error', () => {
  for (const bad of [null, {}, [], [row(840, 45, 46)], [row(840, 45, 0), row(978, 50, 51)], [row(840, 45, '46'), row(978, 50, 51)]]) {
    assert.throws(() => parseLiveRates(bad))
  }
})

Deno.test('today uses what monobank would sell a dollar for', () => {
  assert.deepEqual(saleRate('UAH', today, today, live, rates), { rate: 46, source: 'monobank' })
})

Deno.test('euros are sold to monobank first, then turned into dollars', () => {
  assert.deepEqual(saleRate('EUR', today, today, live, rates), { rate: 0.92, source: 'monobank' })
})

Deno.test('an earlier day uses the National Bank, as monobank has no history', () => {
  assert.deepEqual(saleRate('UAH', '2026-12-10', today, live, rates), { rate: 45, source: 'nbu' })
})

Deno.test('today falls back to the National Bank when monobank does not answer', () => {
  assert.deepEqual(saleRate('UAH', today, today, null, rates), { rate: 45, source: 'nbu' })
})

Deno.test('nothing is filled in while monobank is still being asked, or with no rate at all', () => {
  assert.equal(saleRate('UAH', today, today, undefined, rates), null)
  assert.equal(saleRate('UAH', '2025-01-01', today, live, rates), null)
})
