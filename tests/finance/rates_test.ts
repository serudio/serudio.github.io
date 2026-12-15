import assert from 'node:assert/strict'
import { readRates } from '../../supabase/functions/_shared/nbu.ts'

function bank(replies: Record<string, Response | Error>) {
  const urls: string[] = []
  const fetcher = ((input: string | URL | Request) => {
    const url = String(input)
    urls.push(url)
    const reply = replies[new URL(url).searchParams.get('valcode')!]
    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply)
  }) as typeof fetch
  return { fetcher, urls }
}
const rate = (cc: string, value: unknown) =>
  new Response(JSON.stringify([{ cc, rate: value, exchangedate: '15.12.2026' }]))

Deno.test('both rates are read for the day asked', async () => {
  const { fetcher, urls } = bank({ USD: rate('USD', 45.3354), EUR: rate('EUR', 48.785) })
  assert.deepEqual(await readRates('2026-12-15', fetcher), [
    { day: '2026-12-15', currency: 'USD', uah: 45.3354 },
    { day: '2026-12-15', currency: 'EUR', uah: 48.785 },
  ])
  assert.ok(urls.every((url) => url.startsWith('https://bank.gov.ua/') && url.includes('date=20261215')))
})

Deno.test('a rate is filed under the day the bank gives it, not the day asked', async () => {
  const { fetcher } = bank({ USD: rate('USD', 45), EUR: rate('EUR', 48) })
  assert.equal((await readRates('2026-12-16', fetcher))[0].day, '2026-12-15')
})

Deno.test('a useless reply fails instead of becoming a rate', async () => {
  for (const bad of [
    rate('USD', 0), rate('USD', null), rate('USD', '45'), rate('EUR', 45),
    new Response('[]'), new Response('<html>'), new Response('[]', { status: 403 }), new Error('down'),
    new Response(JSON.stringify([{ cc: 'USD', rate: 45, exchangedate: 'soon' }])),
  ]) {
    const { fetcher } = bank({ USD: bad, EUR: rate('EUR', 48) })
    await assert.rejects(readRates('2026-12-15', fetcher))
  }
})
