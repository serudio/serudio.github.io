import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import {
  SITE_URL,
  SITE_NAME,
  DEFAULT_TITLE,
  DEFAULT_DESCRIPTION,
  ADSENSE_CLIENT_ID,
} from './src/config/site'
import { FINANCE_PATH, ownScriptsOnly } from './src/lib/ownScripts'

// Fills __PLACEHOLDER__ tokens in index.html from the constants in
// src/config/site.ts, so the static SEO/OG/AdSense tags there and the
// values used at runtime (e.g. in <Seo />) come from one source. See
// src/config/site.ts for why this isn't an env var.
const htmlReplacements: Record<string, string> = {
  SITE_URL,
  SITE_NAME,
  DEFAULT_TITLE,
  DEFAULT_DESCRIPTION,
  ADSENSE_CLIENT_ID,
}

function htmlSiteConfigPlugin(): Plugin {
  return {
    name: 'html-site-config',
    transformIndexHtml(html, { originalUrl }) {
      const page = html.replace(/__(\w+)__/g, (match, key: string) => htmlReplacements[key] ?? match)
      // The dev server answers every route with this one file; the build
      // does the same for dist/finance.html in generate-route-pages.ts.
      return originalUrl?.split('?')[0] === FINANCE_PATH ? ownScriptsOnly(page) : page
    },
  }
}

// serudio.github.io is a user page served from the domain root,
// so the base path is always '/'.
export default defineConfig({
  base: '/',
  plugins: [react(), htmlSiteConfigPlugin()],
  build: {
    outDir: 'dist',
  },
})
