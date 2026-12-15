/**
 * Reading a Bybit balance, and nothing else.
 *
 * Every request here is a GET, and no balance is read until Bybit itself
 * has confirmed that the key is read-only: a key that could trade or
 * withdraw is refused rather than trusted not to be used for it.
 *
 * Errors carry a code and no provider text, so nothing Bybit says about
 * the key or the account can reach a log, a table or the page.
 */

const HOST = 'https://api.bybit.com'
const RECV_WINDOW_MS = 5000
const REQUEST_TIMEOUT_MS = 15_000

export type SyncErrorCode =
  | 'not_configured'
  | 'key_expired'
  | 'key_rejected'
  | 'key_not_read_only'
  | 'location_refused'
  | 'report_rejected'
  | 'provider_unavailable'
  | 'bad_reply'

export class SyncError extends Error {
  readonly code: SyncErrorCode

  constructor(code: SyncErrorCode) {
    super(code)
    this.code = code
  }
}

export interface Part {
  /** 'trading', 'funding', 'earn', or Bybit's own name for anything else. */
  name: string
  /** A decimal string: a float would round a stored amount. */
  amount: string
  /** Only when it is not the account's own. */
  currency?: string
  /** What sort of thing it is, where the name alone does not say. */
  kind?: 'card' | 'fop' | 'jar'
}

/** What any provider's reader gives back. */
export interface Balance {
  total: string
  parts: Part[]
  keyExpiresAt: string | null
  /** The day it is for, when it comes from a report and is not from now. */
  asOf?: string
}

export interface Credentials {
  key: string
  secret: string
}

export async function sign(
  credentials: Credentials,
  timestamp: number,
  recvWindow: number,
  query: string,
): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(credentials.secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const message = encoder.encode(`${timestamp}${credentials.key}${recvWindow}${query}`)
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, message))
  return Array.from(signature, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

export function parseKeyInfo(result: unknown): { keyExpiresAt: string | null } {
  const { readOnly, expiredAt } = asRecord(result)
  if (readOnly !== 1) throw new SyncError('key_not_read_only')

  // Bybit writes "no expiry" as the start of 1970.
  const expires = typeof expiredAt === 'string' ? Date.parse(expiredAt) : NaN
  return { keyExpiresAt: expires > 0 ? (expiredAt as string) : null }
}

/** A blank or missing amount is a broken reply; reading it as 0 would look like a loss. */
function readAmount(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '' || !Number.isFinite(Number(value))) {
    throw new SyncError('bad_reply')
  }
  return value
}

function partName(accountType: unknown): string {
  const name = String(accountType)
  if (/unified/i.test(name)) return 'trading'
  if (/fund/i.test(name)) return 'funding'
  if (/earn/i.test(name)) return 'earn'
  return name
}

export function parseOverview(result: unknown): { total: string; parts: Part[] } {
  const { totalEquity, list } = asRecord(result)
  return {
    total: readAmount(totalEquity),
    parts: (Array.isArray(list) ? list : []).map((item) => {
      const part = asRecord(item)
      return { name: partName(part.accountType), amount: readAmount(part.totalEquity) }
    }),
  }
}

/**
 * See https://bybit-exchange.github.io/docs/v5/error for the codes.
 *
 * A code Bybit names is believed over the HTTP status, which is vaguer.
 */
export function errorFor(httpStatus: number, retCode: number | null): SyncErrorCode | null {
  if (retCode === 33004) return 'key_expired'
  if (retCode !== null && [10003, 10004, 10005, 10010].includes(retCode)) return 'key_rejected'
  if (retCode === 10024 || httpStatus === 403) return 'location_refused'
  if (httpStatus === 401) return 'key_rejected'
  return httpStatus === 200 && retCode === 0 ? null : 'provider_unavailable'
}

/** Null for anything that is not JSON: a refusal is often an HTML page. */
function parseBody(text: string): Record<string, unknown> | null {
  try {
    return asRecord(JSON.parse(text))
  } catch {
    return null
  }
}

/** One signed GET. The only way anything here talks to Bybit. */
export async function get(
  credentials: Credentials,
  path: string,
  query: string,
  fetcher: typeof fetch,
  now: () => number,
): Promise<unknown> {
  const timestamp = now()
  const headers = {
    'X-BAPI-API-KEY': credentials.key,
    'X-BAPI-TIMESTAMP': String(timestamp),
    'X-BAPI-RECV-WINDOW': String(RECV_WINDOW_MS),
    'X-BAPI-SIGN': await sign(credentials, timestamp, RECV_WINDOW_MS, query),
  }

  let response: Response
  let text: string
  try {
    response = await fetcher(`${HOST}${path}${query ? `?${query}` : ''}`, {
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    text = await response.text()
  } catch {
    throw new SyncError('provider_unavailable')
  }

  const body = parseBody(text)
  const retCode = typeof body?.retCode === 'number' ? body.retCode : null
  if (response.status === 200 && retCode === null) throw new SyncError('bad_reply')

  const code = errorFor(response.status, retCode)
  if (code) throw new SyncError(code)
  return body?.result
}

export async function readBybit(
  credentials: Credentials,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<Balance> {
  const { keyExpiresAt } = parseKeyInfo(
    await get(credentials, '/v5/user/query-api', '', fetcher, now),
  )
  const overview = parseOverview(
    await get(credentials, '/v5/asset/asset-overview', 'valuationCurrency=USD', fetcher, now),
  )
  return { ...overview, keyExpiresAt }
}
