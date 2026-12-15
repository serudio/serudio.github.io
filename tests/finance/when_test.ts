import assert from 'node:assert/strict'
import { formatAge } from '../../src/pages/finance/when.ts'

const now = new Date(2026, 11, 15, 10, 0)

Deno.test('a figure from today shows only its time', () => {
  assert.equal(formatAge(new Date(2026, 11, 15, 7, 5).toISOString(), now, 'en'), '07:05')
  assert.equal(formatAge(new Date(2026, 11, 15, 0, 5).toISOString(), now, 'en'), '00:05')
})

Deno.test('an older figure shows how old it is, counted in calendar days', () => {
  assert.equal(formatAge(new Date(2026, 11, 14, 23, 50).toISOString(), now, 'en'), 'yesterday')
  assert.equal(formatAge(new Date(2026, 11, 12, 7, 0).toISOString(), now, 'en'), '3 days ago')
})
