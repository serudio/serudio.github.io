import { timingSafeEqual } from 'node:crypto'

async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
}

/**
 * Two callers may start a sync: the daily schedule, which knows a secret
 * made only for this, and the owner, who is signed in.
 *
 * Hashing first gives both sides one length, so the comparison tells an
 * outsider nothing, not even how long the secret is.
 */
export async function isAllowed(
  headers: Headers,
  syncSecret: string | undefined,
  isOwner: (authorization: string) => Promise<boolean>,
): Promise<boolean> {
  const given = headers.get('x-sync-secret')
  if (syncSecret && given && timingSafeEqual(await digest(given), await digest(syncSecret))) {
    return true
  }

  const authorization = headers.get('authorization')
  return authorization ? await isOwner(authorization) : false
}
