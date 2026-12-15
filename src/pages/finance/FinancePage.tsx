import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'
import Container from '@mui/material/Container'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import RefreshIcon from '@mui/icons-material/Refresh'
import Seo from '../../components/Seo'
import Footer from '../../components/Footer'
import { useDeclarePageChrome } from '../../components/pageChrome'
import { formatDateOnly, todayIso } from '../../lib/formatDate'
import {
  MANUAL_PLACES,
  getAccounts,
  getEarnings,
  getRates,
  getSales,
  getSnapshots,
  refreshFinance,
  type FinanceAccount,
} from '../../lib/finance/db'
import {
  changeWording,
  inRange,
  isStale,
  type Range,
  type Snapshot,
} from '../../lib/finance/history'
import { rateOn, totalChange, totalHistory, type Rate } from '../../lib/finance/total'
import type { Earning } from '../../lib/finance/earnings'
import type { Sale } from '../../lib/finance/sales'
import BalanceLine from './BalanceLine'
import ManualRow from './ManualRow'
import SalesRow from './SalesRow'
import SpendingView from './SpendingView'
import PlaceRow from './PlaceRow'
import { formatMoney } from './money'
import { formatMoment } from './when'

/**
 * Everything the owner has: a total, how it moves, and a line per place.
 *
 * Behind <RequireAuth admin>, and the database enforces the same thing
 * independently (migrations 0026 to 0028). Balances are written by the
 * finance-sync function, each morning and on Refresh; cash, bank
 * accounts, deposits and bonds are typed in here. Totals are in dollars, at each day's own rate,
 * with hryvnias beside them.
 *
 * A figure is never shown without saying when it is from, because a
 * sync that quietly stopped would otherwise look like a calm month.
 */

const RANGES: Range[] = ['month', 'year', 'all']
const CLOCK_MS = 5 * 60 * 1000

interface Place {
  account: FinanceAccount
  snapshots: Snapshot[]
  /** What it has paid out. Only synced places have any. */
  earnings: Earning[]
}

interface Finances {
  places: Place[]
  rates: Rate[]
  sales: Sale[]
}

const TOTAL_CURRENCY = 'USD'
const WHOLE = { maximumFractionDigits: 0 }

async function loadFinances(): Promise<Finances> {
  const [accounts, rates, sales] = await Promise.all([getAccounts(), getRates(), getSales()])
  const places = await Promise.all(
    accounts.map(async (account) => {
      const [snapshots, earnings] = await Promise.all([
        getSnapshots(account.id),
        account.kind === 'synced' ? getEarnings(account.id) : [],
      ])
      return { account, snapshots, earnings }
    }),
  )
  return { places, rates, sales }
}

export default function FinancePage() {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? i18n.language
  useDeclarePageChrome({ width: false })

  // In the address, so a reload or a bookmark comes back to it.
  const [params, setParams] = useSearchParams()
  const spending = params.get('view') === 'spending'

  const [finances, setFinances] = useState<Finances | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const [range, setRange] = useState<Range>('month')
  // Moved along with each load, so ages are measured from then.
  const [now, setNow] = useState(() => new Date())

  // Loads can overlap, and a slow old one must not undo a newer one.
  const latestLoad = useRef(0)

  const load = useCallback(async () => {
    const mine = ++latestLoad.current
    try {
      const loaded = await loadFinances()
      if (mine !== latestLoad.current) return
      setFinances(loaded)
      setLoadFailed(false)
    } catch {
      if (mine !== latestLoad.current) return
      setLoadFailed(true)
    }
    setNow(new Date())
  }, [])

  useEffect(() => {
    void load()

    // A tab left open would go on showing an old total as if it were
    // today's: coming back to it reloads, and while it stays in view
    // the clock moves on, so the figure is marked once it is too old.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }
    const clock = setInterval(() => setNow(new Date()), CLOCK_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(clock)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  async function refresh() {
    setRefreshing(true)
    setRefreshFailed(false)
    try {
      // A sync that ran and failed has saved its reason, which the
      // reload below brings in; only not reaching it needs saying here.
      await refreshFinance()
    } catch {
      setRefreshFailed(true)
    }
    await load()
    setRefreshing(false)
  }

  const places = finances?.places ?? null
  const rates = finances?.rates ?? []
  const synced = places?.filter(({ account }) => account.kind === 'synced') ?? []
  const manual = MANUAL_PLACES.map((place) => ({
    place,
    places:
      places?.filter(
        ({ account }) => account.kind === 'manual' && account.slug.startsWith(`${place}-`),
      ) ?? [],
  })).filter((entry) => entry.places.length > 0)

  const holdings = (places ?? []).map(({ account, snapshots }) => ({
    currency: account.currency,
    snapshots,
  }))
  const history = totalHistory(holdings, rates)
  const latest = history?.[history.length - 1]
  const hasFigures = holdings.some(({ snapshots }) => snapshots.length > 0)
  const today = todayIso(now)
  const dollar = latest ? rateOn(rates, 'USD', latest.day) : null
  const change = totalChange(holdings, rates)
  const visible = inRange(history ?? [], range, today)
  const rateDay = rates.filter(({ day }) => day <= today).pop()?.day

  return (
    <Container maxWidth={false} disableGutters>
      <Seo
        title={t('finance.seoTitle')}
        description={t('finance.seoDescription')}
        path="/finance"
        noIndex
      />
      <Paper elevation={0} sx={{ p: { xs: 2, sm: 4 } }}>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
            {spending ? t('finance.spending.title') : t('finance.title')}
          </Typography>
          {/* It brings in balances; payments have a schedule of their own. */}
          {!spending && (
            <Button
              size="small"
              startIcon={refreshing ? <CircularProgress size={16} /> : <RefreshIcon />}
              disabled={refreshing || places === null}
              onClick={() => void refresh()}
            >
              {refreshing ? t('finance.refreshing') : t('finance.refresh')}
            </Button>
          )}
        </Stack>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={spending ? 'spending' : 'balances'}
          aria-label={t('finance.view')}
          onChange={(_, next: string | null) =>
            next && setParams(next === 'spending' ? { view: 'spending' } : {}, { replace: true })
          }
          sx={{ mb: 2 }}
        >
          {['balances', 'spending'].map((option) => (
            <ToggleButton key={option} value={option} sx={{ px: 2, py: 0.5 }}>
              {t(`finance.views.${option}`)}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>

        {loadFailed && (
          <Alert
            severity="error"
            sx={{ mb: 2 }}
            action={
              <Button color="inherit" size="small" onClick={() => void load()}>
                {t('finance.retry')}
              </Button>
            }
          >
            {t('finance.loadError')}
          </Alert>
        )}
        {places === null && !loadFailed && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
            <CircularProgress />
          </Box>
        )}

        {spending && finances && <SpendingView rates={rates} now={now} locale={locale} />}

        {!spending && (
          <>
            {refreshFailed && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {t('finance.refreshError')}
              </Alert>
            )}

            {synced.map(({ account, snapshots }) => {
              const { lastError, lastSuccessAt } = account
              const asOf = snapshots[snapshots.length - 1]?.asOf
              if (!lastError && !(snapshots.length > 0 && isStale(lastSuccessAt, now))) return null
              return (
                <Alert key={account.id} severity="warning" sx={{ mb: 2 }}>
                  {lastError
                    ? `${t('finance.syncFailed', { name: account.name })} ${t(`finance.errors.${lastError}`)}`
                    : t('finance.stale', { name: account.name })}
                  {lastSuccessAt &&
                    ` ${t('finance.showingFrom', {
                      when: asOf ? formatDateOnly(asOf, locale) : formatMoment(lastSuccessAt, now, locale),
                    })}`}
                </Alert>
              )
            })}

            {places !== null && !hasFigures && (
              <Typography color="text.secondary" sx={{ mb: 2 }}>
                {t('finance.empty')}
              </Typography>
            )}
            {hasFigures && history === null && (
              <Alert severity="warning" sx={{ mb: 2 }}>
                {t('finance.noRate')}
              </Alert>
            )}

            {history && latest && (
              <>
                <Typography
                  sx={{ fontSize: { xs: '2rem', sm: '2.5rem' }, fontWeight: 700, lineHeight: 1.2 }}
                >
                  {formatMoney(latest.amount, TOTAL_CURRENCY, locale, WHOLE)}
                  {dollar !== null && (
                    <Typography component="span" color="text.secondary" sx={{ ml: 1.5 }}>
                      {formatMoney(latest.amount * dollar, 'UAH', locale, WHOLE)}
                    </Typography>
                  )}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  {change
                    ? t(`finance.${changeWording(change, today)}`, {
                        amount: formatMoney(change.amount, TOTAL_CURRENCY, locale, {
                          ...WHOLE,
                          signDisplay: 'exceptZero',
                        }),
                        day: formatDateOnly(change.since, locale),
                        until: formatDateOnly(change.until, locale),
                      })
                    : t('finance.historyStarts', { day: formatDateOnly(latest.day, locale) })}
                </Typography>

                {history.length > 1 && (
                  <Box sx={{ mb: 3 }}>
                    <ToggleButtonGroup
                      exclusive
                      size="small"
                      value={range}
                      aria-label={t('finance.range')}
                      onChange={(_, next: Range | null) => next && setRange(next)}
                      sx={{ mb: 1 }}
                    >
                      {RANGES.map((option) => (
                        <ToggleButton key={option} value={option} sx={{ px: 1.5, py: 0.25 }}>
                          {t(`finance.ranges.${option}`)}
                        </ToggleButton>
                      ))}
                    </ToggleButtonGroup>
                    {visible.length > 0 ? (
                      <BalanceLine
                        key={range}
                        snapshots={visible}
                        currency={TOTAL_CURRENCY}
                        locale={locale}
                      />
                    ) : (
                      <Typography variant="body2" color="text.secondary">
                        {t('finance.emptyRange')}
                      </Typography>
                    )}
                  </Box>
                )}
              </>
            )}

            <Box
              sx={{
                display: 'grid',
                columnGap: 2,
                // So that opening one place does not stretch its neighbours.
                alignItems: 'start',
                gridTemplateColumns: {
                  xs: 'minmax(0, 1fr)',
                  lg: 'repeat(2, minmax(0, 1fr))',
                  xl: 'repeat(3, minmax(0, 1fr))',
                },
              }}
            >
              {synced.map(({ account, snapshots, earnings }) => (
                <PlaceRow
                  key={account.id}
                  account={account}
                  latest={snapshots[snapshots.length - 1]}
                  earnings={earnings}
                  rates={rates}
                  now={now}
                  locale={locale}
                />
              ))}
              {manual.map((entry) => (
                <ManualRow
                  key={entry.place}
                  place={entry.place}
                  places={entry.places}
                  rates={rates}
                  now={now}
                  locale={locale}
                  onSaved={load}
                />
              ))}
            </Box>

            {finances && (
              <SalesRow sales={finances.sales} rates={rates} now={now} locale={locale} onSaved={load} />
            )}
          </>
        )}

        {rateDay && (
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
            {t('finance.rates', {
              day: formatDateOnly(rateDay, locale),
              rates: ['USD', 'EUR']
                .flatMap((currency) => {
                  const rate = rateOn(rates, currency, today)
                  return rate === null ? [] : [`${currency} ${rate.toLocaleString(locale, { maximumFractionDigits: 4 })}`]
                })
                .join(' · '),
            })}
          </Typography>
        )}

        <Footer />
      </Paper>
    </Container>
  )
}
