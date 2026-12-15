import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import LinearProgress from '@mui/material/LinearProgress'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import AddIcon from '@mui/icons-material/Add'
import CheckIcon from '@mui/icons-material/Check'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents'
import RedoIcon from '@mui/icons-material/Redo'
import TuneIcon from '@mui/icons-material/Tune'
import UndoIcon from '@mui/icons-material/Undo'
import MiniBars from '../../components/MiniBars'
import { formatDateOnly } from '../../lib/formatDate'
import type { Mark, Resolution } from '../../lib/resolutions/db'
import { byMonth, type Standing } from '../../lib/resolutions/standing'

export default function ResolutionCard({
  resolution,
  marks,
  standing,
  started,
  busy,
  carryTo,
  onAdd,
  onUndo,
  onSetProgress,
  onEdit,
  onCarry,
}: {
  resolution: Resolution
  marks: Mark[]
  standing: Standing
  /** False for a year still to come: nothing can be done in it yet. */
  started: boolean
  busy: boolean
  /** The year an unfinished one can be taken into, if there is one. */
  carryTo: number | null
  onAdd(amount: number): void
  onUndo(): void
  onSetProgress(): void
  onEdit(): void
  onCarry(): void
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? i18n.language
  const { target, year } = resolution
  const { sum, left, kept, keptOn, expected, rate } = standing
  const counted = target > 1
  // Steps filled in after a year was over all carry its last day. That
  // date is a placeholder, not a record, so nothing is made of it.
  const undated = marks.every((mark) => mark.doneOn === `${year}-12-31`)

  const [amount, setAmount] = useState('1')
  const step = Number(amount)

  const number = new Intl.NumberFormat(locale)
  const monthName = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' })

  let message: string | null = null
  if (kept && keptOn) {
    message = undated
      ? t('resolutions.kept')
      : t('resolutions.keptOn', { date: formatDateOnly(keptOn, locale) })
  } else if (started && counted) {
    message = t('resolutions.left', { left: number.format(left) })
    if (rate) message += ` · ${t(`resolutions.rate_${rate.per}`, { amount: rate.amount })}`
  }
  const ahead = expected !== null && sum > 0 && standing.fraction >= expected

  return (
    <Box
      component="article"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
        p: 2,
        border: '1px solid',
        borderColor: kept ? 'success.main' : 'divider',
        borderRadius: 2,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
        {kept && <EmojiEventsIcon color="success" fontSize="small" sx={{ mt: 0.25 }} />}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h2" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>
            {resolution.title}
          </Typography>
          {resolution.why && (
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ fontStyle: 'italic', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
            >
              {resolution.why}
            </Typography>
          )}
        </Box>
        <Tooltip title={t('resolutions.edit')}>
          <IconButton
            size="small"
            onClick={onEdit}
            aria-label={`${t('resolutions.edit')}: ${resolution.title}`}
            sx={{ mt: -0.5, mr: -0.5 }}
          >
            <EditOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>

      {/* Something done once shows a bar only when it is part of the way. */}
      {(counted || (sum > 0 && !kept)) && (
        <Box>
          <Typography component="div" sx={{ fontSize: '1.5rem', fontWeight: 700, lineHeight: 1.3 }}>
            {counted ? number.format(sum) : `${Math.round(standing.fraction * 100)}%`}
            {counted && (
              <Typography component="span" variant="body2" color="text.secondary">
                {' '}
                / {number.format(target)}
              </Typography>
            )}
          </Typography>
          <Box sx={{ position: 'relative', my: 0.75 }}>
            <LinearProgress
              variant="determinate"
              color={kept ? 'success' : 'primary'}
              value={standing.fraction * 100}
              aria-label={resolution.title}
              sx={{ height: 8, borderRadius: 4 }}
            />
            {/* Where an even pace would be today. */}
            {expected !== null && expected > 0 && (
              <Tooltip title={t('resolutions.paceMarker')}>
                <Box
                  sx={{
                    position: 'absolute',
                    top: -4,
                    bottom: -4,
                    left: `${expected * 100}%`,
                    width: 2,
                    bgcolor: 'text.primary',
                  }}
                />
              </Tooltip>
            )}
          </Box>
        </Box>
      )}

      {message && (
        <Typography variant="body2" color={kept ? 'success.main' : 'text.primary'}>
          {message}
          {ahead && (
            <Box component="span" sx={{ color: 'success.main', fontWeight: 700 }}>
              {' · '}
              {t('resolutions.ahead')}
            </Box>
          )}
        </Typography>
      )}

      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 3, rowGap: 1 }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
          {started && counted && (
            <Box
              component="form"
              onSubmit={(event) => {
                event.preventDefault()
                if (step >= 0.01 && step < 1e10 && !busy) onAdd(step)
              }}
              sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
            >
              <TextField
                size="small"
                type="number"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                inputProps={{
                  min: 0.01,
                  step: 'any',
                  'aria-label': `${t('resolutions.amount')}: ${resolution.title}`,
                }}
                sx={{ width: 84, '& input': { py: 0.75 } }}
              />
              <Button
                type="submit"
                size="small"
                variant={kept ? 'outlined' : 'contained'}
                startIcon={<AddIcon />}
                disabled={busy || !(step >= 0.01 && step < 1e10)}
              >
                {t('resolutions.addStep')}
              </Button>
            </Box>
          )}
          {started && !counted && !kept && (
            <Button
              size="small"
              variant="contained"
              startIcon={<CheckIcon />}
              disabled={busy}
              onClick={() => onAdd(left)}
            >
              {t('resolutions.markKept')}
            </Button>
          )}
          {started && (
            <Tooltip title={t('resolutions.setProgress')}>
              <span>
                <IconButton
                  size="small"
                  disabled={busy}
                  onClick={onSetProgress}
                  aria-label={`${t('resolutions.setProgress')}: ${resolution.title}`}
                >
                  <TuneIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          )}
          {marks.length > 0 && (
            <Tooltip title={t('resolutions.undo')}>
              <span>
                <IconButton
                  size="small"
                  disabled={busy}
                  onClick={onUndo}
                  aria-label={`${t('resolutions.undo')}: ${resolution.title}`}
                >
                  <UndoIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          )}
          {carryTo !== null && (
            <Button size="small" startIcon={<RedoIcon />} disabled={busy} onClick={onCarry}>
              {t('resolutions.carry', { year: carryTo })}
            </Button>
          )}
        </Box>
        {counted && !undated && (
          <Box sx={{ display: 'flex', flex: '1 1 180px' }}>
            <MiniBars
              title={t('resolutions.byMonth')}
              bars={byMonth(marks).map((value, month) => ({
                label: monthName.format(Date.UTC(year, month, 1)),
                value,
                color: kept ? 'success.main' : 'primary.main',
              }))}
            />
          </Box>
        )}
      </Box>
    </Box>
  )
}
