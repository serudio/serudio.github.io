import assert from 'node:assert/strict'
import { SyncError, type Balance, type SyncErrorCode } from '../../supabase/functions/_shared/bybit.ts'
import { isAllowed } from '../../supabase/functions/finance-sync/caller.ts'
import { kyivDay, runSync, type Store } from '../../supabase/functions/finance-sync/sync.ts'

const balance: Balance = {
  total: '12.34',
  parts: [{ name: 'earn', amount: '12.34' }],
  keyExpiresAt: '2027-03-01T00:00:00Z',
}
const now = () => new Date('2026-12-15T22:30:00Z')

function recordingStore() {
  const calls: unknown[][] = []
  const store: Store = {
    recordAttempt: (at) => Promise.resolve(void calls.push(['attempt', at])),
    saveSuccess: (row) => Promise.resolve(void calls.push(['success', row])),
    saveFailure: (code) => Promise.resolve(void calls.push(['failure', code])),
  }
  return { store, calls }
}

Deno.test('a sync after midnight in Kyiv belongs to the new Kyiv day, winter and summer', () => {
  assert.equal(kyivDay(new Date('2026-12-15T21:59:00Z')), '2026-12-15')
  assert.equal(kyivDay(new Date('2026-12-15T22:30:00Z')), '2026-12-16')
  assert.equal(kyivDay(new Date('2026-07-15T20:30:00Z')), '2026-07-15')
  assert.equal(kyivDay(new Date('2026-07-15T21:30:00Z')), '2026-07-16')
})

Deno.test('a good read is saved under the Kyiv day', async () => {
  const { store, calls } = recordingStore()
  assert.deepEqual(await runSync(store, () => Promise.resolve(balance), now), { status: 'ok' })
  assert.deepEqual(calls, [
    ['attempt', '2026-12-15T22:30:00.000Z'],
    ['success', {
      day: '2026-12-16',
      takenAt: '2026-12-15T22:30:00.000Z',
      amount: '12.34',
      parts: balance.parts,
      keyExpiresAt: balance.keyExpiresAt,
      asOf: null,
    }],
  ])
})

Deno.test('a failed read keeps its reason and saves no balance', async () => {
  const { store, calls } = recordingStore()
  const result = await runSync(store, () => Promise.reject(new SyncError('key_expired')), now)
  assert.deepEqual(result, { status: 'error', code: 'key_expired' })
  assert.deepEqual(calls.map(([name]) => name), ['attempt', 'failure'])
  assert.equal(calls[1][1], 'key_expired')
})

Deno.test('an unexpected error gives nothing of itself away', async () => {
  const { store, calls } = recordingStore()
  const result = await runSync(store, () => Promise.reject(new Error('key=abc')), now)
  assert.deepEqual(result, { status: 'error', code: 'provider_unavailable' satisfies SyncErrorCode })
  assert.ok(!JSON.stringify([result, calls]).includes('abc'))
})

Deno.test('a balance that could not be saved is not reported as a success', async () => {
  const { store } = recordingStore()
  store.saveSuccess = () => Promise.reject(new Error('database down'))
  await assert.rejects(runSync(store, () => Promise.resolve(balance), now))
})

const never = () => Promise.reject(new Error('should not ask'))
const yes = () => Promise.resolve(true)
const no = () => Promise.resolve(false)

Deno.test('the schedule gets in with the right secret', async () => {
  assert.equal(await isAllowed(new Headers({ 'x-sync-secret': 'right' }), 'right', never), true)
})

Deno.test('a wrong secret is refused', async () => {
  for (const given of ['wrong', 'righ', 'right2', '']) {
    assert.equal(await isAllowed(new Headers({ 'x-sync-secret': given }), 'right', no), false, given)
  }
})

Deno.test('an unset server secret lets nobody in', async () => {
  for (const secret of [undefined, '']) {
    assert.equal(await isAllowed(new Headers({ 'x-sync-secret': '' }), secret, no), false)
    assert.equal(await isAllowed(new Headers(), secret, no), false)
  }
})

Deno.test('the owner gets in, another signed-in visitor does not', async () => {
  const headers = new Headers({ authorization: 'Bearer token' })
  assert.equal(await isAllowed(headers, 'right', yes), true)
  assert.equal(await isAllowed(headers, 'right', no), false)
})

Deno.test('someone with no session is refused without asking the database', async () => {
  assert.equal(await isAllowed(new Headers(), 'right', never), false)
})

Deno.test('a balance from a report keeps the day the report is for', async () => {
  const { store, calls } = recordingStore()
  await runSync(store, () => Promise.resolve({ ...balance, asOf: '2026-12-14' }), now)
  const saved = calls[1][1] as { day: string; asOf: string }
  assert.deepEqual([saved.day, saved.asOf], ['2026-12-16', '2026-12-14'])
})
