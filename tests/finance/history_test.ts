import assert from 'node:assert/strict'
import {
  changeOver,
  inRange,
  isStale,
  keyDaysLeft,
  loadPages,
  segments,
  type Snapshot,
} from '../../src/lib/finance/history.ts'

const at = (day: string, amount = 1): Snapshot => ({ day, amount, parts: [], takenAt: `${day}T05:00:00Z` })
const days = (snapshots: Snapshot[]) => snapshots.map((snapshot) => snapshot.day)

Deno.test('the change is measured from the last figure on or before 30 days ago', () => {
  const history = [at('2026-11-20', 90), at('2026-11-28', 100), at('2026-12-05', 120), at('2026-12-31', 150)]
  assert.deepEqual(changeOver(history, '2026-12-31'), { amount: 50, since: '2026-11-28', full: true })
})

Deno.test('a figure from exactly 30 days ago counts', () => {
  assert.equal(changeOver([at('2026-12-01', 100), at('2026-12-31', 150)], '2026-12-31')?.full, true)
})

Deno.test('a short history is measured from its first day, and says so', () => {
  assert.deepEqual(changeOver([at('2026-12-20', 100), at('2026-12-31', 130)], '2026-12-31'), {
    amount: 30, since: '2026-12-20', full: false,
  })
})

Deno.test('one figure, or none, is no change to speak of', () => {
  assert.equal(changeOver([], '2026-12-31'), null)
  assert.equal(changeOver([at('2026-12-31')], '2026-12-31'), null)
  // The only figure is also the latest, however old it is.
  assert.equal(changeOver([at('2026-10-01')], '2026-12-31'), null)
})

Deno.test('a missing day breaks the line, a new year does not', () => {
  assert.deepEqual(segments([at('2026-12-10'), at('2026-12-11'), at('2026-12-13')]).map(days), [
    ['2026-12-10', '2026-12-11'], ['2026-12-13'],
  ])
  assert.equal(segments([at('2026-12-31'), at('2027-01-01')]).length, 1)
  assert.deepEqual(segments([]), [])
})

Deno.test('the clocks changing does not break the line', () => {
  assert.equal(segments([at('2027-03-27'), at('2027-03-28'), at('2027-03-29')]).length, 1)
  assert.equal(segments([at('2026-10-24'), at('2026-10-25'), at('2026-10-26')]).length, 1)
})

Deno.test('a range keeps its first day and drops the one before', () => {
  const history = [at('2020-01-01'), at('2025-12-30'), at('2025-12-31'), at('2026-11-30'), at('2026-12-01'), at('2026-12-31')]
  assert.deepEqual(days(inRange(history, 'month', '2026-12-31')), ['2026-12-01', '2026-12-31'])
  assert.deepEqual(days(inRange(history, 'year', '2026-12-31')), ['2025-12-31', '2026-11-30', '2026-12-01', '2026-12-31'])
  assert.equal(inRange(history, 'all', '2026-12-31').length, 6)
})

Deno.test('a balance is out of date after 36 hours', () => {
  const now = new Date('2026-12-15T12:00:00Z')
  assert.equal(isStale(null, now), true)
  assert.equal(isStale('2026-12-14T00:01:00Z', now), false)
  assert.equal(isStale('2026-12-13T23:59:00Z', now), true)
})

Deno.test('days left on a key are whole days, and never negative', () => {
  const now = new Date('2026-12-15T12:00:00Z')
  assert.equal(keyDaysLeft(null, now), null)
  assert.equal(keyDaysLeft('2026-12-30T00:00:00Z', now), 14)
  assert.equal(keyDaysLeft('2026-12-01T00:00:00Z', now), 0)
})

Deno.test('history longer than one page is read to the end, in order', async () => {
  const rows = Array.from({ length: 2500 }, (_, index) => index)
  let calls = 0
  const page = (from: number, to: number) => {
    calls++
    return Promise.resolve(rows.slice(from, to + 1))
  }
  assert.deepEqual(await loadPages(page, 1000), rows)
  assert.equal(calls, 3)

  calls = 0
  rows.length = 1000
  assert.equal((await loadPages(page, 1000)).length, 1000)
  assert.equal(calls, 2)
})
