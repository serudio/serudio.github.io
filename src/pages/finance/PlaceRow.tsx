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
import { formatMoment } from './when'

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
          <Typography sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
            {latest ? money(latest.amount) : '—'}
          </Typography>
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
        {daysLeft !== null && !keyWarning && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }}>
            {t('finance.keyExpires', { count: daysLeft })}
          </Typography>
        )}
      </AccordionDetails>
    </Accordion>
  )
}
