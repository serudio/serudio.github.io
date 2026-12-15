import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { readBybit, SyncError, type Balance, type Credentials } from '../_shared/bybit.ts'
import { readPayouts } from '../_shared/bybitEarn.ts'
import { readIbkr } from '../_shared/ibkr.ts'
import { readMonobank, type SpendingSource } from '../_shared/monobank.ts'
import { readRates } from '../_shared/nbu.ts'
import { nextStep, readStatement, type Source } from '../_shared/statements.ts'
import { isAllowed } from './caller.ts'
import { isTooSoon, kyivDay, runSync, type Store, type SyncResult } from './sync.ts'

/**
 * Reads the Bybit, monobank and IBKR balances, what Earn has paid out and the
 * day's exchange rates, and saves them. Each on its own: one failing
 * does not keep the others from being saved.
 *
 * Asked for the job 'statements', it does one step of reading monobank
 * payments instead; a schedule of its own asks while there is any left
 * (migration 0032).
 *
 * Called by the daily schedule (migration 0026) and by the Refresh
 * button on /finance. The reply is a status and nothing more: the page
 * reads the balance from the database, where row-level security decides
 * who may see it. Nothing here logs an amount or a provider's message.
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

/** Projects created at different times are given these under different names. */
function projectKey(single: string, several: string): string {
  const value = Deno.env.get(single) ??
    (JSON.parse(Deno.env.get(several) ?? '{}') as Record<string, string>).default
  if (!value) throw new Error(`${single} is not set`)
  return value
}

function client(key: string, headers: Record<string, string> = {}): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers },
  })
}

/** Asks the database, so "who is the owner" has one definition. */
async function isOwner(authorization: string): Promise<boolean> {
  const key = projectKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS')
  const { data, error } = await client(key, { Authorization: authorization }).rpc('is_owner')
  return !error && data === true
}

/**
 * Today's rates. Failing is not worth failing the sync for: the page
 * goes on with the last saved rate and shows which day it is from.
 */
async function saveRates(database: SupabaseClient): Promise<void> {
  try {
    const { error } = await database
      .from('finance_rates')
      .upsert(await readRates(kyivDay(new Date())))
    if (error) throw error
  } catch {
    console.error("finance-sync: today's exchange rates could not be read or saved")
  }
}

/**
 * New Earn payouts. Also not worth failing the sync for: the balance is
 * right without them, and the next run picks up whatever was missed.
 */
async function saveEarnings(database: SupabaseClient, credentials: Credentials): Promise<void> {
  try {
    const account = await database.from('finance_accounts').select('id').eq('slug', 'bybit').single()
    if (account.error) throw account.error
    const last = await database
      .from('finance_earnings')
      .select('paid_at')
      .eq('account_id', account.data.id)
      .order('paid_at', { ascending: false })
      .limit(1)
    if (last.error) throw last.error

    const payouts = await readPayouts(
      credentials,
      last.data.length > 0 ? Date.parse(last.data[0].paid_at) : null,
    )
    if (payouts.length === 0) return
    const { error } = await database.from('finance_earnings').upsert(
      payouts.map(({ id, paidAt, coin, amount, usd }) => ({
        account_id: account.data.id,
        id,
        paid_at: paidAt,
        coin,
        amount,
        usd,
      })),
    )
    if (error) throw error
  } catch {
    console.error('finance-sync: Earn payouts could not be read or saved')
  }
}

function bybitCredentials(): Credentials {
  const key = Deno.env.get('BYBIT_API_KEY')
  const secret = Deno.env.get('BYBIT_API_SECRET')
  if (!key || !secret) throw new SyncError('not_configured')
  return { key, secret }
}

function storeFor(database: SupabaseClient, slug: string): Store {
  async function updateAccount(values: Record<string, unknown>): Promise<string> {
    const { data, error } = await database
      .from('finance_accounts')
      .update(values)
      .eq('slug', slug)
      .select('id')
      .single()
    if (error) throw error
    return data.id as string
  }

  return {
    async recordAttempt(at) {
      await updateAccount({ last_attempt_at: at })
    },
    async saveSuccess({ day, takenAt, amount, parts, keyExpiresAt, asOf }) {
      const { data, error } = await database
        .from('finance_accounts')
        .select('id')
        .eq('slug', slug)
        .single()
      if (error) throw error

      const saved = await database
        .from('finance_snapshots')
        .upsert({ account_id: data.id, day, amount, parts, taken_at: takenAt, as_of: asOf })
      if (saved.error) throw saved.error

      // Last, so the account never claims a success that was not saved.
      await updateAccount({
        last_success_at: takenAt,
        last_error: null,
        key_expires_at: keyExpiresAt,
      })
    },
    async saveFailure(code) {
      await updateAccount({ last_error: code })
    },
  }
}

async function syncBybit(database: SupabaseClient): Promise<SyncResult> {
  // Async, so that a missing key is a failed read and not a crash.
  const result = await runSync(storeFor(database, 'bybit'), async () => await readBybit(bybitCredentials()))
  // Only now: a good result is what says the key is read-only.
  if (result.status === 'ok') await saveEarnings(database, bybitCredentials())
  return result
}

/** For a place that limits how often it is asked: too soon repeats the last answer. */
async function syncUnlessTooSoon(
  database: SupabaseClient,
  slug: string,
  read: () => Promise<Balance>,
): Promise<SyncResult> {
  const { data, error } = await database
    .from('finance_accounts')
    .select('last_attempt_at, last_error')
    .eq('slug', slug)
    .single()
  if (error) throw error
  if (isTooSoon(data.last_attempt_at, new Date())) {
    return data.last_error ? { status: 'error', code: data.last_error } : { status: 'ok' }
  }
  return runSync(storeFor(database, slug), read)
}

// A place whose secrets are not there is not an error: it waits, empty,
// until the owner adds them.

async function syncMonobank(database: SupabaseClient): Promise<SyncResult> {
  const token = Deno.env.get('MONOBANK_TOKEN')?.trim()
  if (!token) return { status: 'ok' }
  let sources: SpendingSource[] | null = null
  const result = await syncUnlessTooSoon(database, 'monobank', async () => {
    const { sources: listed, ...balance } = await readMonobank(token, kyivDay(new Date()))
    sources = listed
    return balance
  })
  if (sources) await saveSources(database, sources)
  return result
}

/** The cards and jars to read payments from. Not worth failing the balance for. */
async function saveSources(database: SupabaseClient, sources: SpendingSource[]): Promise<void> {
  try {
    const saved = await database
      .from('finance_statements')
      .upsert(sources.map((source) => ({ ...source, open: true })))
    if (saved.error) throw saved.error
    const closed = await database
      .from('finance_statements')
      .update({ open: false })
      .not('id', 'in', `(${sources.map(({ id }) => `"${id}"`).join(',')})`)
    if (closed.error) throw closed.error
  } catch {
    console.error('finance-sync: the list of cards could not be saved')
  }
}

/** One request to monobank for payments, if any is due. */
async function syncStatements(database: SupabaseClient): Promise<SyncResult> {
  const token = Deno.env.get('MONOBANK_TOKEN')?.trim()
  if (!token) return { status: 'ok' }

  const { data, error } = await database
    .from('finance_statements')
    .select('id, covered_from, covered_to, span_days, last_attempt_at, last_error')
    .eq('open', true)
  if (error) throw error
  const now = new Date()
  const step = nextStep(
    data.map((row): Source => ({
      id: row.id,
      coveredFrom: row.covered_from,
      coveredTo: row.covered_to,
      spanDays: Number(row.span_days),
      lastAttemptAt: row.last_attempt_at,
      lastError: row.last_error,
    })),
    now,
  )
  if (!step) return { status: 'ok' }

  async function update(values: Record<string, unknown>): Promise<void> {
    const { error } = await database.from('finance_statements').update(values).eq('id', step!.id)
    if (error) throw error
  }
  await update({ last_attempt_at: now.toISOString() })

  try {
    const payments = await readStatement(token, step.id, step.from, step.to)
    if (payments === null) {
      // Too many for one reply. Nothing is saved; next time asks for less.
      const row = data.find(({ id }) => id === step.id)!
      await update({ span_days: Number(row.span_days) / 2 })
      return { status: 'ok' }
    }
    const { error } = await database.rpc('finance_save_statement', {
      p_source: step.id,
      p_from: step.from.toISOString(),
      p_to: step.to.toISOString(),
      p_covered_from: step.coveredFrom.toISOString(),
      p_covered_to: step.coveredTo.toISOString(),
      p_payments: payments,
    })
    if (error) throw error
    return { status: 'ok' }
  } catch (error) {
    if (!(error instanceof SyncError)) throw error
    await update({ last_error: error.code })
    return { status: 'error', code: error.code }
  }
}

async function syncIbkr(database: SupabaseClient): Promise<SyncResult> {
  const token = Deno.env.get('IBKR_FLEX_TOKEN')?.trim()
  const queryId = Deno.env.get('IBKR_FLEX_QUERY_ID')?.trim()
  if (!token && !queryId) return { status: 'ok' }
  return await syncUnlessTooSoon(database, 'ibkr', async () => {
    if (!token || !queryId) throw new SyncError('not_configured')
    return await readIbkr({ token, queryId }, kyivDay(new Date()))
  })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: CORS })

  try {
    if (!(await isAllowed(request.headers, Deno.env.get('FINANCE_SYNC_SECRET'), isOwner))) {
      return new Response(null, { status: 401, headers: CORS })
    }

    const database = client(projectKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'))
    const { job } = (await request.json().catch(() => null)) ?? {}
    if (job === 'statements') {
      return Response.json(await syncStatements(database), { headers: CORS })
    }

    // Settled, so that one place's trouble never cuts another's short.
    const places = await Promise.allSettled([
      syncBybit(database),
      syncMonobank(database),
      syncIbkr(database),
      saveRates(database).then((): SyncResult => ({ status: 'ok' })),
    ])
    const results = places.map((place) => {
      if (place.status === 'rejected') throw place.reason
      return place.value
    })
    const result = results.find(({ status }) => status === 'error') ?? results[0]
    return Response.json(result, { headers: CORS })
  } catch {
    console.error('finance-sync: the database could not be reached or written')
    return new Response(null, { status: 500, headers: CORS })
  }
})
