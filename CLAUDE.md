# serudio.github.io

Personal site: React + TypeScript + MUI, built with Vite, deployed to
GitHub Pages via GitHub Actions (`.github/workflows/deploy.yml`).

Read this before adding a page, route, or feature — it covers things
that are easy to silently break: SEO, AdSense, i18n, and the eventual
domain move.

## SEO

- This is a client-rendered SPA. Non-JS crawlers and social share bots
  (Facebook/Twitter/LinkedIn previews, etc.) only ever see the **static**
  `index.html` — they don't execute `src/components/Seo.tsx`
  (react-helmet-async). So:
  - Keep `index.html`'s title/description/canonical/OG/Twitter/JSON-LD
    tags accurate for the **home page** — that's what search engines and
    link previews actually index.
  - Per-route overrides via `<Seo />` only benefit real browsers and
    JS-rendering crawlers (Googlebot). Treat them as a bonus, not the
    source of truth.
  - If the site grows real content-heavy pages where ranking matters
    beyond the home page, revisit this — move to prerendering/SSG (e.g.
    Astro, vite-plugin-ssr, or a prerender build step) so every route
    ships real HTML.
- `public/robots.txt` and `public/sitemap.xml` are **generated**, not
  hand-edited — see `scripts/generate-seo-files.ts` (runs automatically
  via the `predev`/`prebuild` npm scripts). It pulls routes from
  `src/data/converters.ts` automatically, plus a small hardcoded list of
  static routes in the script — add any new *non-converter* route there.
- Every canonical/OG/sitemap URL is derived from `SITE_URL` in
  `src/config/site.ts` — never hardcode `https://serudio.github.io` (or
  any domain) elsewhere. See "Domain" below.
- Every new page needs exactly one `<h1>` and a distinct
  title/description. Every new image needs meaningful `alt` text.
- New converters: add one entry to `src/data/converters.ts` — the
  `/converters` index, its route, and the sitemap all pick it up
  automatically. Don't add converter routes anywhere else by hand.

## AdSense

- Client/publisher id: `ADSENSE_CLIENT_ID` in `src/config/site.ts`
  (currently `ca-pub-7505878489573686`). The loader script lives in
  `index.html`.
- `public/ads.txt` must always list this publisher id — if it's ever
  removed or the account changes, AdSense stops paying out. Don't delete
  it without updating the id there too.
- To add a real ad unit: create it in the AdSense dashboard, then use
  `<AdSlot slotId="..." />` (`src/components/AdSlot.tsx`) — don't
  hand-roll another `<ins class="adsbygoogle">` element or a second
  loader script. Placeholder slot ids (starting with `TODO`) are
  deliberately inert — replace the id, don't just remove the guard.
- Keep ad density reasonable and place ads where they can't be mistaken
  for navigation/content (AdSense policy) or hurt Core Web Vitals/layout
  stability (SEO). `ConverterPageLayout` already includes one ad slot per
  converter page — that's the intended density until told otherwise.
- `public/privacy.html` and `src/pages/PrivacyPage.tsx` describe
  AdSense's cookie use — keep both in sync if the ad setup changes.
- If EU/UK traffic starts to matter, AdSense requires a consent
  mechanism (a Google-certified CMP or Consent Mode) for personalized
  ads — not implemented yet. Flag this to the user before enabling
  personalized ads for EEA/UK visitors.

## Internationalization

- Two languages: Ukrainian (`uk`) and English (`en`), via i18next +
  react-i18next. Every UI string is a key in
  `src/i18n/locales/uk.json` / `en.json` — never hardcode literal
  user-facing text in a component; add the key to **both** files (a
  missing key silently falls back to `en`, or shows the raw key if `en`
  is also missing it).
- Default language: Ukrainian for Ukrainian-speaking visitors, English
  for everyone else, detected from `navigator.language` (see
  `src/i18n/index.ts`). This is a browser-setting heuristic, not real
  geo-IP — there's no server here to do IP lookups, and a client-side
  geo-IP call would mean a third-party network request for every
  visitor. If defaulting by actual visitor location (e.g. Ukrainian for
  anyone browsing from Ukraine regardless of browser language) turns out
  to matter, that needs a geo-IP service — a separate, explicit decision
  to make with the user, not something to add quietly.
- An explicit choice via `<LanguageSwitcher />` is remembered in
  `localStorage` and always wins over the auto-detected default after
  that.
- Converters store `nameKey`/`descriptionKey`/`titleKey`/`seoDescriptionKey`
  in `src/data/converters.ts`, not literal strings — a new converter
  needs matching keys under `converters.<slug>.*` in both locale files.
- `index.html`'s static tags and `public/privacy.html` (the no-JS
  fallback) are **Ukrainian only, always** — they're static files with
  no visitor-specific rendering, so there's one fixed version. This is
  the same non-JS-crawler caveat as in "SEO" above: search engines and
  share-preview bots see this fixed Ukrainian version regardless of the
  visitor's actual language. If serving genuinely different content per
  language to crawlers ever matters, that means separate indexable URLs
  per locale (e.g. `/en/...`) with hreflang tags — a real routing/SEO
  project, not a small addition; flag it before starting.

## Auth and Supabase

- One Supabase project backs everything here. `src/lib/supabase.ts`
  creates a **single** client — don't create a second one anywhere; two
  clients race each other refreshing the same token.
- Sign-in is Google OAuth via Supabase. The session lives in
  `localStorage` under a key derived from the project ref, so **every
  page on this origin shares one sign-in automatically**. That is what
  makes auth work across projects in this repo with no extra plumbing —
  and why a new project needs no auth code of its own.
- `<AuthProvider>` (mounted above the router in `main.tsx`) owns the
  session; read it with `useAuth()`. Gate a route with `<RequireAuth>`
  for any signed-in visitor, or `<RequireAuth admin>` for the owner.
  Unauthenticated visitors are sent to `/signin`, which returns them to
  the page they wanted (`src/auth/returnTo.ts` survives the OAuth round
  trip, because Google always redirects back to the site root).
- **Guards are UX, not security.** This is a client-side app: anyone can
  edit the JS or call the API directly. Anything that must be protected
  has to be enforced by row-level security in Postgres as well — see
  `supabase/migrations/0003_admin_write_access.sql`, which checks the
  email on the signed JWT.
- Admin addresses live in `src/config/auth.ts` **and** in that migration.
  Changing who is an admin means changing both.
- Env vars: `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` (public — they
  ship in the bundle; set as repo *Variables*, not Secrets) and
  `SUPABASE_DB_URL` (local only, for migrations). See `.env.example`.
- Migrations: `npm run db:migrate` applies everything in
  `supabase/migrations/` and records it in `schema_migrations`. **CI
  never runs migrations** — the deploy workflow only builds. Apply a
  migration locally *before* pushing code that depends on it.
- Since 2026-10-30 Supabase no longer grants Data API access to new
  tables automatically: every new table needs explicit `grant` statements
  in the migration that creates it (see `0008_explicit_api_grants.sql`).
- The free-tier project pauses after 7 idle days, which takes the data
  offline. `.github/workflows/keepalive.yml` reads one row every third
  day to prevent that, and fails loudly if the project is already down.

## Book Rent (/books/)

- Catalogue at `/books/`, owner-only admin at `/books/admin`.
- **The trailing slash is load-bearing.** This app used to be its own
  repo, and Google indexed `https://serudio.github.io/books/`. That is
  why `scripts/generate-route-pages.ts` writes `books/index.html` instead
  of the `books.html` it writes for every other route — see the comment
  on that entry. Don't "fix" it to match the others.
- `src/data/books.ts` holds a snapshot of the catalogue, shown when
  Supabase is unreachable. Refresh it with `npm run fallback:sync` after
  the real catalogue changes noticeably; it refuses to write an empty
  list.
- A book with no price/pledge of its own inherits the standard rate from
  `src/data/booksPricing.ts`, so only exceptions need filling in. A
  deliberate `0` is still honoured as free.
- Deleting a book sets `deleted_at` rather than dropping the row; the
  read policy hides trashed books from everyone but the admin.

## Finance (/finance)

- The owner's balances, for the owner only: `<RequireAuth admin>` on the
  route and `is_owner()` in migration 0027, which checks the Google identity
  rather than anything in the session a user can edit. It is linked from the account
  menu and, through `ownerLinks` in `homeLinks.ts`, from the home page, for
  the owner only. Keep it out of `homeLinks` itself and the sitemap, and
  never put an `<AdSlot>` on it.
- Google's ad and analytics scripts are kept off this page, because a
  script can read what the page shows: `src/lib/ownScripts.ts` strips them
  from its HTML file, and `<OwnScriptsOnly>` reloads when it is reached
  from another page. A third-party script added to `index.html` has to be
  added there too.
- Balances are written by the `finance-sync` Edge Function
  (`supabase/functions/`), twice every morning through pg_cron and on Refresh.
  No one can write them through the API, with one exception: cash,
  bank accounts, deposits and bonds, which the owner types in (USD, EUR,
  UAH) through `finance_set_amounts()` in migration 0028.
- Bybit Earn payouts are saved by the same sync in `finance_earnings`, and
  things sold are kept by the owner in `finance_sales` (migration 0029).
  Neither is added to the total: that money is already in a balance. A new
  sale starts with monobank's current rate, asked for by the browser.
- Totals are in dollars, with hryvnias smaller beside them, at the National Bank's rate for each day, saved
  in `finance_rates` by the same sync. `src/lib/finance/total.ts` adds it
  up and shows no total at all when a rate is missing.
- monobank (migration 0030) is one place in hryvnia whose parts carry their
  own currency. Its balances count the credit limit in, so the reader takes
  it off. It answers once a minute. Names, card numbers and IBANs in its
  reply are never saved. Without `MONOBANK_TOKEN` it is skipped quietly.
- IBKR (migration 0031) comes from its Flex Web Service: a report for the
  last business day, never a live balance. `as_of` on the snapshot is the
  day it is from; it is saved under the day it was fetched, so each day's
  total is made of that day's rows. IBKR takes the token in the address, so
  no address or caught error may be logged. Needs `IBKR_FLEX_TOKEN` and
  `IBKR_FLEX_QUERY_ID`; without both it is skipped quietly.
- Spending (migration 0032) is the second view of the page, `?view=spending`.
  monobank gives 31 days of one card a request, one request a minute, so a
  schedule asks for a step every two minutes while any is due (`job:
  statements`, planned by `nextStep()` in `_shared/statements.ts`). Payments
  are saved raw, without names, IBANs or comments of the other side; a
  transfer's description can still be a person's name. Categories are worked
  out in `src/lib/finance/spending.ts`: the owner's choice for that
  description (`finance_shops`), else a move between own cards, else the
  shop's type. ФОП accounts and cards outside UAH, USD and EUR are not read.
  The history starts on 1 January 2026, written in `statements.ts`,
  `spending.ts` and the migration.
- **Providers are read-only.** The function sends only GETs and refuses a
  Bybit key that can do more than read. Any provider added later must hold
  to the same rule.
- Providers' keys are Edge Function secrets in the Supabase dashboard,
  entered by the owner. They never belong in this repo, in `.env`, in a
  table or in a log. The Bybit key lasts about three months; to renew it,
  create a new read-only key and replace `BYBIT_API_KEY` and
  `BYBIT_API_SECRET` there. monobank's is `MONOBANK_TOKEN`.
  IBKR's token lasts at most a year.
- `FINANCE_SYNC_SECRET` (Edge Function secret) and `finance_sync_secret`
  (Vault) hold the same value: the schedule uses it to identify itself.
- The region is pinned to `eu-central-1` because Bybit refuses some
  countries, in `src/lib/finance/db.ts` and in the schedule.
- CI deploys neither functions nor migrations. After changing the function:
  `npx supabase functions deploy finance-sync --use-api --project-ref <ref>`.
- Tests: `npm run test:finance` (needs Deno).

## Domain

- Currently deployed at the default GitHub Pages user domain:
  `https://serudio.github.io`. A custom domain is planned for later.
- When the custom domain is ready:
  1. Update `SITE_URL` in `src/config/site.ts` — this alone fixes
     canonical URLs, OG/Twitter tags, the sitemap, and robots.txt.
  2. Add a `public/CNAME` file with the new domain.
  3. Set the custom domain in GitHub repo Settings -> Pages.
  4. Re-verify the domain in Google Search Console and update the
     AdSense site list.
  5. Update the `google-site-verification` meta tag in `index.html` if
     Google issues a new one for the new domain.
- Don't hardcode the github.io URL anywhere new — always import
  `SITE_URL` from `src/config/site.ts`.
