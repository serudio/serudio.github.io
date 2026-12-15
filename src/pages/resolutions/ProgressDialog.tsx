import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Slider from '@mui/material/Slider'
import TextField from '@mui/material/TextField'
import MiniBars from '../../components/MiniBars'
import type { Mark, Resolution } from '../../lib/resolutions/db'
import { byMonth } from '../../lib/resolutions/standing'

/** A share of the target, in whole steps when the target is whole. */
function shareOf(target: number, percent: number): number {
  const exact = (target * percent) / 100
  return Number.isInteger(target) ? Math.round(exact) : Math.round(exact * 100) / 100
}

/**
 * Says where a resolution stands, rather than adding to it: as an
 * actual figure or as a share of the way there, each following the
 * other.
 *
 * Something done once has no figure of its own, so it starts with the
 * share alone and can be given a figure and a total from here.
 */
export default function ProgressDialog({
  resolution,
  marks,
  sum,
  busy,
  onSave,
  onClose,
}: {
  resolution: Resolution
  marks: Mark[]
  sum: number
  busy: boolean
  onSave(total: number, target: number): void
  onClose(): void
}) {
  const { t, i18n } = useTranslation()
  const monthName = new Intl.DateTimeFormat(i18n.resolvedLanguage ?? i18n.language, {
    month: 'short',
    timeZone: 'UTC',
  })
  // Steps filled in after a year was over all carry its last day, which
  // is a placeholder; a graph of those would be a graph of nothing.
  const dated = marks.some((mark) => mark.doneOn !== `${resolution.year}-12-31`)
  const [counted, setCounted] = useState(resolution.target > 1)
  const [doneText, setDoneText] = useState(resolution.target > 1 ? String(sum) : '')
  const [targetText, setTargetText] = useState(
    resolution.target > 1 ? String(resolution.target) : '',
  )
  // Only for something done once; otherwise the figures say it.
  const [share, setShare] = useState(
    Math.min(100, Math.round((sum / resolution.target) * 100)),
  )

  const target = counted ? Number(targetText) : resolution.target
  const total = counted ? Number(doneText) : (target * share) / 100
  const valid =
    total >= 0 &&
    total < 1e10 &&
    target >= 0.01 &&
    target < 1e10 &&
    (!counted || doneText.trim() !== '')
  const percent = !counted
    ? share
    : target > 0 && total >= 0
      ? Math.min(100, Math.round((total / target) * 100))
      : 0

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (valid && !busy) onSave(total, target)
        }}
      >
        <DialogTitle sx={{ overflowWrap: 'anywhere' }}>{resolution.title}</DialogTitle>
        <DialogContent>
          {counted ? (
            <Box sx={{ display: 'flex', gap: 1.5, pt: 1 }}>
              <TextField
                fullWidth
                size="small"
                type="number"
                label={t('resolutions.progressDone')}
                value={doneText}
                inputProps={{ min: 0, step: 'any' }}
                onChange={(event) => setDoneText(event.target.value)}
              />
              <TextField
                fullWidth
                size="small"
                type="number"
                label={t('resolutions.progressOf')}
                value={targetText}
                inputProps={{ min: 0.01, step: 'any' }}
                onChange={(event) => setTargetText(event.target.value)}
              />
            </Box>
          ) : (
            <Button size="small" onClick={() => setCounted(true)}>
              {t('resolutions.useNumbers')}
            </Button>
          )}
          <Slider
            value={percent}
            step={counted ? 1 : 5}
            disabled={counted && !(target >= 0.01)}
            aria-label={t('resolutions.setProgress')}
            valueLabelDisplay="on"
            valueLabelFormat={(value) => `${value}%`}
            onChange={(_event, value) => {
              if (counted) setDoneText(String(shareOf(target, value as number)))
              else setShare(value as number)
            }}
            sx={{ mt: 6, mx: 1.5, width: 'calc(100% - 24px)' }}
          />
          {resolution.target > 1 && dated && (
            <Box sx={{ display: 'flex', mt: 2 }}>
              <MiniBars
                title={t('resolutions.byMonth')}
                bars={byMonth(marks).map((value, month) => ({
                  label: monthName.format(Date.UTC(resolution.year, month, 1)),
                  value,
                  color: 'primary.main',
                }))}
              />
            </Box>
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
