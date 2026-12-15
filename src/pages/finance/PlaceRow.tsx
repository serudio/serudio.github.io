import { useTranslation } from 'react-i18next'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import type { FinanceAccount } from '../../lib/finance/db'
import { keyDaysLeft, type Snapshot } from '../../lib/finance/history'
import { formatMoney } from './money'
import { formatAge, formatMoment } from './when'

/** From here on the key's expiry is a warning rather than a detail. */
const KEY_WARNING_DAYS = 14
const KNOWN_PARTS = ['trading', 'funding', 'earn']

/** One place money is kept: its balance, opening to what that is made of. */
export default function PlaceRow({
  account,
  latest,
  now,
  locale,
}: {
  account: FinanceAccount
  latest: Snapshot | undefined
  now: Date
  locale: string
}) {
  const { t } = useTranslation()
  const daysLeft = keyDaysLeft(account.keyExpiresAt, now)
  const keyWarning = daysLeft !== null && daysLeft <= KEY_WARNING_DAYS
  const money = (amount: number) => formatMoney(amount, account.currency, locale)

  return (
    <Accordion
      disableGutters
      elevation={0}
      // Each place is a box of its own, so no shared edges or dividers.
      sx={{ mb: 0.75, '&, &:first-of-type, &:last-of-type': { borderRadius: 1 }, '&::before': { display: 'none' } }}
    >
      <AccordionSummary
        expandIcon={<ExpandMoreIcon fontSize="small" />}
        sx={{ minHeight: 40, px: 1.5, '& .MuiAccordionSummary-content': { my: 0.75, minWidth: 0 } }}
      >
        <Box sx={{ flex: 1, minWidth: 0, pr: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
            <Typography variant="body2" noWrap sx={{ fontWeight: 700, minWidth: 0 }}>
              {account.name}
            </Typography>
            {/* Never shortened: its age is what says a figure is old. A
                long name gives way instead. */}
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ flex: '1 0 auto', whiteSpace: 'nowrap' }}
            >
              {account.lastSuccessAt
                ? formatAge(account.lastSuccessAt, now, locale)
                : t('finance.neverUpdated')}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
              {latest ? money(latest.amount) : '—'}
            </Typography>
          </Box>
          {keyWarning && (
            <Typography variant="caption" color="warning.main" component="div">
              {t('finance.keyExpires', { count: daysLeft })}
            </Typography>
          )}
        </Box>
      </AccordionSummary>
      <AccordionDetails sx={{ px: 1.5, pt: 0, pb: 1 }}>
        {latest?.parts.map((part) => (
          <Box key={part.name} sx={{ display: 'flex', justifyContent: 'space-between' }}>
            <Typography variant="body2" color="text.secondary">
              {KNOWN_PARTS.includes(part.name) ? t(`finance.parts.${part.name}`) : part.name}
            </Typography>
            <Typography variant="body2">{money(part.amount)}</Typography>
          </Box>
        ))}
        {/* The row itself has room for the short form only. */}
        <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
          {[
            account.lastSuccessAt &&
              t('finance.updated', { when: formatMoment(account.lastSuccessAt, now, locale) }),
            daysLeft !== null && !keyWarning && t('finance.keyExpires', { count: daysLeft }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Typography>
      </AccordionDetails>
    </Accordion>
  )
}
