import assert from 'node:assert/strict'
import { readMonobank } from '../../supabase/functions/_shared/monobank.ts'
import { isTooSoon } from '../../supabase/functions/finance-sync/sync.ts'

const DAY = '2026-12-15'
const account = (over: Record<string, unknown>) =>
  ({ id: 'acc', type: 'black', currencyCode: 980, balance: 0, creditLimit: 0, maskedPan: ['537541******1234'], iban: 'UA733220010000026201234567890', ...over })

function bank(client: unknown, options: { status?: number; ratesDown?: boolean } = {}) {
  const calls: { url: URL; init?: RequestInit }[] = []
  const fetcher = ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    calls.push({ url, init })
    if (url.hostname === 'bank.gov.ua') {
      return options.ratesDown ? Promise.reject(new Error('down')) : Promise.resolve(Response.json([
        { r030: 840, cc: 'USD', rate: 45 }, { r030: 978, cc: 'EUR', rate: 50 }, { r030: 985, cc: 'PLN', rate: 12 },
      ]))
    }
    return Promise.resolve(client instanceof Response ? client : Response.json(client, { status: options.status ?? 200 }))
  }) as typeof fetch
  return { calls, read: () => readMonobank('secret-token', DAY, fetcher) }
}
const client = (accounts: unknown[], jars?: unknown[]) => ({ name: 'Somebody', accounts, jars })

Deno.test('the credit limit is the bank\'s money, so it is taken off', async () => {
  const { read } = bank(client([account({ balance: 1_500_050, creditLimit: 1_000_000 })]))
  const { total, parts, keyExpiresAt } = await read()
  assert.deepEqual({ total, parts, keyExpiresAt }, {
    total: '5000.50',
    parts: [{ kind: 'card', name: 'black', amount: '5000.50', currency: 'UAH' }],
    keyExpiresAt: null,
  })
})

Deno.test('used credit is a debt', async () => {
  const { read } = bank(client([account({ balance: 900_000, creditLimit: 1_000_000 })]))
  assert.equal((await read()).total, '-1000.00')
})

Deno.test('every currency is added in hryvnia and listed in its own', async () => {
  const { read } = bank(client(
    [account({ balance: 10_000 }), account({ type: 'white', currencyCode: 840, balance: 20_000 }), account({ type: 'fop', currencyCode: 978, balance: 1_000 })],
    [{ id: 'j', title: 'Vacation', currencyCode: 980, balance: 5_000 }],
  ))
  const { total, parts } = await read()
  assert.equal(total, String((100 + 200 * 45 + 10 * 50 + 50).toFixed(2)))
  assert.deepEqual(parts, [
    { kind: 'card', name: 'black', amount: '100.00', currency: 'UAH' },
    { kind: 'card', name: 'white', amount: '200.00', currency: 'USD' },
    { kind: 'fop', name: 'fop', amount: '10.00', currency: 'EUR' },
    { kind: 'jar', name: 'Vacation', amount: '50.00', currency: 'UAH' },
  ])
})

Deno.test('empty accounts are left out, and need no rate', async () => {
  const { read, calls } = bank(client([account({ balance: 100 }), account({ currencyCode: 840 })]), { ratesDown: true })
  assert.equal((await read()).parts.length, 1)
  assert.equal(calls.length, 1)
})

Deno.test('someone without jars, or with nothing at all, is fine', async () => {
  assert.equal((await bank(client([])).read()).total, '0.00')
})

Deno.test('accounts of clients they keep books for are not theirs', async () => {
  const { read } = bank({ ...client([]), managedClients: [{ accounts: [account({ type: 'fop', balance: 999 })] }] })
  assert.deepEqual((await read()).parts, [])
})

Deno.test('no card number, IBAN, name or account id is kept', async () => {
  const { total, parts } = await bank(client([account({ balance: 100 })])).read()
  const kept = JSON.stringify({ total, parts })
  for (const secret of ['537541', 'UA73', 'Somebody', 'acc', 'secret-token']) assert.ok(!kept.includes(secret), secret)
})

Deno.test('only the balance is asked for, with a GET', async () => {
  const { read, calls } = bank(client([account({ balance: 100 })]))
  await read()
  assert.deepEqual(calls.map(({ url, init }) => [url.href, init?.method ?? 'GET']), [['https://api.monobank.ua/personal/client-info', 'GET']])
  assert.equal(new Headers(calls[0].init?.headers).get('x-token'), 'secret-token')
})

Deno.test('what goes wrong is told apart', async () => {
  for (const [status, code] of [[403, 'key_rejected'], [401, 'key_rejected'], [429, 'provider_unavailable'], [500, 'provider_unavailable']] as const) {
    await assert.rejects(bank({ errorDescription: 'x' }, { status }).read(), { code })
  }
  for (const bad of [{}, client([account({ balance: 'x' })]), client([account({ creditLimit: undefined, balance: 5 })]), client([account({ balance: 1.5 })])]) {
    await assert.rejects(bank(bad).read(), { code: 'bad_reply' })
  }
  await assert.rejects(bank(new Response('<html>')).read(), { code: 'bad_reply' })
})

Deno.test('money in another currency without a rate is a failure, not left out', async () => {
  const usd = client([account({ currencyCode: 840, balance: 100 })])
  await assert.rejects(bank(usd, { ratesDown: true }).read(), { code: 'provider_unavailable' })
  await assert.rejects(bank(client([account({ currencyCode: 999, balance: 100 })])).read(), { code: 'provider_unavailable' })
})

Deno.test('monobank is not asked twice within its minute', () => {
  const now = new Date('2026-12-15T10:01:00Z')
  assert.equal(isTooSoon('2026-12-15T10:00:30Z', now), true)
  assert.equal(isTooSoon('2026-12-15T09:59:50Z', now), false)
  assert.equal(isTooSoon(null, now), false)
})

Deno.test('the cards and jars to read spending from are listed, empty ones too', async () => {
  const { sources } = await bank(client(
    [account({ id: 'a' }), account({ id: 'f', type: 'fop' }), account({ id: 'p', currencyCode: 985 }), account({ id: 'u', currencyCode: 840 })],
    [{ id: 'j', title: 'Vacation', currencyCode: 980, balance: 0 }],
  )).read()
  assert.deepEqual(sources, [
    { id: 'a', kind: 'card', currency: 'UAH' },
    { id: 'u', kind: 'card', currency: 'USD' },
    { id: 'j', kind: 'jar', currency: 'UAH' },
  ])
})

Deno.test('an id that could lead a request elsewhere is refused', async () => {
  await assert.rejects(bank(client([account({ id: '../webhook' })])).read(), { code: 'bad_reply' })
})
