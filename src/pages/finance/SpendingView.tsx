import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'
import IconButton from '@mui/material/IconButton'
import Typography from '@mui/material/Typography'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import EditIcon from '@mui/icons-material/EditOutlined'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { formatDateOnly, formatMonth, todayIso } from '../../lib/formatDate'
import { isStale } from '../../lib/finance/history'
import {
  addMonths,
  comparison,
  FIRST_DAY,
  knownSince,
  monthSpending,
  sortPayments,
  type Entry,
} from '../../lib/finance/spending'
import { getSpending, type Spending } from '../../lib/finance/spendingDb'
import type { Rate } from '../../lib/finance/total'
import CategoryDialog from './CategoryDialog'
import { formatMoney } from './money'
import RowTotal from './RowTotal'

const WHOLE = { maximumFractionDigits: 0 }
const FIRST_MONTH = FIRST_DAY.slice(0, 7)

/**
 * A month's spending by category, from monobank payments. What each shop
 * is can be changed by the owner; everything else is worked out.
 */
export default function SpendingView({
  rates,
  now,
  locale,
}: {
  /** New each time the page reloads its data, which reloads this too. */
  rates: Rate[]
  now: Date
  locale: string
}) {
  const { t } = useTranslation()
  const [spending, setSpending] = useState<Spending | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [choosing, setChoosing] = useState<string | null>(null)

  // Loads can overlap, and a slow old one must not undo a newer one.
  const latestLoad = useRef(0)
  const load = useCallback(async () => {
    const mine = ++latestLoad.current
    try {
      const loaded = await getSpending()
      if (mine !== latestLoad.current) return
      setSpending(loaded)
      setLoadFailed(false)
    } catch {
      if (mine === latestLoad.current) setLoadFailed(true)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load, rates])

  const entries = useMemo(
    () => (spending ? sortPayments(spending.payments, spending.rules, rates) : []),
    [spending, rates],
  )

  const today = todayIso(now)
  const thisMonth = today.slice(0, 7)
  const month = picked ?? thisMonth
  const nameOf = (value: string, withYear = true) => {
    const [year, number] = value.split('-').map(Number)
    const name = formatMonth(year, number, locale)
    return withYear ? `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}` : name
  }

  const coverage = spending?.coverage ?? []
  const since = knownSince(coverage)
  const behind = coverage.filter(({ to }) => to !== null && isStale(to, now))
  const failure = behind.find(({ lastError }) => lastError)?.lastError
  const { usd, uah, categories, own } = useMemo(() => monthSpending(entries, month), [entries, month])
  const change = comparison(entries, month, today, since)
  const largest = Math.max(...categories.map((category) => category.usd ?? 0), 0)
  const before = nameOf(addMonths(month, -1), false)

  function changeText({ difference, partial }: { difference: number; partial: boolean }): string {
    if (Math.abs(difference) < 0.5) return t('finance.spending.same', { month: before })
    const key = `${difference > 0 ? 'more' : 'less'}${partial ? 'Partial' : ''}`
    return t(`finance.spending.${key}`, {
      amount: formatMoney(Math.abs(difference), 'USD', locale, WHOLE),
      month: before,
    })
  }

  const list = (shown: Entry[]) => (
    <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
      {shown.map(({ payment, usd: dollars }) => {
        const shop = payment.description || t('finance.spending.unnamed')
        return (
          <Box
            component="li"
            key={payment.id}
            sx={{ display: 'flex', alignItems: 'center', gap: 0.5, py: 0.5 }}
          >
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                {shop}
              </Typography>
              <Typography variant="caption" color="text.secondary" component="div">
                {formatDateOnly(payment.day, locale)}
                {payment.amount > 0 && ` · ${t('finance.spending.refund')}`}
              </Typography>
            </Box>
            <Box sx={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
              <Typography variant="body2">
                {dollars === null ? '—' : formatMoney(dollars, 'USD', locale)}
              </Typography>
              {payment.currency !== 'USD' && (
                <Typography variant="caption" color="text.secondary" component="div">
                  {formatMoney(-payment.amount, payment.currency, locale)}
                </Typography>
              )}
            </Box>
            {/* Nothing to remember a choice by without a description. */}
            <IconButton
              size="small"
              disabled={!payment.description}
              aria-label={t('finance.spending.choose', { shop })}
              onClick={() => setChoosing(payment.description)}
            >
              <EditIcon fontSize="small" />
            </IconButton>
          </Box>
        )
      })}
    </Box>
  )

  const rowStyle = {
    mb: 1,
    '&, &:first-of-type, &:last-of-type': { borderRadius: 1 },
    '&::before': { display: 'none' },
  }

  return (
    <>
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
          {t('finance.spending.loadError')}
        </Alert>
      )}
      {spending === null && !loadFailed && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
          <CircularProgress />
        </Box>
      )}

      {spending && (
        <>
          {behind.length > 0 && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              {t('finance.spending.late', {
                day: formatDateOnly(
                  todayIso(new Date(Math.min(...behind.map(({ to }) => Date.parse(to!))))),
                  locale,
                ),
              })}
              {failure && ` ${t(`finance.errors.${failure}`)}`}
            </Alert>
          )}
          {since !== FIRST_DAY && (
            <Alert severity="info" sx={{ mb: 2 }}>
              {since
                ? t('finance.spending.filling', { day: formatDateOnly(since, locale) })
                : t(entries.length > 0 ? 'finance.spending.fillingStart' : 'finance.spending.waiting')}
            </Alert>
          )}

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, ml: -1 }}>
            <IconButton
              aria-label={t('finance.spending.earlier')}
              disabled={month <= FIRST_MONTH}
              onClick={() => setPicked(addMonths(month, -1))}
            >
              <ChevronLeftIcon />
            </IconButton>
            <Typography component="h2" sx={{ fontWeight: 700, minWidth: 140, textAlign: 'center' }}>
              {nameOf(month)}
            </Typography>
            <IconButton
              aria-label={t('finance.spending.later')}
              disabled={month >= thisMonth}
              onClick={() => setPicked(addMonths(month, 1))}
            >
              <ChevronRightIcon />
            </IconButton>
          </Box>

          {usd === null ? (
            <Alert severity="warning" sx={{ my: 2 }}>
              {t('finance.noRate')}
            </Alert>
          ) : (
            <Typography
              sx={{ fontSize: { xs: '2rem', sm: '2.5rem' }, fontWeight: 700, lineHeight: 1.2 }}
            >
              {formatMoney(usd, 'USD', locale, WHOLE)}
              {uah !== null && (
                <Typography component="span" color="text.secondary" sx={{ ml: 1.5 }}>
                  {formatMoney(uah, 'UAH', locale, WHOLE)}
                </Typography>
              )}
            </Typography>
          )}
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2, minHeight: 20 }}>
            {change && changeText(change)}
          </Typography>

          {categories.length === 0 && (
            <Typography color="text.secondary" sx={{ mb: 2 }}>
              {t('finance.spending.empty')}
            </Typography>
          )}

          <Box
            // A row left open in one month would open in the next.
            key={month}
            sx={{
              display: 'grid',
              columnGap: 2,
              alignItems: 'start',
              gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' },
            }}
          >
            {categories.map((category) => (
              <Accordion
                key={category.category}
                disableGutters
                elevation={0}
                slotProps={{ transition: { unmountOnExit: true } }}
                sx={rowStyle}
              >
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Box sx={{ flex: 1, minWidth: 0, pr: 1 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 700 }}>
                          {t(`finance.spending.categories.${category.category}`)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" component="div">
                          {t('finance.spending.count', { count: category.entries.length })}
                        </Typography>
                      </Box>
                      <RowTotal usd={category.usd ?? undefined} uah={category.uah} locale={locale} />
                    </Box>
                    {/* The figure beside it says the same, so it is not read out. */}
                    <Box
                      aria-hidden
                      sx={{
                        height: 6,
                        mt: 0.75,
                        minWidth: 2,
                        borderRadius: 1,
                        bgcolor: 'primary.main',
                        width: largest > 0 ? `${Math.max(0, ((category.usd ?? 0) / largest) * 100)}%` : 0,
                      }}
                    />
                  </Box>
                </AccordionSummary>
                <AccordionDetails>{list(category.entries)}</AccordionDetails>
              </Accordion>
            ))}
          </Box>

          {own.length > 0 && (
            <Accordion
              key={`own-${month}`}
              disableGutters
              elevation={0}
              slotProps={{ transition: { unmountOnExit: true } }}
              sx={{ ...rowStyle, mt: 2 }}
            >
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Box>
                  <Typography sx={{ fontWeight: 700 }}>{t('finance.spending.ownTitle')}</Typography>
                  <Typography variant="caption" color="text.secondary" component="div">
                    {t('finance.spending.ownHint')} ·{' '}
                    {t('finance.spending.count', { count: own.length })}
                  </Typography>
                </Box>
              </AccordionSummary>
              <AccordionDetails>{list(own)}</AccordionDetails>
            </Accordion>
          )}

          {choosing !== null && (
            <CategoryDialog
              shop={choosing}
              rules={spending.rules}
              onSaved={load}
              onClose={() => setChoosing(null)}
            />
          )}
        </>
      )}
    </>
  )
}
