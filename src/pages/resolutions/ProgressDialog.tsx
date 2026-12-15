import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Slider from '@mui/material/Slider'
import TextField from '@mui/material/TextField'
import type { Resolution } from '../../lib/resolutions/db'

/**
 * Says where a resolution stands, rather than adding to it.
 *
 * Something counted is set to a number. Something done once has nothing
 * to count, so it is set to a share of the way there.
 */
export default function ProgressDialog({
  resolution,
  sum,
  busy,
  onSave,
  onClose,
}: {
  resolution: Resolution
  sum: number
  busy: boolean
  onSave(total: number): void
  onClose(): void
}) {
  const { t } = useTranslation()
  const counted = resolution.target > 1
  const [text, setText] = useState(String(sum))
  const [percent, setPercent] = useState(
    Math.min(100, Math.round((sum / resolution.target) * 100)),
  )

  const total = counted ? Number(text) : (resolution.target * percent) / 100
  const valid = (!counted || text.trim() !== '') && total >= 0 && total < 1e10

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (valid && !busy) onSave(total)
        }}
      >
        <DialogTitle sx={{ overflowWrap: 'anywhere' }}>{resolution.title}</DialogTitle>
        <DialogContent>
          {counted ? (
            <TextField
              fullWidth
              size="small"
              type="number"
              label={t('resolutions.progressTotal', { target: resolution.target })}
              value={text}
              inputProps={{ min: 0, step: 'any' }}
              onChange={(event) => setText(event.target.value)}
              sx={{ mt: 1 }}
            />
          ) : (
            <Slider
              value={percent}
              step={5}
              aria-label={t('resolutions.setProgress')}
              valueLabelDisplay="on"
              valueLabelFormat={(value) => `${value}%`}
              onChange={(_event, value) => setPercent(value as number)}
              sx={{ mt: 5, mx: 1.5, width: 'calc(100% - 24px)' }}
            />
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('resolutions.cancel')}</Button>
          <Button type="submit" variant="contained" disabled={!valid || busy}>
            {t('resolutions.save')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
