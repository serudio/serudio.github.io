import { supabase } from '../supabase'
import { loadPages } from './history'
import type { ChosenCategory, Payment, Rules } from './spending'

/**
 * Payments and what the owner has said about them. Row-level security
 * (migration 0032) shows them to the owner only, who may write nothing
 * but the choices; the payments come from the finance-sync function.
 */

const REQUEST_TIMEOUT_MS = 8000

/** How much of one card or jar has been read. */
export interface Coverage {
  from: string | null
  to: string | null
  lastError: string | null
}

export interface Spending {
  payments: Payment[]
  rules: Rules
  coverage: Coverage[]
}

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

async function getPayments(currencies: Map<string, string>): Promise<Payment[]> {
  return loadPages(async (from, to) => {
    const { data, error } = await client()
      .from('finance_payments')
      .select('source, id, paid_at, day, amount, mcc, description')
      .order('paid_at', { ascending: true })
      .order('source', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to)
      .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    if (error) throw error

    return (data ?? []).map((row) => ({
      // monobank's ids are only told apart within one card.
      id: `${row.source}/${row.id}`,
      source: row.source as string,
      paidAt: row.paid_at as string,
      day: row.day as string,
      amount: Number(row.amount),
      currency: currencies.get(row.source as string) ?? '',
      mcc: row.mcc as number,
      description: row.description as string,
    }))
  })
}

async function getRules(): Promise<Rules> {
  const rows = await loadPages(async (from, to) => {
    const { data, error } = await client()
      .from('finance_shops')
      .select('key, category')
      .order('key', { ascending: true })
      .range(from, to)
      .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    if (error) throw error
    return data ?? []
  })
  return new Map(rows.map(({ key, category }) => [key as string, category as ChosenCategory]))
}

export async function getSpending(): Promise<Spending> {
  const { data, error } = await client()
    .from('finance_statements')
    .select('id, currency, open, covered_from, covered_to, last_error')
    .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
  if (error) throw error

  const [payments, rules] = await Promise.all([
    getPayments(new Map(data.map(({ id, currency }) => [id as string, currency as string]))),
    getRules(),
  ])
  return {
    payments,
    rules,
    // A closed card will never be read further, so it is not waited for.
    coverage: data
      .filter(({ open }) => open)
      .map((row) => ({
        from: row.covered_from as string | null,
        to: row.covered_to as string | null,
        lastError: row.last_error as string | null,
      })),
  }
}

/** Null goes back to what the shop's type says. */
export async function chooseCategory(key: string, category: ChosenCategory | null): Promise<void> {
  const table = client().from('finance_shops')
  const { data, error } = await (category
    ? table.upsert({ key, category })
    : table.delete().eq('key', key))
    .select('key')
    .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
  if (error) throw error
  // A row the database will not let us touch is no error, just no row.
  if (data.length !== 1) throw new Error('choice not saved')
}
