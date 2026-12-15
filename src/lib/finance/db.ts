import { FunctionRegion } from '@supabase/supabase-js'
import { supabase } from '../supabase'
import type { Earning } from './earnings'
import { loadPages, type Part, type Snapshot } from './history'
import type { Sale } from './sales'
import type { Rate } from './total'

/**
 * Finance data access.
 *
 * Row-level security (migrations 0026 to 0029) lets only the owner read
 * these tables, and nobody write a balance directly. Balances arrive through
 * the finance-sync function, which holds the providers' keys; cash,
 * bank accounts, deposits and bonds are typed in, through
 * finance_set_amounts(). Sales are a list the owner edits freely.
 */

export interface FinanceAccount {
  id: string
  slug: string
  name: string
  currency: string
  /** 'manual' is typed in by the owner, 'synced' comes from a provider. */
  kind: 'synced' | 'manual'
  lastAttemptAt: string | null
  lastSuccessAt: string | null
  /** A SyncErrorCode from the function; null when the last sync worked. */
  lastError: string | null
  keyExpiresAt: string | null
}

/** Matches the places in migration 0028, whose slugs are 'cash-usd' etc. */
export const MANUAL_PLACES = ['cash', 'bank', 'deposits', 'bonds'] as const
export type ManualPlace = (typeof MANUAL_PLACES)[number]

export const MANUAL_CURRENCIES = ['USD', 'EUR', 'UAH'] as const
export type ManualCurrency = (typeof MANUAL_CURRENCIES)[number]

const REQUEST_TIMEOUT_MS = 8000
/** The function waits for two replies from Bybit, so it gets longer. */
const SYNC_TIMEOUT_MS = 35_000

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

export async function getAccounts(): Promise<FinanceAccount[]> {
  const { data, error } = await client()
    .from('finance_accounts')
    .select('id, slug, name, currency, kind, last_attempt_at, last_success_at, last_error, key_expires_at')
    .order('name', { ascending: true })
    .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
  if (error) throw error

  return (data ?? []).map((row) => ({
    id: row.id as string,
    slug: row.slug as string,
    name: row.name as string,
    currency: row.currency as string,
    kind: row.kind as FinanceAccount['kind'],
    lastAttemptAt: row.last_attempt_at as string | null,
    lastSuccessAt: row.last_success_at as string | null,
    lastError: row.last_error as string | null,
    keyExpiresAt: row.key_expires_at as string | null,
  }))
}

/** One account's whole history, oldest first. */
export function getSnapshots(accountId: string): Promise<Snapshot[]> {
  return loadPages(async (from, to) => {
    const { data, error } = await client()
      .from('finance_snapshots')
      .select('day, amount, parts, taken_at, as_of')
      .eq('account_id', accountId)
      .order('day', { ascending: true })
      .range(from, to)
      .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    if (error) throw error

    return (data ?? []).map((row) => ({
      day: row.day as string,
      amount: Number(row.amount),
      parts: (row.parts as (Omit<Part, 'amount'> & { amount: string })[]).map((part) => ({
        ...part,
        amount: Number(part.amount),
      })),
      takenAt: row.taken_at as string,
      asOf: row.as_of as string | null,
    }))
  })
}

/**
 * Syncs now. Frankfurt is pinned because Bybit refuses some countries,
 * and an unpinned call runs wherever is nearest to the browser.
 */
export async function refreshFinance(): Promise<
  { status: 'ok' } | { status: 'error'; code: string }
> {
  const { data, error } = await client().functions.invoke('finance-sync', {
    region: FunctionRegion.EuCentral1,
    signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
  })
  if (error) throw error
  return data as { status: 'ok' } | { status: 'error'; code: string }
}

/** Every saved exchange rate. Two rows a day, so read in pages too. */
export function getRates(): Promise<Rate[]> {
  return loadPages(async (from, to) => {
    const { data, error } = await client()
      .from('finance_rates')
      .select('day, currency, uah')
      .order('day', { ascending: true })
      .order('currency', { ascending: true })
      .range(from, to)
      .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    if (error) throw error

    return (data ?? []).map((row) => ({
      day: row.day as string,
      currency: row.currency as string,
      uah: Number(row.uah),
    }))
  })
}

/** Saves how much a place holds now. A currency left out is unchanged. */
export async function setAmounts(
  place: ManualPlace,
  amounts: Partial<Record<ManualCurrency, number>>,
): Promise<void> {
  const { error } = await client()
    .rpc('finance_set_amounts', {
      p_place: place,
      p_usd: amounts.USD ?? null,
      p_eur: amounts.EUR ?? null,
      p_uah: amounts.UAH ?? null,
    })
    .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
  if (error) throw error
}

/** Every payout a place has made, oldest first. */
export function getEarnings(accountId: string): Promise<Earning[]> {
  return loadPages(async (from, to) => {
    const { data, error } = await client()
      .from('finance_earnings')
      .select('paid_at, coin, usd')
      .eq('account_id', accountId)
      .order('paid_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to)
      .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    if (error) throw error

    return (data ?? []).map((row) => ({
      paidAt: row.paid_at as string,
      coin: row.coin as string,
      usd: row.usd === null ? null : Number(row.usd),
    }))
  })
}

/** Everything sold, newest first. */
export function getSales(): Promise<Sale[]> {
  return loadPages(async (from, to) => {
    const { data, error } = await client()
      .from('finance_sales')
      .select('id, item, category, amount, currency, sold_on, rate')
      .order('sold_on', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to)
      .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    if (error) throw error

    return (data ?? []).map((row) => ({
      id: row.id as string,
      item: row.item as string,
      category: row.category as string | null,
      amount: Number(row.amount),
      currency: row.currency as string,
      soldOn: row.sold_on as string,
      rate: Number(row.rate),
    }))
  })
}

/** Adds a sale, or changes the one with this id. */
export async function saveSale({ id, soldOn, ...rest }: Omit<Sale, 'id'> & { id?: string }) {
  const row = { ...rest, sold_on: soldOn }
  const table = client().from('finance_sales')
  const { data, error } = await (id ? table.update(row).eq('id', id) : table.insert(row))
    .select('id')
    .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
  if (error) throw error
  // A row the database will not let us touch is no error, just no row.
  if (data.length !== 1) throw new Error('sale not saved')
}

export async function deleteSale(id: string): Promise<void> {
  const { error } = await client()
    .from('finance_sales')
    .delete()
    .eq('id', id)
    .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
  if (error) throw error
}
