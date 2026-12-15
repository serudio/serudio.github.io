import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import Box from '@mui/material/Box'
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
import { formatDateOnly } from '../../lib/formatDate'
import type { Mark, Resolution } from '../../lib/resolutions/db'
import type { Standing } from '../../lib/resolutions/standing'
import { noSpinners } from '../workouts/numberField'

function IconAction({
  title,
  label,
  submit = false,
  disabled,
  onClick,
  children,
}: {
  title: string
  /** Names the resolution too; a page of buttons all called "Edit" is no help. */
  label: string
  submit?: boolean
  disabled?: boolean
  onClick?(): void
  children: ReactNode
}) {
  return (
    <Tooltip title={title}>
      {/* A disabled button fires no events, so the tooltip needs a wrapper. */}
      <span>
        <IconButton
          size="small"
          type={submit ? 'submit' : 'button'}
          disabled={disabled}
          onClick={onClick}
          aria-label={label}
          sx={{ p: 0.5 }}
        >
          {children}
        </IconButton>
      </span>
    </Tooltip>
  )
}

/**
 * One resolution, as a slim row: what it is and how far along, a bar,
 * then what is left beside the controls. The month graph is a step away
 * in ProgressDialog, where there is room for it.
 */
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

  let message: string | null = null
  if (kept && keptOn) {
    message = undated
      ? t('resolutions.kept')
      : t('resolutions.keptOn', { date: formatDateOnly(keptOn, locale) })
  } else if (started && counted) {
    message = t('resolutions.left', { left: number.format(left) })
    if (rate) message += ` · ${t(`resolutions.rate_${rate.per}`, { amount: rate.amount })}`
  }
  const partial = !counted && sum > 0 && !kept
  const ahead = expected !== null && sum > 0 && standing.fraction >= expected

  const label = (action: string) => `${action}: ${resolution.title}`

  const actions = started && (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flexShrink: 0 }}>
      {counted ? (
        <Box
          component="form"
          onSubmit={(event) => {
            event.preventDefault()
            if (step >= 0.01 && step < 1e10 && !busy) onAdd(step)
          }}
          sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}
        >
          <TextField
            size="small"
            type="number"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            inputProps={{
              min: 0.01,
              step: 'any',
              'aria-label': label(t('resolutions.amount')),
            }}
            sx={{
              width: 56,
              '& input': { ...noSpinners, py: 0.25, px: 1, fontSize: '0.8125rem', textAlign: 'center' },
            }}
          />
          <IconAction
            submit
            title={t('resolutions.addStep')}
            label={label(t('resolutions.addStep'))}
            disabled={busy || !(step >= 0.01 && step < 1e10)}
          >
            <AddIcon fontSize="small" color="primary" />
          </IconAction>
        </Box>
      ) : (
        !kept && (
          <IconAction
            title={t('resolutions.markKept')}
            label={label(t('resolutions.markKept'))}
            disabled={busy}
            onClick={() => onAdd(left)}
          >
            <CheckIcon fontSize="small" color="primary" />
          </IconAction>
        )
      )}
      <IconAction
        title={t('resolutions.setProgress')}
        label={label(t('resolutions.setProgress'))}
        disabled={busy}
        onClick={onSetProgress}
      >
        <TuneIcon fontSize="small" />
      </IconAction>
      {marks.length > 0 && (
        <IconAction
          title={t('resolutions.undo')}
          label={label(t('resolutions.undo'))}
          disabled={busy}
          onClick={onUndo}
        >
          <UndoIcon fontSize="small" />
        </IconAction>
      )}
      {carryTo !== null && (
        <IconAction
          title={t('resolutions.carry', { year: carryTo })}
          label={label(t('resolutions.carry', { year: carryTo }))}
          disabled={busy}
          onClick={onCarry}
        >
          <RedoIcon fontSize="small" />
        </IconAction>
      )}
    </Box>
  )

  const status = message && (
    <Typography
      variant="caption"
      component="div"
      color={kept ? 'success.main' : 'text.secondary'}
      sx={{ flex: 1, minWidth: 0 }}
    >
      {message}
      {ahead && (
        <Box component="span" sx={{ color: 'success.main', fontWeight: 700 }}>
          {' · '}
          {t('resolutions.ahead')}
        </Box>
      )}
    </Typography>
  )

  return (
    <Box
      component="article"
      sx={{
        px: 1.5,
        py: 0.75,
        border: '1px solid',
        borderColor: kept ? 'success.main' : 'divider',
        borderRadius: 1,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        {kept && <EmojiEventsIcon color="success" fontSize="small" />}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography
            component="h2"
            variant="body2"
            sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}
          >
            {resolution.title}
          </Typography>
          {resolution.categories.length > 0 && (
            <Typography
              variant="caption"
              component="div"
              color="primary"
              sx={{ lineHeight: 1.35, overflowWrap: 'anywhere' }}
            >
              {resolution.categories.join(' · ')}
            </Typography>
          )}
          {resolution.why && (
            <Typography
              variant="caption"
              component="div"
              color="text.secondary"
              sx={{ fontStyle: 'italic', lineHeight: 1.35, overflowWrap: 'anywhere' }}
            >
              {resolution.why}
            </Typography>
          )}
          {!counted && status}
        </Box>
        {(counted || partial) && (
          <Typography variant="body2" sx={{ fontWeight: 700, flexShrink: 0 }}>
            {counted ? number.format(sum) : `${Math.round(standing.fraction * 100)}%`}
            {counted && (
              <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
                {' '}
                / {number.format(target)}
              </Box>
            )}
          </Typography>
        )}
        {!counted && actions}
        <IconAction
          title={t('resolutions.edit')}
          label={label(t('resolutions.edit'))}
          onClick={onEdit}
        >
          <EditOutlinedIcon fontSize="small" />
        </IconAction>
      </Box>

      {/* Before its year begins there is nothing for a bar to say. */}
      {started && (counted || partial) && (
        <Box sx={{ position: 'relative', my: 0.5 }}>
          <LinearProgress
            variant="determinate"
            color={kept ? 'success' : 'primary'}
            value={standing.fraction * 100}
            aria-label={resolution.title}
            sx={{ height: 5, borderRadius: 3 }}
          />
          {/* Where an even pace would be today. */}
          {expected !== null && expected > 0 && (
            <Tooltip title={t('resolutions.paceMarker')}>
              <Box
                sx={{
                  position: 'absolute',
                  top: -3,
                  bottom: -3,
                  left: `${expected * 100}%`,
                  width: 2,
                  bgcolor: 'text.primary',
                }}
              />
            </Tooltip>
          )}
        </Box>
      )}

      {started && counted && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {status}
          {actions}
        </Box>
      )}
    </Box>
  )
}
