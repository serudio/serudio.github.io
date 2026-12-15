import { useEffect, useState, type ReactNode } from 'react'
import { FINANCE_PATH, needsCleanLoad, THIRD_PARTY_SCRIPTS } from '../../lib/ownScripts'

/** The path this document was loaded from, whatever the router shows now. */
function loadedPath(): string {
  const [entry] = performance.getEntriesByType('navigation')
  return entry ? new URL(entry.name).pathname : ''
}

/**
 * Renders its children only in a document free of third-party scripts,
 * loading one if this is not it. See src/lib/ownScripts.ts.
 */
export default function OwnScriptsOnly({ children }: { children: ReactNode }) {
  const [reload] = useState(() =>
    needsCleanLoad(document.querySelector(THIRD_PARTY_SCRIPTS) !== null, loadedPath()),
  )

  useEffect(() => {
    if (reload) window.location.replace(FINANCE_PATH)
  }, [reload])

  return reload ? null : <>{children}</>
}
