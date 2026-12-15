import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import Alert from '@mui/material/Alert'
import Autocomplete from '@mui/material/Autocomplete'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import MenuItem from '@mui/material/MenuItem'
import TextField from '@mui/material/TextField'
import { MANUAL_CURRENCIES, saveSale } from '../../lib/finance/db'
import { getLiveRates, type LiveRates } from '../../lib/finance/monobank'
import { parseRate, saleRate, sameCategory, type Sale } from '../../lib/finance/sales'
import { parseAmount, type Rate } from '../../lib/finance/total'

/** Matches migration 0029. */
const MAX_ITEM = 200
const MAX_CATEGORY = 50
const FIRST_DAY = '2000-01-01'

const pad = (value: number) => String(value).padStart(2, '0')
const localDay = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

/** Adds a sale, or edits the one given. */
export default function SaleForm({
  sale,
  categories,
  rates,
  now,
  onSaved,
  onCancel,
}: {
  sale?: Sale
  categories: string[]
  rates: Rate[]
  now: Date
  onSaved: () => Promise<void>
  onCancel?: () => void
}) {
  const { t } = useTranslation()
  const today = localDay(now)
  const [item, setItem] = useState(sale?.item ?? '')
  const [amountText, setAmountText] = useState(sale ? String(sale.amount) : '')
  const [currency, setCurrency] = useState(sale?.currency ?? 'UAH')
  const [soldOn, setSoldOn] = useState(sale?.soldOn ?? today)
  const [category, setCategory] = useState(sale?.category ?? '')
  // Null follows the bank's rate for the chosen day and currency.
  const [rateText, setRateText] = useState<string | null>(sale ? String(sale.rate) : null)
  // Undefined until monobank answers, null when it does not.
  const [live, setLive] = useState<LiveRates | null | undefined>(undefined)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  // Again whenever the page's clock moves, so a tab left open keeps up.
  useEffect(() => {
    let current = true
    void getLiveRates().then((answer) => {
      if (current) setLive(answer)
    })
    return () => {
      current = false
    }
  }, [now])

  const amount = parseAmount(amountText)
  const suggestion = saleRate(currency, soldOn, today, live, rates)
  const shownRate = rateText ?? String(suggestion?.rate ?? '')
  const rate = currency === 'USD' ? 1 : parseRate(shownRate)
  const amountInvalid = amountText.trim() !== '' && !(amount !== null && amount > 0)
  const rateInvalid = shownRate.trim() !== '' && rate === null
  const dayValid = soldOn >= FIRST_DAY && soldOn <= today
  const canSave = item.trim() !== '' && amount !== null && amount > 0 && rate !== null && dayValid

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!canSave || saving) return

    setSaving(true)
    setFailed(false)
    try {
      await saveSale({
        id: sale?.id,
        item: item.trim(),
        amount,
        currency,
        soldOn,
        rate,
        category: sameCategory(categories, category),
      })
    } catch {
      setFailed(true)
      setSaving(false)
      return
    }
    // Saved: clear before reloading, so it cannot be added twice.
    if (!sale) {
      setItem('')
      setAmountText('')
      setRateText(null)
    }
    await onSaved()
    setSaving(false)
  }

  return (
    <Box component="form" onSubmit={(event) => void submit(event)} noValidate>
      <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
        <TextField
          size="small"
          label={t('finance.sales.item')}
          value={item}
          onChange={(event) => setItem(event.target.value)}
          autoComplete="off"
          inputProps={{ maxLength: MAX_ITEM }}
          sx={{ gridColumn: '1 / -1' }}
        />
        <TextField
          size="small"
          label={t('finance.sales.amount')}
          value={amountText}
          onChange={(event) => setAmountText(event.target.value)}
          error={amountInvalid}
          helperText={amountInvalid ? t('finance.sales.invalidAmount') : undefined}
          autoComplete="off"
          inputProps={{ inputMode: 'decimal' }}
        />
        <TextField
          select
          size="small"
          label={t('finance.sales.currency')}
          value={currency}
          onChange={(event) => {
            setCurrency(event.target.value)
            // A rate typed for one currency means nothing for another.
            setRateText(null)
          }}
        >
          {MANUAL_CURRENCIES.map((code) => (
            <MenuItem key={code} value={code}>
              {code}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          size="small"
          type="date"
          label={t('finance.sales.date')}
          value={soldOn}
          onChange={(event) => setSoldOn(event.target.value)}
          error={!dayValid}
          InputLabelProps={{ shrink: true }}
          inputProps={{ min: FIRST_DAY, max: today }}
        />
        {currency !== 'USD' && (
          <TextField
            size="small"
            label={t(`finance.sales.rate${currency}`)}
            value={shownRate}
            onChange={(event) => setRateText(event.target.value)}
            error={rateInvalid}
            helperText={
              rateInvalid
                ? t('finance.sales.invalidRate')
                : rateText === null && suggestion
                  ? t(`finance.sales.source.${suggestion.source}`)
                  : undefined
            }
            autoComplete="off"
            inputProps={{ inputMode: 'decimal' }}
          />
        )}
        <Autocomplete
          freeSolo
          size="small"
          options={categories}
          inputValue={category}
          onInputChange={(_event, value) => setCategory(value)}
          sx={{ gridColumn: '1 / -1' }}
          renderInput={(params) => (
            <TextField
              {...params}
              label={t('finance.sales.category')}
              helperText={t('finance.sales.categoryHelp')}
              inputProps={{ ...params.inputProps, maxLength: MAX_CATEGORY }}
            />
          )}
        />
      </Box>
      {failed && (
        <Alert severity="error" sx={{ mt: 1 }}>
          {t('finance.sales.error')}
        </Alert>
      )}
      <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
        <Button type="submit" variant="contained" size="small" disabled={!canSave || saving}>
          {saving ? t('finance.sales.saving') : t(sale ? 'finance.sales.save' : 'finance.sales.add')}
        </Button>
        {onCancel && (
          <Button size="small" onClick={onCancel} disabled={saving}>
            {t('finance.sales.cancel')}
          </Button>
        )}
      </Box>
    </Box>
  )
}
