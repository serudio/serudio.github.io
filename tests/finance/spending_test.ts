import assert from 'node:assert/strict'
import { comparison, FIRST_DAY, knownSince, mccCategory, monthSpending, shopKey, sortPayments, type Payment } from '../../src/lib/finance/spending.ts'

const rates = [{ day: '2026-01-01', currency: 'USD', uah: 40 }, { day: '2026-01-01', currency: 'EUR', uah: 50 }]
let next = 0
const pay = (over: Partial<Payment>): Payment => ({ id: String(++next), source: 'black', paidAt: '2026-12-10T10:00:00Z', day: '2026-12-10', amount: -400, currency: 'UAH', mcc: 5411, description: 'АТБ', ...over })
const sorted = (payments: Payment[], rules: Record<string, string> = {}) => sortPayments(payments, new Map(Object.entries(rules)) as never, rates)
const only = (payments: Payment[], rules?: Record<string, string>) => sorted(payments, rules).map(({ category }) => category)

Deno.test('the shop type gives a payment its first category', () => {
  const expected = { 5411: 'groceries', 5812: 'eatingOut', 4121: 'transport', 5541: 'transport', 3005: 'travel', 7011: 'travel', 5912: 'health', 4900: 'bills', 4814: 'bills', 5732: 'shopping', 7832: 'fun', 8220: 'education', 8398: 'charity', 5712: 'home', 4829: 'people', 6011: 'cash', 1: 'unsorted' }
  for (const [mcc, category] of Object.entries(expected)) assert.equal(mccCategory(Number(mcc)), category, mcc)
})

Deno.test('the owner\'s choice for a shop beats its type, however it is written', () => {
  assert.equal(shopKey('  Нова   Пошта '), 'нова пошта')
  assert.deepEqual(only([pay({ description: 'НОВА ПОШТА' }), pay({})], { 'нова пошта': 'shopping' }), ['shopping', 'groceries'])
})

Deno.test('spending is in dollars and hryvnias at the day\'s rate', () => {
  const [uah, eur] = sorted([pay({}), pay({ currency: 'EUR', amount: -8 })])
  assert.deepEqual([uah.usd, uah.uah, eur.usd, eur.uah], [10, 400, 10, 400])
})

Deno.test('a move between own cards is left out, on both sides', () => {
  const out = { mcc: 4829, amount: -400, description: 'На білу картку' }
  const into = { mcc: 4829, amount: 400, source: 'white', paidAt: '2026-12-10T10:00:04Z', description: 'З чорної картки' }
  assert.deepEqual(only([pay(out), pay(into)]), ['own'])
  // To a card in another currency.
  assert.deepEqual(only([pay(out), pay({ ...into, currency: 'USD', amount: 9.9 })]), ['own'])
})

Deno.test('what only looks like an own transfer is still spending', () => {
  const out = { mcc: 4829, amount: -400 }
  const into = { mcc: 4829, amount: 400, source: 'white', paidAt: '2026-12-10T10:00:04Z' }
  for (const other of [{ ...into, source: 'black' }, { ...into, amount: 399 }, { ...into, paidAt: '2026-12-10T12:00:00Z' }, { ...into, currency: 'USD', amount: 400 }]) {
    assert.deepEqual(only([pay(out), pay(other)]), ['people'])
  }
  // One arrival answers for one departure only.
  assert.deepEqual(only([pay(out), pay(out), pay(into)]).sort(), ['own', 'people'])
})

Deno.test('a choice also decides for what was matched', () => {
  const out = pay({ mcc: 4829, description: 'Оренда' })
  const into = pay({ mcc: 4829, amount: 400, source: 'white' })
  assert.deepEqual(only([out, into], { оренда: 'home' }), ['home'])
})

Deno.test('money coming in is not spending, but a refund takes off', () => {
  const income = [pay({ mcc: 4829, amount: 5000 }), pay({ mcc: 1, amount: 7 }), pay({ mcc: 6011, amount: 7 })]
  assert.deepEqual(only(income), [])
  const month = monthSpending(sorted([pay({}), pay({ amount: 100 })]), '2026-12')
  assert.deepEqual([month.usd, month.categories[0].usd], [7.5, 7.5])
})

Deno.test('a month is added up by category, largest first, own transfers apart', () => {
  const month = monthSpending(sorted([
    pay({}), pay({ mcc: 5812, amount: -800 }), pay({ day: '2026-11-30' }), pay({ mcc: 4829, description: 'Собі' }),
  ], { собі: 'own' }), '2026-12')
  assert.deepEqual([month.usd, month.uah], [30, 1200])
  assert.deepEqual(month.categories.map(({ category, usd }) => [category, usd]), [['eatingOut', 20], ['groceries', 10]])
  assert.equal(month.own.length, 1)
})

Deno.test('no total when a rate is missing', () => {
  const entries = sortPayments([pay({})], new Map(), [])
  assert.equal(monthSpending(entries, '2026-12').usd, null)
})

Deno.test('this month is compared with the same days of the last one', () => {
  const entries = sorted([pay({ day: '2026-12-10' }), pay({ day: '2026-11-10', amount: -200 }), pay({ day: '2026-11-25', amount: -4000 })])
  assert.deepEqual(comparison(entries, '2026-12', '2026-12-15', '2026-01-01'), { difference: 5, partial: true })
  assert.deepEqual(comparison(entries, '2026-12', '2027-01-02', '2026-01-01'), { difference: -95, partial: false })
})

Deno.test('no comparison with a month that is not all there', () => {
  assert.equal(comparison(sorted([pay({})]), '2026-12', '2026-12-15', '2026-11-02'), null)
  assert.equal(comparison(sorted([pay({})]), '2026-12', '2026-12-15', null), null)
  assert.equal(comparison(sorted([]), '2026-01', '2026-12-15', '2026-01-01'), null)
})

Deno.test('the day from which every payment is known is the latest card\'s', () => {
  const january = '2025-12-31T22:00:00+00:00'
  assert.equal(knownSince([{ from: january }, { from: january }]), FIRST_DAY)
  // Read from the middle of a day, so only the next one is whole.
  assert.equal(knownSince([{ from: january }, { from: '2026-11-14T09:00:00Z' }]), '2026-11-15')
  assert.equal(knownSince([{ from: january }, { from: null }]), null)
  assert.equal(knownSince([]), null)
})
