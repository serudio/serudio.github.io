import { existsSync } from 'node:fs'

// Throwaway, like the function it calls: `npm run finance:probe [region]`.
// Prints a real balance, so it is for the owner's own terminal.
if (existsSync('.env')) process.loadEnvFile('.env')

const url = process.env.VITE_SUPABASE_URL
const secret = process.env.FINANCE_SYNC_SECRET
if (!url || !secret) throw new Error('Missing VITE_SUPABASE_URL or FINANCE_SYNC_SECRET in .env')

const region = process.argv[2] ?? 'eu-central-1'
const response = await fetch(`${url}/functions/v1/finance-probe`, {
  method: 'POST',
  headers: { 'x-sync-secret': secret, 'x-region': region },
})

console.log(`HTTP ${response.status}`)
console.log(`Asked for ${region}, ran in ${response.headers.get('x-sb-edge-region') ?? 'unknown'}`)
console.log(await response.text())
