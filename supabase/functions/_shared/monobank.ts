import { SyncError, type Balance, type Part } from './bybit.ts'
import { readRatesByCode } from './nbu.ts'

/**
 * Reading monobank balances, and nothing else.
 *
 * The token could also read transactions and set a webhook. Neither is
 * done here: this is one GET. What comes back includes the owner's name,
 * card numbers and IBANs, so the parts are built field by field and
 * nothing is passed along whole.
 */

const CLIENT_URL = 'https://api.monobank.ua/personal/client-info'
const REQUEST_TIMEOUT_MS = 15_000
const HRYVNIA = 980

interface Pot {
  kind: 'card' | 'fop' | 'jar'
  name: string
  currencyCode: number
  /** In the smallest unit of the currency. */
  minor: number
}

function whole(value: unknown): number {
  if (!Number.isSafeInteger(value)) throw new SyncError('bad_reply')
  return value as number
}

function list(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new SyncError('bad_reply')
  return value
}

export function parseClient(reply: unknown): Pot[] {
  const { accounts, jars } = (reply ?? {}) as Record<string, unknown>
  return [
    ...list(accounts).map((account): Pot => ({
      kind: account.type === 'fop' ? 'fop' : 'card',
      name: String(account.type),
      currencyCode: whole(account.currencyCode),
      // The balance counts the credit limit in, which is the bank's money.
      minor: whole(account.balance) - whole(account.creditLimit),
    })),
    // Absent rather than empty for someone who has none.
    ...list(jars ?? []).map((jar): Pot => ({
      kind: 'jar',
      name: String(jar.title ?? ''),
      currencyCode: whole(jar.currencyCode),
      minor: whole(jar.balance),
    })),
  ].filter(({ minor }) => minor !== 0)
}

async function readClient(token: string, fetcher: typeof fetch): Promise<unknown> {
  let response: Response
  let text: string
  try {
    response = await fetcher(CLIENT_URL, {
      headers: { 'X-Token': token },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    text = await response.text()
  } catch {
    throw new SyncError('provider_unavailable')
  }
  if (response.status === 401 || response.status === 403) throw new SyncError('key_rejected')
  if (!response.ok) throw new SyncError('provider_unavailable')
  try {
    return JSON.parse(text)
  } catch {
    throw new SyncError('bad_reply')
  }
}

/** The total is in hryvnia at the National Bank's rate for the day. */
export async function readMonobank(
  token: string,
  day: string,
  fetcher: typeof fetch = fetch,
): Promise<Balance> {
  const pots = parseClient(await readClient(token, fetcher))

  const rates = new Map([[HRYVNIA, { currency: 'UAH', uah: 1 }]])
  if (pots.some(({ currencyCode }) => currencyCode !== HRYVNIA)) {
    try {
      for (const [code, rate] of await readRatesByCode(day, fetcher)) rates.set(code, rate)
    } catch {
      throw new SyncError('provider_unavailable')
    }
  }

  let total = 0
  const parts = pots.map(({ kind, name, currencyCode, minor }): Part => {
    const rate = rates.get(currencyCode)
    if (!rate) throw new SyncError('provider_unavailable')
    total += (minor / 100) * rate.uah
    return { kind, name, amount: (minor / 100).toFixed(2), currency: rate.currency }
  })
  return { total: total.toFixed(2), parts, keyExpiresAt: null }
}
