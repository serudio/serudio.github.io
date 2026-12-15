import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { formatTimestamp } from '../../lib/formatDate'
import {
  MANUAL_CURRENCIES,
  setAmounts,
  type ManualCurrency,
  type FinanceAccount,
  type ManualPlace,
} from '../../lib/finance/db'
import type { Snapshot } from '../../lib/finance/history'
import { parseAmount, totalHistory, type Rate } from '../../lib/finance/total'
import { formatMoney } from './money'

/**
 * A place typed in by hand (cash, bank accounts, deposits, bonds): one
 * amount for each currency.
 *
 * Never marked as out of date, because nothing is meant to update it.
 * It shows the day it was last changed instead.
 */
export default function ManualRow({
  place,
  places,
  rates,
  now,
  locale,
  onSaved,
}: {
  place: ManualPlace
  /** Its rows, one for each currency. */
  places: { account: FinanceAccount; snapshots: Snapshot[] }[]
  rates: Rate[]
  now: Date
  locale: string
  onSaved: () => Promise<void>
}) {
  const { t } = useTranslation()
  // Only what has been typed. The rest follows the saved amounts, so the
  // page reloading underneath never wipes a half-finished entry.
  const [drafts, setDrafts] = useState<Partial<Record<ManualCurrency, string>>>({})
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  const savedAmount = (currency: ManualCurrency): number | null => {
    const snapshots = places.find(({ account }) => account.currency === currency)?.snapshots ?? []
    return snapshots[snapshots.length - 1]?.amount ?? null
  }

  const fields = MANUAL_CURRENCIES.map((currency) => {
    const saved = savedAmount(currency)
    const text = drafts[currency] ?? (saved === null ? '' : String(saved))
    const parsed = parseAmount(text)
    // Clearing a field that had an amount means there is none left.
    const amount = parsed ?? (saved === null ? null : 0)
    return { currency, text, amount, invalid: Number.isNaN(amount), changed: amount !== saved }
  })
  const canSave = fields.some((field) => field.changed) && !fields.some((field) => field.invalid)

  const history = totalHistory(
    places.map(({ account, snapshots }) => ({ currency: account.currency, snapshots })),
    rates,
  )
  const total = history?.[history.length - 1]
  const changedAt = places
    .flatMap(({ account }) => account.lastSuccessAt ?? [])
    .sort((a, b) => Date.parse(a) - Date.parse(b))
    .pop()

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!canSave || saving) return

    setSaving(true)
    setFailed(false)
    try {
      await setAmounts(
        place,
        Object.fromEntries(
          fields.filter((field) => field.changed).map(({ currency, amount }) => [currency, amount]),
        ),
      )
      await onSaved()
      setDrafts({})
    } catch {
      setFailed(true)
    }
    setSaving(false)
  }

  return (
    <Accordion
      disableGutters
      elevation={0}
      sx={{ mb: 1, '&, &:first-of-type, &:last-of-type': { borderRadius: 1 }, '&::before': { display: 'none' } }}
    >
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Box sx={{ display: 'flex', flex: 1, alignItems: 'center', gap: 1, pr: 1, minWidth: 0 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontWeight: 700 }}>{t(`finance.manual.${place}`)}</Typography>
            <Typography variant="caption" color="text.secondary" component="div">
              {changedAt
                ? t('finance.manualChanged', {
                    day:
                      new Date(changedAt).toDateString() === now.toDateString()
                        ? t('finance.today')
                        : formatTimestamp(changedAt, locale),
                  })
                : t('finance.manualEmpty')}
            </Typography>
          </Box>
          <Typography sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
            {total
              ? formatMoney(total.amount, 'UAH', locale, { maximumFractionDigits: 0 })
              : '—'}
          </Typography>
        </Box>
      </AccordionSummary>
      <AccordionDetails>
        <Box component="form" onSubmit={(event) => void save(event)} noValidate>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            {t('finance.manualHint')}
          </Typography>
          <Box
            sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' } }}
          >
            {fields.map(({ currency, text, invalid }) => (
              <TextField
                key={currency}
                size="small"
                label={currency}
                value={text}
                error={invalid}
                autoComplete="off"
                inputProps={{ inputMode: 'decimal' }}
                onChange={(event) => {
                  const { value } = event.target
                  setDrafts((current) => ({ ...current, [currency]: value }))
                }}
              />
            ))}
          </Box>
          {fields.some((field) => field.invalid) && (
            <Typography variant="caption" color="error" component="p" sx={{ mt: 0.5 }}>
              {t('finance.manualInvalid')}
            </Typography>
          )}
          {failed && (
            <Alert severity="error" sx={{ mt: 1 }}>
              {t('finance.manualError')}
            </Alert>
          )}
          <Button
            type="submit"
            variant="contained"
            size="small"
            disabled={!canSave || saving}
            sx={{ mt: 1.5 }}
          >
            {saving ? t('finance.saving') : t('finance.save')}
          </Button>
        </Box>
      </AccordionDetails>
    </Accordion>
  )
}
