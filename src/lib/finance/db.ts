import { FunctionRegion } from '@supabase/supabase-js'
import { supabase } from '../supabase'
import { loadPages, type Snapshot } from './history'

/**
 * Finance data access.
 *
 * Read-only on purpose: row-level security in migration 0026 lets only
 * the owner read these tables and nobody write them. Balances arrive
 * through the finance-sync function, which holds the providers' keys.
 */

export interface FinanceAccount {
  id: string
  slug: string
  name: string
  currency: string
  lastAttemptAt: string | null
  lastSuccessAt: string | null
  /** A SyncErrorCode from the function; null when the last sync worked. */
  lastError: string | null
  keyExpiresAt: string | null
}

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
    .select('id, slug, name, currency, last_attempt_at, last_success_at, last_error, key_expires_at')
    .order('name', { ascending: true })
    .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
  if (error) throw error

  return (data ?? []).map((row) => ({
    id: row.id as string,
    slug: row.slug as string,
    name: row.name as string,
    currency: row.currency as string,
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
      .select('day, amount, parts, taken_at')
      .eq('account_id', accountId)
      .order('day', { ascending: true })
      .range(from, to)
      .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    if (error) throw error

    return (data ?? []).map((row) => ({
      day: row.day as string,
      amount: Number(row.amount),
      parts: (row.parts as { name: string; amount: string }[]).map((part) => ({
        name: part.name,
        amount: Number(part.amount),
      })),
      takenAt: row.taken_at as string,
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
