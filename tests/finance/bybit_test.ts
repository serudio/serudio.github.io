import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import {
  errorFor,
  parseKeyInfo,
  parseOverview,
  readBybit,
  sign,
  SyncError,
  type SyncErrorCode,
} from '../../supabase/functions/_shared/bybit.ts'

const credentials = { key: 'K', secret: 'S' }

function hasCode(code: SyncErrorCode) {
  return (error: unknown) => error instanceof SyncError && error.code === code
}

/** Answers each request in turn and remembers what was asked. */
function fakeBybit(...replies: (Response | Error)[]) {
  const requests: Request[] = []
  const fetcher = ((input: string | URL | Request, init?: RequestInit) => {
    requests.push(new Request(input, init))
    const reply = replies.shift()
    if (!reply) throw new Error('more requests than expected')
    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply)
  }) as typeof fetch
  return { fetcher, requests }
}

function reply(result: unknown, retCode = 0, status = 200) {
  return new Response(JSON.stringify({ retCode, retMsg: 'secret detail', result }), { status })
}

const readOnlyKey = { readOnly: 1, expiredAt: '2027-03-01T00:00:00Z' }
const overview = { totalEquity: '7', list: [{ accountType: 'UnifiedTradingAccount', totalEquity: '7' }] }

Deno.test('the signature covers timestamp, key, window and query', async () => {
  assert.equal(
    await sign(credentials, 1700000000000, 5000, 'a=1'),
    createHmac('sha256', 'S').update('1700000000000K5000a=1').digest('hex'),
  )
})

Deno.test('a key that can do more than read is refused', () => {
  assert.throws(() => parseKeyInfo({ readOnly: 0 }), hasCode('key_not_read_only'))
})

Deno.test('a key that does not say it is read-only is refused', () => {
  assert.throws(() => parseKeyInfo({}), hasCode('key_not_read_only'))
  assert.throws(() => parseKeyInfo(null), hasCode('key_not_read_only'))
})

Deno.test('the key expiry is kept', () => {
  assert.equal(parseKeyInfo(readOnlyKey).keyExpiresAt, '2027-03-01T00:00:00Z')
})

Deno.test('a 1970, missing or unreadable expiry means none was given', () => {
  for (const expiredAt of ['1970-01-01T00:00:00Z', undefined, '', 'soon']) {
    assert.equal(parseKeyInfo({ readOnly: 1, expiredAt }).keyExpiresAt, null)
  }
})

Deno.test('parts are named, unfamiliar ones keep their name, and amounts stay exact', () => {
  assert.deepEqual(
    parseOverview({
      totalEquity: '10.123456789',
      list: [
        { accountType: 'UnifiedTradingAccount', totalEquity: '7' },
        { accountType: 'FundingAccount', totalEquity: '3.1' },
        { accountType: 'EarnAccount', totalEquity: '1' },
        { accountType: 'SomethingNew', totalEquity: '0.02' },
      ],
    }),
    {
      total: '10.123456789',
      parts: [
        { name: 'trading', amount: '7' },
        { name: 'funding', amount: '3.1' },
        { name: 'earn', amount: '1' },
        { name: 'SomethingNew', amount: '0.02' },
      ],
    },
  )
})

Deno.test('a total that is missing or not a number is an error, not zero', () => {
  for (const totalEquity of [undefined, '', ' ', 'abc', null]) {
    assert.throws(() => parseOverview({ totalEquity, list: [] }), hasCode('bad_reply'))
  }
  assert.throws(() => parseOverview(null), hasCode('bad_reply'))
})

Deno.test('a part without a usable amount is an error, not dropped', () => {
  assert.throws(
    () => parseOverview({ totalEquity: '7', list: [{ accountType: 'FundingAccount', totalEquity: '' }] }),
    hasCode('bad_reply'),
  )
})

Deno.test('a real zero is allowed', () => {
  assert.equal(parseOverview({ totalEquity: '0', list: [] }).total, '0')
})

Deno.test('each refusal has its own reason', () => {
  const cases: [number, number | null, SyncErrorCode | null][] = [
    [403, null, 'location_refused'],
    [403, 10010, 'key_rejected'],
    [401, null, 'key_rejected'],
    [401, 33004, 'key_expired'],
    [401, 0, 'key_rejected'],
    [200, 10024, 'location_refused'],
    [200, 33004, 'key_expired'],
    [200, 10003, 'key_rejected'],
    [200, 10004, 'key_rejected'],
    [200, 10005, 'key_rejected'],
    [200, 10010, 'key_rejected'],
    [502, null, 'provider_unavailable'],
    [200, 10006, 'provider_unavailable'],
    [200, 0, null],
  ]
  for (const [status, retCode, expected] of cases) {
    assert.equal(errorFor(status, retCode), expected, `${status}/${retCode}`)
  }
})

Deno.test('a good read returns the balance and the key expiry, using only GETs to Bybit', async () => {
  const { fetcher, requests } = fakeBybit(reply(readOnlyKey), reply(overview))
  assert.deepEqual(await readBybit(credentials, fetcher, () => 1700000000000), {
    total: '7',
    parts: [{ name: 'trading', amount: '7' }],
    keyExpiresAt: '2027-03-01T00:00:00Z',
  })
  assert.deepEqual(
    requests.map((request) => `${request.method} ${request.url}`),
    [
      'GET https://api.bybit.com/v5/user/query-api',
      'GET https://api.bybit.com/v5/asset/asset-overview?valuationCurrency=USD',
    ],
  )
  assert.equal(
    requests[1].headers.get('X-BAPI-SIGN'),
    createHmac('sha256', 'S').update('1700000000000K5000valuationCurrency=USD').digest('hex'),
  )
})

Deno.test('no balance is read with a key that is not read-only', async () => {
  const { fetcher, requests } = fakeBybit(reply({ readOnly: 0 }), reply(overview))
  await assert.rejects(readBybit(credentials, fetcher), hasCode('key_not_read_only'))
  assert.equal(requests.length, 1)
})

Deno.test('a network failure is the provider being unavailable', async () => {
  const { fetcher } = fakeBybit(new TypeError('connection refused'))
  await assert.rejects(readBybit(credentials, fetcher), hasCode('provider_unavailable'))
})

Deno.test('a refusal page that is not JSON still gets its reason', async () => {
  const { fetcher } = fakeBybit(new Response('<html>403</html>', { status: 403 }))
  await assert.rejects(readBybit(credentials, fetcher), hasCode('location_refused'))
})

Deno.test('an OK reply that is not JSON is a bad reply', async () => {
  const { fetcher } = fakeBybit(new Response('<html></html>', { status: 200 }))
  await assert.rejects(readBybit(credentials, fetcher), hasCode('bad_reply'))
})

Deno.test('a refusal that names its reason is believed over its status', async () => {
  const { fetcher } = fakeBybit(reply({}, 33004, 401))
  await assert.rejects(readBybit(credentials, fetcher), hasCode('key_expired'))
})

Deno.test('a bare 401 is about the key, not an outage', async () => {
  const { fetcher } = fakeBybit(new Response('', { status: 401 }))
  await assert.rejects(readBybit(credentials, fetcher), hasCode('key_rejected'))
})
