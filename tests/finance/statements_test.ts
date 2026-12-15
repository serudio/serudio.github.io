import assert from 'node:assert/strict'
import { readStatement, nextStep, START, type Source } from '../../supabase/functions/_shared/statements.ts'

const now = new Date('2026-12-15T06:00:00Z')
const DAY = 86_400_000
const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString()
const source = (over: Partial<Source> = {}): Source => ({ id: 'a', coveredFrom: START, coveredTo: now.toISOString(), spanDays: 31, lastAttemptAt: ago(1), lastError: null, ...over })
const days = (step: { from: Date; to: Date }) => (step.to.getTime() - step.from.getTime()) / DAY

Deno.test('a card never read starts with the latest month', () => {
  const step = nextStep([source({ coveredFrom: null, coveredTo: null, lastAttemptAt: null })], now)!
  assert.equal(step.to.getTime(), now.getTime())
  assert.equal(days(step), 31)
})

Deno.test('then goes back, month by month, as far as January and no further', () => {
  const back = nextStep([source({ coveredFrom: ago(31) })], now)!
  assert.equal(back.to.toISOString(), ago(31))
  assert.equal(days(back), 31)
  const last = nextStep([source({ coveredFrom: new Date(Date.parse(START) + 3 * DAY).toISOString() })], now)!
  assert.equal(last.from.toISOString(), new Date(START).toISOString())
  assert.equal(nextStep([source()], now), null)
})

Deno.test('each morning it reads the last days again, because held payments change', () => {
  const step = nextStep([source({ coveredTo: ago(1) })], now)!
  assert.equal(step.to.getTime(), now.getTime())
  assert.ok(step.from.getTime() < Date.parse(ago(10)))
  assert.equal(nextStep([source({ coveredTo: '2026-12-15T05:00:30Z' })], now), null)
})

Deno.test('after a long break nothing in between is skipped', () => {
  let card = source({ coveredTo: ago(80) })
  for (let i = 0; i < 10; i++) {
    const step = nextStep([card], now)
    if (!step) break
    assert.ok(step.from.getTime() <= Date.parse(card.coveredTo!))
    assert.ok(days(step) <= 31)
    card = { ...card, coveredTo: step.coveredTo.toISOString() }
  }
  assert.equal(card.coveredTo, now.toISOString())
})

Deno.test('today comes before history, and a shorter span still moves on', () => {
  const step = nextStep([source({ id: 'old', coveredFrom: ago(31), lastAttemptAt: ago(3) }), source({ id: 'new', coveredTo: ago(1) })], now)!
  assert.equal(step.id, 'new')
  const short = nextStep([source({ coveredTo: ago(20), spanDays: 1 })], now)!
  assert.ok(short.coveredTo.getTime() > Date.parse(ago(20)))
})

Deno.test('never twice in a minute, and an hour apart after a failure', () => {
  const just = new Date(now.getTime() - 30_000).toISOString()
  assert.equal(nextStep([source({ id: 'b', lastAttemptAt: just }), source({ coveredTo: ago(1) })], now), null)
  const failed = source({ coveredTo: ago(1), lastError: 'key_rejected', lastAttemptAt: new Date(now.getTime() - 600_000).toISOString() })
  assert.equal(nextStep([failed], now), null)
  assert.ok(nextStep([{ ...failed, lastAttemptAt: ago(0.1) }], now))
})

const item = (over: Record<string, unknown> = {}) => ({ id: 'p1', time: 1765749600, description: 'Сільпо\nКиїв', mcc: 5411, hold: true, amount: -12345, operationAmount: -300, currencyCode: 978, comment: 'private', counterName: 'Somebody', counterIban: 'UA73', balance: 1, ...over })
function bank(reply: unknown, status = 200) {
  const calls: { url: string; init?: RequestInit }[] = []
  const fetcher = ((url: string, init?: RequestInit) => { calls.push({ url: String(url), init }); return Promise.resolve(reply instanceof Response ? reply : Response.json(reply, { status })) }) as typeof fetch
  return { calls, read: () => readStatement('secret-token', 'card-1', new Date(1000_000), new Date(2000_000), fetcher) }
}

Deno.test('a payment keeps only what spending needs', async () => {
  const { read, calls } = bank([item()])
  assert.deepEqual(await read(), [{ id: 'p1', paid_at: '2025-12-14T22:00:00.000Z', day: '2025-12-15', amount: '-123.45', mcc: 5411, description: 'Сільпо Київ', hold: true }])
  assert.deepEqual(calls.map(({ url, init }) => [url, init?.method ?? 'GET']), [['https://api.monobank.ua/personal/statement/card-1/1000/2000', 'GET']])
})

Deno.test('a reply cut short at the bank\'s limit is not taken for the whole', async () => {
  assert.equal(await bank(Array.from({ length: 500 }, (_, i) => item({ id: String(i) }))).read(), null)
})

Deno.test('what goes wrong with a statement is told apart', async () => {
  for (const [status, code] of [[403, 'key_rejected'], [429, 'provider_unavailable'], [500, 'provider_unavailable']] as const) await assert.rejects(bank({}, status).read(), { code })
  for (const bad of [{}, [item({ amount: 1.5 })], [item({ id: '' })], [item({ time: 'x' })]]) await assert.rejects(bank(bad).read(), { code: 'bad_reply' })
})
