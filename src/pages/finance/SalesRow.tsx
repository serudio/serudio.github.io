import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogContentText from '@mui/material/DialogContentText'
import DialogTitle from '@mui/material/DialogTitle'
import IconButton from '@mui/material/IconButton'
import Typography from '@mui/material/Typography'
import DeleteIcon from '@mui/icons-material/DeleteOutline'
import EditIcon from '@mui/icons-material/EditOutlined'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { formatDateOnly } from '../../lib/formatDate'
import { deleteSale } from '../../lib/finance/db'
import {
  categoriesOf,
  inCategory,
  inDollars,
  salesTotal,
  type CategoryFilter,
  type Sale,
} from '../../lib/finance/sales'
import type { Rate } from '../../lib/finance/total'
import { formatMoney } from './money'
import RowTotal from './RowTotal'
import SaleForm from './SaleForm'

const ALL: CategoryFilter = { show: 'all' }

/**
 * Things sold and what they brought in. Kept apart from the total above
 * it: the money is already in cash or a bank account.
 */
export default function SalesRow({
  sales,
  rates,
  now,
  locale,
  onSaved,
}: {
  sales: Sale[]
  rates: Rate[]
  now: Date
  locale: string
  onSaved: () => Promise<void>
}) {
  const { t } = useTranslation()
  const [chosen, setChosen] = useState<CategoryFilter>(ALL)
  const [editing, setEditing] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Sale | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleteFailed, setDeleteFailed] = useState(false)

  const categories = categoriesOf(sales)
  const filters: { key: string; label: string; filter: CategoryFilter }[] = [
    { key: 'all', label: t('finance.sales.all'), filter: ALL },
    ...categories.map((name) => ({
      key: `category:${name}`,
      label: name,
      filter: { show: 'category', name } as CategoryFilter,
    })),
    ...(sales.some(({ category }) => category === null)
      ? [{ key: 'none', label: t('finance.sales.uncategorised'), filter: { show: 'none' } as CategoryFilter }]
      : []),
  ]
  const keyOf = (filter: CategoryFilter) =>
    filter.show === 'category' ? `category:${filter.name}` : filter.show
  // The last sale of a category can be deleted or moved while it is the filter.
  const active = filters.find(({ key }) => key === keyOf(chosen)) ?? filters[0]

  const shown = inCategory(sales, active.filter)
  const year = now.getFullYear()
  const total = salesTotal(sales, year, rates)
  const shownTotal = salesTotal(shown, year, rates)
  const whole = { maximumFractionDigits: 0 }

  async function remove() {
    if (!deleting || busy) return
    setBusy(true)
    setDeleteFailed(false)
    try {
      await deleteSale(deleting.id)
      await onSaved()
      setDeleting(null)
    } catch {
      setDeleteFailed(true)
    }
    setBusy(false)
  }

  return (
    <Accordion
      disableGutters
      elevation={0}
      sx={{ mt: 3, mb: 1, '&, &:first-of-type, &:last-of-type': { borderRadius: 1 }, '&::before': { display: 'none' } }}
    >
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Box sx={{ display: 'flex', flex: 1, alignItems: 'center', gap: 1, pr: 1, minWidth: 0 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontWeight: 700 }}>{t('finance.sales.title')}</Typography>
            <Typography variant="caption" color="text.secondary" component="div">
              {sales.length > 0 ? t('finance.sales.thisYear', { year }) : t('finance.sales.none')}
            </Typography>
          </Box>
          <RowTotal usd={sales.length > 0 ? total.usd : undefined} uah={total.uah} locale={locale} />
        </Box>
      </AccordionSummary>
      <AccordionDetails>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          {t('finance.sales.hint')}
        </Typography>
        <SaleForm categories={categories} rates={rates} now={now} onSaved={onSaved} />

        {categories.length > 0 && (
          <Box
            role="group"
            aria-label={t('finance.sales.filter')}
            sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 2.5 }}
          >
            {filters.map(({ key, label, filter }) => (
              <Chip
                key={key}
                label={label}
                size="small"
                color={key === active.key ? 'primary' : 'default'}
                variant={key === active.key ? 'filled' : 'outlined'}
                aria-pressed={key === active.key}
                onClick={() => setChosen(filter)}
              />
            ))}
          </Box>
        )}
        {active.filter.show !== 'all' && (
          <Typography variant="body2" sx={{ mt: 1.5, fontWeight: 700 }}>
            {t('finance.sales.thisYear', { year })}: {formatMoney(shownTotal.usd, 'USD', locale, whole)}
            {shownTotal.uah !== null && (
              <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                {formatMoney(shownTotal.uah, 'UAH', locale, whole)}
              </Typography>
            )}
          </Typography>
        )}

        <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, mt: 1 }}>
          {shown.map((sale) => (
            <Box
              component="li"
              key={sale.id}
              sx={{ py: 1, borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}
            >
              {editing === sale.id ? (
                <SaleForm
                  sale={sale}
                  categories={categories}
                  rates={rates}
                  now={now}
                  onSaved={async () => {
                    await onSaved()
                    setEditing(null)
                  }}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>
                      {sale.item}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" component="div">
                      {[
                        formatDateOnly(sale.soldOn, locale),
                        sale.category,
                        sale.currency !== 'USD' &&
                          t('finance.sales.atRate', {
                            rate: sale.rate.toLocaleString(locale, { maximumFractionDigits: 4 }),
                          }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Typography>
                  </Box>
                  <Box sx={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <Typography variant="body2">
                      {formatMoney(sale.amount, sale.currency, locale)}
                    </Typography>
                    {sale.currency !== 'USD' && (
                      <Typography variant="caption" color="text.secondary" component="div">
                        {formatMoney(inDollars(sale), 'USD', locale)}
                      </Typography>
                    )}
                  </Box>
                  <IconButton
                    size="small"
                    aria-label={t('finance.sales.edit', { item: sale.item })}
                    onClick={() => setEditing(sale.id)}
                  >
                    <EditIcon fontSize="small" />
                  </IconButton>
                  <IconButton
                    size="small"
                    aria-label={t('finance.sales.delete', { item: sale.item })}
                    onClick={() => {
                      setDeleteFailed(false)
                      setDeleting(sale)
                    }}
                  >
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </Box>
              )}
            </Box>
          ))}
        </Box>
      </AccordionDetails>

      <Dialog open={deleting !== null} onClose={() => !busy && setDeleting(null)}>
        <DialogTitle>{t('finance.sales.deleteTitle')}</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ overflowWrap: 'anywhere' }}>
            {t('finance.sales.deleteText', { item: deleting?.item })}
          </DialogContentText>
          {deleteFailed && (
            <Alert severity="error" sx={{ mt: 1 }}>
              {t('finance.sales.deleteError')}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleting(null)} disabled={busy}>
            {t('finance.sales.cancel')}
          </Button>
          <Button color="error" onClick={() => void remove()} disabled={busy}>
            {t('finance.sales.deleteConfirm')}
          </Button>
        </DialogActions>
      </Dialog>
    </Accordion>
  )
}
