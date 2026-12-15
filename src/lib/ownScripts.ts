/**
 * Keeping Google's ad and analytics code off /finance.
 *
 * Both are loaded by index.html for the whole site, and a script on a
 * page can read everything on it. A page showing the owner's balances
 * has no use for either, so its own HTML file is written without them.
 *
 * That covers opening /finance directly. Coming from another page of the
 * site changes the route but not the document, scripts included, which
 * is what <OwnScriptsOnly> is for.
 */

export const FINANCE_PATH = '/finance'

const THIRD_PARTY = /googlesyndication\.com|googletagmanager\.com/
export const THIRD_PARTY_SCRIPTS =
  'script[src*="googlesyndication.com"], script[src*="googletagmanager.com"]'

/** The page's HTML without those two. Throws rather than quietly leaving one in. */
export function ownScriptsOnly(html: string): string {
  let removed = 0
  const result = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, (script) => {
    if (!THIRD_PARTY.test(script)) return script
    removed += 1
    return ''
  })
  if (removed !== 2) {
    throw new Error(
      `Expected to remove the ad and analytics scripts, removed ${removed} — update src/lib/ownScripts.ts`,
    )
  }
  return result
}

/**
 * Whether to load /finance afresh. Never twice: if a document loaded
 * there still has the scripts, another load would only bring them again.
 */
export function needsCleanLoad(hasThirdPartyScripts: boolean, loadedPath: string): boolean {
  return hasThirdPartyScripts && loadedPath !== FINANCE_PATH
}
