import assert from 'node:assert/strict'
import { readIbkr } from '../../supabase/functions/_shared/ibkr.ts'

const DAY = '2026-12-15'
const CREDENTIALS = { token: 'secret-token', queryId: '4321' }

const row = (over: Record<string, string> = {}) => {
  const fields = { accountId: 'U1234567', acctAlias: 'Somebody > "me"'.replaceAll('"', '&quot;'), currency: 'USD', reportDate: '20261214', cash: '480', cashLong: '480', stock: '7900.5', dividendAccruals: '20', options: '0', total: '8400.5', ...over }
  return `<EquitySummaryByReportDateInBase ${Object.entries(fields).map(([k, v]) => `${k}="${v}"`).join(' ')} />`
}
const report = (...rows: string[]) =>
  `<FlexQueryResponse queryName="x" type="AF"><FlexStatements count="1"><FlexStatement accountId="U1234567"><EquitySummaryInBase>${rows.join('\n')}</EquitySummaryInBase></FlexStatement></FlexStatements></FlexQueryResponse>`
const accepted = "<FlexStatementResponse timestamp='x'><Status>Success</Status><ReferenceCode>987</ReferenceCode><url>https://elsewhere.example/Get</url></FlexStatementResponse>"
const failed = (code: number) =>
  `<FlexStatementResponse timestamp='x'><Status>Fail</Status><ErrorCode>${code}</ErrorCode><ErrorMessage>secret words</ErrorMessage></FlexStatementResponse>`

function ibkr(replies: (string | Response | Error)[]) {
  const calls: { url: URL; init?: RequestInit }[] = []
  let waited = 0
  const fetcher = ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.hostname === 'bank.gov.ua') {
      return Promise.resolve(Response.json([{ r030: 840, cc: 'USD', rate: 40 }, { r030: 978, cc: 'EUR', rate: 50 }]))
    }
    calls.push({ url, init })
    const reply = replies[Math.min(calls.length, replies.length) - 1]
    if (reply instanceof Error) return Promise.reject(reply)
    return Promise.resolve(reply instanceof Response ? reply : new Response(reply))
  }) as typeof fetch
  const wait = (ms: number) => { waited += ms; return Promise.resolve() }
  return { calls, waited: () => waited, read: () => readIbkr(CREDENTIALS, DAY, fetcher, wait) }
}

Deno.test('the total, what it is made of, and the day it is for', async () => {
  assert.deepEqual(await ibkr([accepted, report(row())]).read(), {
    total: '8400.50',
    parts: [
      { name: 'stock', amount: '7900.50' },
      { name: 'cash', amount: '480.00' },
      { name: 'dividends', amount: '20.00' },
    ],
    keyExpiresAt: null,
    asOf: '2026-12-14',
  })
})

Deno.test('the day before, which the report also lists, is not added', async () => {
  const before = row({ reportDate: '20261211', total: '1' })
  for (const rows of [[before, row()], [row(), before]]) {
    const { total, asOf } = await ibkr([accepted, report(...rows)]).read()
    assert.deepEqual([total, asOf], ['8400.50', '2026-12-14'])
  }
})

Deno.test('anything not named here is shown as the rest, so the parts still add up', async () => {
  const { parts } = await ibkr([accepted, report(row({ total: '8500.5', physDel: '100' }))]).read()
  assert.deepEqual(parts.at(-1), { name: 'other', amount: '100.00' })
})

Deno.test('margin is a debt', async () => {
  const { total, parts } = await ibkr([accepted, report(row({ cash: '-9000', total: '-1079.5' }))]).read()
  assert.equal(total, '-1079.50')
  assert.ok(parts.some(({ name, amount }) => name === 'cash' && amount === '-9000.00'))
})

Deno.test('an account kept in euros is totalled in dollars', async () => {
  const { total, parts } = await ibkr([accepted, report(row({ currency: 'EUR', total: '100', cash: '100', stock: '0', dividendAccruals: '' }))]).read()
  assert.equal(total, '125.00')
  assert.deepEqual(parts, [{ name: 'cash', amount: '100.00', currency: 'EUR' }])
})

Deno.test('two accounts are added together', async () => {
  const { total, parts } = await ibkr([accepted, report(row(), row({ accountId: 'U7', total: '10', cash: '10', stock: '0', dividendAccruals: '0' }))]).read()
  assert.equal(total, '8410.50')
  assert.ok(parts.some(({ name, amount }) => name === 'cash' && amount === '490.00'))
})

Deno.test('dates are read with or without dashes', async () => {
  assert.equal((await ibkr([accepted, report(row({ reportDate: '2026-12-14' }))]).read()).asOf, '2026-12-14')
})

Deno.test('a report without what is needed is the owner\'s to fix, never guessed at', async () => {
  const bad = [report(), report(row({ currency: '' })), report(row({ total: '' })), report(row({ reportDate: '14/12/2026' })), report(row({ total: '1,000' })), report(row(), row())]
  for (const reply of bad) await assert.rejects(ibkr([accepted, reply]).read(), { code: 'report_rejected' })
})

Deno.test('a report still being made is waited for, but not for ever', async () => {
  const slow = ibkr([accepted, failed(1019), failed(1019), report(row())])
  assert.equal((await slow.read()).total, '8400.50')
  const never = ibkr([accepted, failed(1019)])
  await assert.rejects(never.read(), { code: 'provider_unavailable' })
  // Ten requests a minute are allowed.
  assert.ok(never.calls.length <= 8 && never.waited() <= 20_000)
})

Deno.test('what goes wrong is told apart, without IBKR\'s words', async () => {
  for (const [code, expected] of [[1012, 'key_expired'], [1015, 'key_rejected'], [1013, 'location_refused'], [1014, 'report_rejected'], [1018, 'provider_unavailable'], [1001, 'provider_unavailable'], [1020, 'key_rejected']] as const) {
    await assert.rejects(ibkr([failed(code)]).read(), (error: Error & { code: string }) => error.code === expected && !error.message.includes('secret'), String(code))
  }
  await assert.rejects(ibkr([new Error('https://x?t=secret-token')]).read(), (error: Error & { code: string }) => error.code === 'provider_unavailable' && !String(error).includes('secret-token'))
  await assert.rejects(ibkr([new Response('', { status: 503 })]).read(), { code: 'provider_unavailable' })
  await assert.rejects(ibkr(['<html>hello</html>']).read(), { code: 'bad_reply' })
})

Deno.test('only reports are asked for, with GETs, and only of IBKR itself', async () => {
  const { read, calls } = ibkr([accepted, report(row())])
  await read()
  assert.deepEqual(calls.map(({ url, init }) => [url.origin + url.pathname, url.searchParams.get('q'), init?.method ?? 'GET', init?.redirect]), [
    ['https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/SendRequest', '4321', 'GET', 'error'],
    ['https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/GetStatement', '987', 'GET', 'error'],
  ])
})

Deno.test('no account number, alias or token is kept', async () => {
  const kept = JSON.stringify(await ibkr([accepted, report(row())]).read())
  for (const secret of ['U1234567', 'Somebody', 'secret-token']) assert.ok(!kept.includes(secret), secret)
})

Deno.test('the currency can come from the account\'s own section instead', async () => {
  const about = (accountId: string, currency: string) => `<AccountInformation accountId="${accountId}" currency="${currency}" />`
  const without = report(row({ currency: '' }))
  const withAbout = (extra: string) => without.replace('<EquitySummaryInBase>', `${extra}<EquitySummaryInBase>`)
  assert.equal((await ibkr([accepted, withAbout(about('U1234567', 'EUR'))]).read()).total, '10500.63')
  // Another account's says nothing about this one.
  await assert.rejects(ibkr([accepted, withAbout(about('U7', 'EUR'))]).read(), { code: 'report_rejected' })
})
