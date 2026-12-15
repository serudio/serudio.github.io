import assert from 'node:assert/strict'
import type { Snapshot } from '../../src/lib/finance/history.ts'
import {
  parseAmount,
  rateOn,
  totalChange,
  totalHistory,
  type Holding,
  type Rate,
} from '../../src/lib/finance/total.ts'

const at = (day: string, amount: number): Snapshot => ({ day, amount, parts: [], takenAt: `${day}T05:00:00Z` })
const holding = (currency: string, ...snapshots: Snapshot[]): Holding => ({ currency, snapshots })
const rates: Rate[] = [
  { day: '2026-12-01', currency: 'USD', uah: 45 },
  { day: '2026-12-10', currency: 'USD', uah: 46 },
  { day: '2026-12-01', currency: 'EUR', uah: 50 },
]

Deno.test('a day uses its own rate, or the last one before it', () => {
  assert.equal(rateOn(rates, 'USD', '2026-12-10'), 46)
  assert.equal(rateOn(rates, 'USD', '2026-12-09'), 45)
})

Deno.test('a day from before any rate uses the earliest one', () => {
  assert.equal(rateOn(rates, 'USD', '2026-11-01'), 45)
})

Deno.test('hryvnia needs no rate, and an unknown currency has none', () => {
  assert.equal(rateOn([], 'UAH', '2026-12-10'), 1)
  assert.equal(rateOn(rates, 'GBP', '2026-12-10'), null)
})

Deno.test('the total adds every currency in dollars', () => {
  const holdings = [
    holding('USD', at('2026-12-10', 100)),
    holding('EUR', at('2026-12-10', 23)),
    holding('UAH', at('2026-12-10', 92)),
  ]
  assert.deepEqual(totalHistory(holdings, rates), [{ day: '2026-12-10', amount: 100 + 25 + 2 }])
})

Deno.test('cash typed in once counts on every later day', () => {
  const holdings = [
    holding('USD', at('2026-12-01', 1), at('2026-12-02', 1), at('2026-12-03', 1)),
    holding('UAH', at('2026-12-02', 90)),
  ]
  assert.deepEqual(totalHistory(holdings, rates), [
    { day: '2026-12-01', amount: 1 },
    { day: '2026-12-02', amount: 3 },
    { day: '2026-12-03', amount: 3 },
  ])
})

Deno.test('with a rate missing there is no total, rather than one that leaves money out', () => {
  assert.equal(totalHistory([holding('GBP', at('2026-12-01', 1))], rates), null)
  assert.equal(totalHistory([holding('UAH', at('2026-12-01', 1))], []), null)
})

Deno.test('dollars, and a place with nothing in it yet, need no rate', () => {
  assert.deepEqual(totalHistory([holding('GBP'), holding('USD', at('2026-12-01', 5))], []), [
    { day: '2026-12-01', amount: 5 },
  ])
})

Deno.test('entering cash for the first time is not a gain', () => {
  const holdings = [
    holding('USD', at('2026-12-01', 100), at('2026-12-31', 130)),
    holding('UAH', at('2026-12-31', 5000)),
  ]
  assert.deepEqual(totalChange(holdings, rates), {
    amount: 30, since: '2026-12-01', until: '2026-12-31', full: true,
  })
})

Deno.test('changing cash that was already there does count', () => {
  const holdings = [
    holding('USD', at('2026-12-01', 100), at('2026-12-31', 100)),
    holding('USD', at('2026-12-01', 50), at('2026-12-20', 20)),
  ]
  assert.equal(totalChange(holdings, rates)?.amount, -30)
})

Deno.test('one day is no change', () => {
  assert.equal(totalChange([holding('UAH', at('2026-12-01', 1))], rates), null)
})

Deno.test('amounts can be typed the way people write them', () => {
  for (const [text, expected] of [
    ['500', 500], ['1 200', 1200], ['1 200,50', 1200.5], ['20.5', 20.5], ['0', 0], [' 7 ', 7],
    ['1,200.50', 1200.5], ['1.200,50', 1200.5],
  ] as const) {
    assert.equal(parseAmount(text), expected, text)
  }
})

Deno.test('a blank is nothing, and anything else is refused', () => {
  assert.equal(parseAmount(''), null)
  assert.equal(parseAmount('  '), null)
  for (const text of ['abc', '-5', '1e5', '5 usd', '1.2.3', '1,200', '1.200', ',', '9999999999999']) {
    assert.ok(Number.isNaN(parseAmount(text)), text)
  }
})
