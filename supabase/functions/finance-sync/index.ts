import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { readBybit, SyncError } from '../_shared/bybit.ts'
import { isAllowed } from './caller.ts'
import { runSync, type Store } from './sync.ts'

/**
 * Reads the Bybit balance and saves it as today's.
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
  const { data, error } = await client(key, { Authorization: authorization }).rpc('is_admin')
  return !error && data === true
}

function bybitStore(): Store {
  const database = client(projectKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'))

  async function updateAccount(values: Record<string, unknown>): Promise<string> {
    const { data, error } = await database
      .from('finance_accounts')
      .update(values)
      .eq('slug', 'bybit')
      .select('id')
      .single()
    if (error) throw error
    return data.id as string
  }

  return {
    async recordAttempt(at) {
      await updateAccount({ last_attempt_at: at })
    },
    async saveSuccess({ day, takenAt, amount, parts, keyExpiresAt }) {
      const { data, error } = await database
        .from('finance_accounts')
        .select('id')
        .eq('slug', 'bybit')
        .single()
      if (error) throw error

      const saved = await database
        .from('finance_snapshots')
        .upsert({ account_id: data.id, day, amount, parts, taken_at: takenAt })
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

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: CORS })

  try {
    if (!(await isAllowed(request.headers, Deno.env.get('FINANCE_SYNC_SECRET'), isOwner))) {
      return new Response(null, { status: 401, headers: CORS })
    }

    const result = await runSync(bybitStore(), () => {
      const key = Deno.env.get('BYBIT_API_KEY')
      const secret = Deno.env.get('BYBIT_API_SECRET')
      if (!key || !secret) throw new SyncError('not_configured')
      return readBybit({ key, secret })
    })
    return Response.json(result, { headers: CORS })
  } catch {
    console.error('finance-sync: the database could not be reached or written')
    return new Response(null, { status: 500, headers: CORS })
  }
})
