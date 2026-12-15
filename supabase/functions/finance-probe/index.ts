import { readBybit, SyncError } from '../_shared/bybit.ts'

/**
 * Throwaway: answers one question, whether Bybit can be read from here.
 * Replaced by finance-sync. Logs nothing, because the reply holds a
 * real balance.
 */
Deno.serve(async (request) => {
  const expected = Deno.env.get('FINANCE_SYNC_SECRET')
  if (!expected || request.headers.get('x-sync-secret') !== expected) {
    return new Response(null, { status: 401 })
  }

  const key = Deno.env.get('BYBIT_API_KEY')
  const secret = Deno.env.get('BYBIT_API_SECRET')
  if (!key || !secret) return Response.json({ ok: false, code: 'not_configured' })

  try {
    return Response.json({ ok: true, ...(await readBybit({ key, secret })) })
  } catch (error) {
    const code = error instanceof SyncError ? error.code : 'unexpected'
    return Response.json({ ok: false, code })
  }
})
