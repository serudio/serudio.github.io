import { useTranslation } from 'react-i18next'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import type { FinanceAccount } from '../../lib/finance/db'
import { earnedSummary, type Earning } from '../../lib/finance/earnings'
import { keyDaysLeft, type Snapshot } from '../../lib/finance/history'
import { rateOn, type Rate } from '../../lib/finance/total'
import { formatMoney } from './money'
import RowTotal from './RowTotal'
import { formatDateOnly } from '../../lib/formatDate'
import { formatMoment } from './when'

/** From here on the key's expiry is a warning rather than a detail. */
const KEY_WARNING_DAYS = 14
/** Payouts are daily, so a gap this long means they stopped or were missed. */
const PAYOUT_LATE_MS = 3 * 24 * 60 * 60 * 1000
const KNOWN_PARTS = ['trading', 'funding', 'earn']

/** One place money is kept: its balance, opening to what that is made of. */
export default function PlaceRow({
  account,
  latest,
  earnings,
  rates,
  now,
  locale,
}: {
  account: FinanceAccount
  latest: Snapshot | undefined
  earnings: Earning[]
  rates: Rate[]
  now: Date
  locale: string
}) {
  const { t } = useTranslation()
  const daysLeft = keyDaysLeft(account.keyExpiresAt, now)
  const keyWarning = daysLeft !== null && daysLeft <= KEY_WARNING_DAYS
  const dollar = latest ? rateOn(rates, 'USD', latest.day) : null
  const earned = earnedSummary(earnings, now)
  const money = (amount: number) => formatMoney(amount, account.currency, locale)

  return (
    <Accordion
      disableGutters
      elevation={0}
      // Each place is a box of its own, so no shared edges or dividers.
      sx={{ mb: 1, '&, &:first-of-type, &:last-of-type': { borderRadius: 1 }, '&::before': { display: 'none' } }}
    >
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Box sx={{ display: 'flex', flex: 1, alignItems: 'center', gap: 1, pr: 1, minWidth: 0 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontWeight: 700 }}>{account.name}</Typography>
            <Typography variant="caption" color="text.secondary" component="div">
              {account.lastSuccessAt
                ? t('finance.updated', { when: formatMoment(account.lastSuccessAt, now, locale) })
                : t('finance.neverUpdated')}
            </Typography>
            {keyWarning && (
              <Typography variant="caption" color="warning.main" component="div">
                {t('finance.keyExpires', { count: daysLeft })}
              </Typography>
            )}
          </Box>
          <RowTotal
            usd={latest?.amount}
            uah={latest && dollar !== null ? latest.amount * dollar : null}
            locale={locale}
          />
        </Box>
      </AccordionSummary>
      <AccordionDetails>
        {latest?.parts.map((part) => (
          <Box key={part.name} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.25 }}>
            <Typography variant="body2" color="text.secondary">
              {KNOWN_PARTS.includes(part.name) ? t(`finance.parts.${part.name}`) : part.name}
            </Typography>
            <Typography variant="body2">{money(part.amount)}</Typography>
          </Box>
        ))}
        {earned && (
          <Box sx={{ mt: 1 }}>
            {[
              { label: t('finance.earnedMonth'), amount: earned.month },
              {
                label: t('finance.earnedSince', {
                  day: formatDateOnly(earned.since.slice(0, 10), locale),
                }),
                amount: earned.all,
              },
            ].map(({ label, amount }) => (
              <Box key={label} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, py: 0.25 }}>
                <Typography variant="body2" color="text.secondary">
                  {label}
                </Typography>
                <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>
                  {formatMoney(amount, 'USD', locale, { signDisplay: 'exceptZero' })}
                </Typography>
              </Box>
            ))}
            {earned.unpriced.length > 0 && (
              <Typography variant="caption" color="text.secondary" component="div">
                {t('finance.earnedUnpriced', { coins: earned.unpriced.join(', ') })}
              </Typography>
            )}
            {now.getTime() - Date.parse(earned.last) > PAYOUT_LATE_MS && (
              <Typography variant="caption" color="warning.main" component="div">
                {t('finance.earnedLast', { day: formatDateOnly(earned.last.slice(0, 10), locale) })}
              </Typography>
            )}
          </Box>
        )}
        {daysLeft !== null && !keyWarning && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }}>
            {t('finance.keyExpires', { count: daysLeft })}
          </Typography>
        )}
      </AccordionDetails>
    </Accordion>
  )
}
