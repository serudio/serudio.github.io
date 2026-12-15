import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { needsCleanLoad, ownScriptsOnly } from '../../src/lib/ownScripts.ts'

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const scripts = (page: string) => page.match(/<script\b[^>]*>[\s\S]*?<\/script>/g) ?? []

Deno.test('the real index.html loses the ad and analytics scripts, and only those', () => {
  const before = scripts(html)
  const after = scripts(ownScriptsOnly(html))
  assert.equal(after.length, before.length - 2)
  assert.ok(!after.join().match(/googlesyndication|googletagmanager|gtag/))
  assert.ok(after.join().includes('/src/main.tsx'))
  assert.ok(after.join().includes('application/ld+json'))
})

Deno.test('a page where they cannot be found fails loudly', () => {
  assert.throws(() => ownScriptsOnly('<script type="module" src="/a.js"></script>'))
})

Deno.test('arriving from another page with those scripts needs a clean load', () => {
  assert.equal(needsCleanLoad(true, '/'), true)
  assert.equal(needsCleanLoad(true, '/finance/'), true)
})

Deno.test('a page without them is used as it is', () => {
  assert.equal(needsCleanLoad(false, '/'), false)
  assert.equal(needsCleanLoad(false, '/finance'), false)
})

Deno.test('a clean load that still has them does not reload forever', () => {
  assert.equal(needsCleanLoad(true, '/finance'), false)
})
