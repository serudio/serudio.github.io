import { SyncError, type Balance, type Part, type SyncErrorCode } from './bybit.ts'
import { readRatesByCode } from './nbu.ts'

/**
 * Reading IBKR's daily report, and nothing else.
 *
 * The Flex Web Service only hands out reports the owner has set up. It
 * is asked twice: once to make the report and then, by the reference it
 * gives, for the report itself. The report is for an earlier day, never
 * for now, so the balance says which.
 *
 * IBKR takes the token in the address. So no address and no caught error
 * may ever be logged or passed on, and the address for the second step,
 * which the first reply suggests, is not followed: it is written here.
 */

const SERVICE = 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService'
/** For all of it. The schedule waits 30 seconds for an answer. */
const DEADLINE_MS = 25_000
/** Before each time the report is asked for. Ten requests a minute are allowed. */
const WAITS_MS = [1000, 2000, 3000, 4000, 5000]
const DOLLAR = 'USD'

/** IBKR's error numbers. Any other is trouble on their side, and passes. */
const CODES: Record<string, SyncErrorCode> = {
  1010: 'report_rejected',
  1011: 'key_rejected',
  1012: 'key_expired',
  1013: 'location_refused',
  1014: 'report_rejected',
  1015: 'key_rejected',
  1016: 'key_rejected',
  1020: 'key_rejected',
}
const NOT_READY = '1019'

/** What the report calls each part, and what it is saved as. */
const PARTS = [
  ['stock', 'stock'],
  ['funds', 'funds'],
  ['bonds', 'bonds'],
  ['options', 'options'],
  ['commodities', 'commodities'],
  ['crypto', 'crypto'],
  ['cash', 'cash'],
  ['interestAccruals', 'interest'],
  ['dividendAccruals', 'dividends'],
] as const

export interface FlexCredentials {
  token: string
  queryId: string
}

interface Row {
  account: string
  day: string
  currency: string
  total: number
  amounts: Map<string, number>
}

const element = (xml: string, name: string) =>
  xml.match(new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`, 'i'))?.[1]

/** Only the report's own rows have attributes; the element around them has none. */
const ROW = /<EquitySummary\w*InBase((?:\s+\w+\s*=\s*(?:"[^"]*"|'[^']*'))+)\s*\/?>/g
/** Where the currency is when the rows themselves do not give it. */
const ACCOUNT = /<AccountInformation((?:\s+\w+\s*=\s*(?:"[^"]*"|'[^']*'))+)\s*\/?>/g
const ATTRIBUTE = /(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

function decimal(text: string | undefined): number | null {
  if (!text) return null
  if (!/^-?\d+(\.\d+)?$/.test(text)) throw new SyncError('report_rejected')
  return Number(text)
}

function fieldsOf(attributes: string): Map<string, string> {
  return new Map(
    [...attributes.matchAll(ATTRIBUTE)].map(([, name, double, single]) => [name, double ?? single]),
  )
}

function parseRow(attributes: string, currencies: Map<string, string | undefined>): Row {
  const fields = fieldsOf(attributes)
  const account = fields.get('accountId') ?? ''
  const date = fields.get('reportDate')?.match(/^(\d{4})-?(\d{2})-?(\d{2})$/)
  const currency = fields.get('currency') || currencies.get(account)
  const total = decimal(fields.get('total'))
  if (!date || !currency || total === null) throw new SyncError('report_rejected')

  return {
    account,
    day: `${date[1]}-${date[2]}-${date[3]}`,
    currency,
    total,
    amounts: new Map(PARTS.map(([field, name]) => [name, decimal(fields.get(field)) ?? 0])),
  }
}

/** Each account's latest row: the report lists the day before as well. */
export function parseReport(xml: string): Row[] {
  const currencies = new Map(
    [...xml.matchAll(ACCOUNT)]
      .map(([, attributes]) => fieldsOf(attributes))
      .map((fields) => [fields.get('accountId') ?? '', fields.get('currency')]),
  )
  const rows = [...xml.matchAll(ROW)].map(([, attributes]) => parseRow(attributes, currencies))
  const latest = new Map<string, Row>()
  for (const row of rows) {
    const known = latest.get(row.account)
    // Two for one day are parts of something, and which is not known.
    if (known?.day === row.day) throw new SyncError('report_rejected')
    if (!known || row.day > known.day) latest.set(row.account, row)
  }
  if (latest.size === 0) throw new SyncError('report_rejected')
  return [...latest.values()]
}

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

async function readReport(
  { token, queryId }: FlexCredentials,
  fetcher: typeof fetch,
  wait: (ms: number) => Promise<void>,
): Promise<string> {
  const deadline = AbortSignal.timeout(DEADLINE_MS)
  async function ask(step: string, q: string): Promise<string> {
    try {
      const response = await fetcher(`${SERVICE}/${step}?${new URLSearchParams({ t: token, q, v: '3' })}`, {
        // Required, and refused when it is missing.
        headers: { 'User-Agent': 'Deno/2' },
        redirect: 'error',
        signal: deadline,
      })
      if (response.ok) return await response.text()
    } catch {
      // Said below, without the error: it can quote the address.
    }
    throw new SyncError('provider_unavailable')
  }
  const refusal = (reply: string) => element(reply, 'ErrorCode')

  const first = await ask('SendRequest', queryId)
  const refused = refusal(first)
  if (refused) throw new SyncError(CODES[refused] ?? 'provider_unavailable')
  const reference = element(first, 'ReferenceCode')
  if (!reference) throw new SyncError('bad_reply')

  for (const ms of WAITS_MS) {
    await wait(ms)
    const reply = await ask('GetStatement', reference)
    const code = refusal(reply)
    if (code === NOT_READY) continue
    if (code) throw new SyncError(CODES[code] ?? 'provider_unavailable')
    if (!reply.includes('<FlexQueryResponse')) throw new SyncError('bad_reply')
    return reply
  }
  throw new SyncError('provider_unavailable')
}

/** The total is in dollars, at the National Bank's rates when the account is not. */
export async function readIbkr(
  credentials: FlexCredentials,
  day: string,
  fetcher: typeof fetch = fetch,
  wait: (ms: number) => Promise<void> = pause,
): Promise<Balance> {
  const rows = parseReport(await readReport(credentials, fetcher, wait))

  const uah = new Map<string, number>()
  if (rows.some(({ currency }) => currency !== DOLLAR)) {
    try {
      uah.set('UAH', 1)
      for (const rate of (await readRatesByCode(day, fetcher)).values()) uah.set(rate.currency, rate.uah)
    } catch {
      throw new SyncError('provider_unavailable')
    }
  }
  const dollars = (currency: string): number => {
    if (currency === DOLLAR) return 1
    const own = uah.get(currency)
    const dollar = uah.get(DOLLAR)
    if (!own || !dollar) throw new SyncError('provider_unavailable')
    return own / dollar
  }

  let total = 0
  const parts: Part[] = []
  for (const currency of new Set(rows.map((row) => row.currency))) {
    const own = rows.filter((row) => row.currency === currency)
    const sum = own.reduce((all, row) => all + row.total, 0)
    total += sum * dollars(currency)

    let rest = sum
    const add = (name: string, amount: number) => {
      if (Math.abs(amount) < 0.005) return
      parts.push({ name, amount: amount.toFixed(2), ...(currency === DOLLAR ? {} : { currency }) })
    }
    for (const [, name] of PARTS) {
      const amount = own.reduce((all, row) => all + row.amounts.get(name)!, 0)
      rest -= amount
      add(name, amount)
    }
    // So that what is listed always adds up to the total.
    add('other', rest)
  }

  return {
    total: total.toFixed(2),
    parts,
    keyExpiresAt: null,
    // The older, if two accounts differ: neither is newer than this says.
    asOf: rows.map((row) => row.day).sort()[0],
  }
}
