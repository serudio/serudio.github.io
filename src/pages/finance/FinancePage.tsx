import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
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
import { formatDateOnly, todayIso } from '../../lib/formatDate'
import {
  getAccounts,
  getSnapshots,
  refreshFinance,
  type FinanceAccount,
} from '../../lib/finance/db'
import {
  changeOver,
  changeWording,
  inRange,
  isStale,
  type Range,
  type Snapshot,
} from '../../lib/finance/history'
import BalanceLine from './BalanceLine'
import PlaceRow from './PlaceRow'
import { formatMoney } from './money'
import { formatMoment } from './when'

/**
 * Everything the owner has: a total, how it moves, and a line per place.
 *
 * Behind <RequireAuth admin>, and the database enforces the same thing
 * independently (migration 0026). The page only reads; balances are
 * written by the finance-sync function, each morning and on Refresh.
 *
 * A figure is never shown without saying when it is from, because a
 * sync that quietly stopped would otherwise look like a calm month.
 */

const RANGES: Range[] = ['month', 'year', 'all']
const CLOCK_MS = 5 * 60 * 1000

interface Place {
  account: FinanceAccount
  snapshots: Snapshot[]
}

async function loadPlaces(): Promise<Place[]> {
  const accounts = await getAccounts()
  return Promise.all(
    accounts.map(async (account) => ({ account, snapshots: await getSnapshots(account.id) })),
  )
}

export default function FinancePage() {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? i18n.language

  const [places, setPlaces] = useState<Place[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const [range, setRange] = useState<Range>('month')
  // Moved along with each load, so ages are measured from then.
  const [now, setNow] = useState(() => new Date())

  const load = useCallback(async () => {
    try {
      setPlaces(await loadPlaces())
      setLoadFailed(false)
    } catch {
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

  // One place so far, so the total is its balance. Adding up places in
  // different currencies arrives together with the second one.
  const main = places?.[0]
  const snapshots = main?.snapshots ?? []
  const latest = snapshots[snapshots.length - 1]
  const today = todayIso(now)
  const change = changeOver(snapshots)
  const visible = inRange(snapshots, range, today)

  return (
    <Container maxWidth="sm" disableGutters>
      <Seo
        title={t('finance.seoTitle')}
        description={t('finance.seoDescription')}
        path="/finance"
        noIndex
      />
      <Paper elevation={0} sx={{ p: { xs: 2, sm: 4 } }}>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
            {t('finance.title')}
          </Typography>
          <Button
            size="small"
            startIcon={refreshing ? <CircularProgress size={16} /> : <RefreshIcon />}
            disabled={refreshing || places === null}
            onClick={() => void refresh()}
          >
            {refreshing ? t('finance.refreshing') : t('finance.refresh')}
          </Button>
        </Stack>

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
        {refreshFailed && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {t('finance.refreshError')}
          </Alert>
        )}

        {places === null && !loadFailed && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
            <CircularProgress />
          </Box>
        )}

        {main?.account.lastError && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            {t('finance.syncFailed', { name: main.account.name })}{' '}
            {t(`finance.errors.${main.account.lastError}`)}
            {main.account.lastSuccessAt &&
              ` ${t('finance.showingFrom', {
                when: formatMoment(main.account.lastSuccessAt, now, locale),
              })}`}
          </Alert>
        )}
        {main && latest && !main.account.lastError && isStale(main.account.lastSuccessAt, now) && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            {t('finance.stale')}
            {main.account.lastSuccessAt &&
              ` ${t('finance.showingFrom', {
                when: formatMoment(main.account.lastSuccessAt, now, locale),
              })}`}
          </Alert>
        )}

        {places !== null && !latest && (
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            {t('finance.empty')}
          </Typography>
        )}

        {main && latest && (
          <>
            <Typography
              sx={{ fontSize: { xs: '2rem', sm: '2.5rem' }, fontWeight: 700, lineHeight: 1.2 }}
            >
              {formatMoney(latest.amount, main.account.currency, locale)}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              {change
                ? t(`finance.${changeWording(change, today)}`, {
                    amount: formatMoney(change.amount, main.account.currency, locale, {
                      signDisplay: 'exceptZero',
                    }),
                    day: formatDateOnly(change.since, locale),
                    until: formatDateOnly(change.until, locale),
                  })
                : t('finance.historyStarts', { day: formatDateOnly(latest.day, locale) })}
            </Typography>

            {snapshots.length > 1 && (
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
                    currency={main.account.currency}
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

        {places?.map(({ account, snapshots: history }) => (
          <PlaceRow
            key={account.id}
            account={account}
            latest={history[history.length - 1]}
            now={now}
            locale={locale}
          />
        ))}

        <Footer />
      </Paper>
    </Container>
  )
}
