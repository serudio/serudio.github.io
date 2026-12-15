import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Box from '@mui/material/Box'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogContentText from '@mui/material/DialogContentText'
import DialogTitle from '@mui/material/DialogTitle'
import { CATEGORIES, shopKey, type ChosenCategory, type Rules } from '../../lib/finance/spending'
import { chooseCategory } from '../../lib/finance/spendingDb'

/** Says what a shop is, for all its payments at once. */
export default function CategoryDialog({
  shop,
  rules,
  onSaved,
  onClose,
}: {
  shop: string
  rules: Rules
  onSaved: () => Promise<void>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const key = shopKey(shop)
  const current = rules.get(key)

  async function choose(category: ChosenCategory | null) {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      await chooseCategory(key, category)
      await onSaved()
      onClose()
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={() => !busy && onClose()} fullWidth maxWidth="xs">
      <DialogTitle sx={{ overflowWrap: 'anywhere' }}>
        {t('finance.spending.chooseTitle', { shop })}
      </DialogTitle>
      <DialogContent>
        <DialogContentText variant="body2" sx={{ mb: 2 }}>
          {t('finance.spending.chooseHint')}
        </DialogContentText>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          {CATEGORIES.map((category) => (
            <Chip
              key={category}
              label={t(`finance.spending.categories.${category}`)}
              disabled={busy}
              color={category === current ? 'primary' : 'default'}
              variant={category === current ? 'filled' : 'outlined'}
              aria-pressed={category === current}
              onClick={() => void choose(category)}
            />
          ))}
        </Box>
        {failed && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {t('finance.spending.saveError')}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        {current && (
          <Button onClick={() => void choose(null)} disabled={busy} sx={{ mr: 'auto' }}>
            {t('finance.spending.automatic')}
          </Button>
        )}
        <Button onClick={onClose} disabled={busy}>
          {t('finance.sales.cancel')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
