import { useTranslation } from 'react-i18next'
import Box from '@mui/material/Box'
import LinearProgress from '@mui/material/LinearProgress'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import type { Exercise, WorkoutSet } from '../../lib/workouts/db'
import { progressFor, repsByMonth, type RepsByExercise } from '../../lib/workouts/progress'
import { exerciseIcon } from './exerciseIcon'

interface Bar {
  label: string
  value: number
  color: string
  opacity?: number
}

const PLOT_HEIGHT = 48

/**
 * A row of bars with only its two ends labelled: the shape is the
 * point, and the figure behind any one bar is in its tooltip.
 */
function MiniBars({ title, bars }: { title: string; bars: Bar[] }) {
  const top = Math.max(1, ...bars.map((bar) => bar.value))
  return (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" component="div">
        {title}
      </Typography>
      <Box
        role="img"
        aria-label={`${title}: ${bars.map((bar) => `${bar.label} ${bar.value}`).join(', ')}`}
        sx={{
          display: 'flex',
          height: PLOT_HEIGHT,
          borderBottom: '1px solid',
          borderColor: 'divider',
        }}
      >
        {bars.map((bar) => (
          <Tooltip key={bar.label} title={`${bar.label}: ${bar.value}`} placement="top" disableInteractive>
            {/* The whole column answers the pointer, so a short bar is
                as easy to ask about as a tall one. */}
            <Box
              sx={{
                flex: 1,
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
                px: '1px',
                '&:hover': { bgcolor: 'action.hover' },
              }}
            >
              <Box
                sx={{
                  width: '100%',
                  maxWidth: 16,
                  height: `${(bar.value / top) * 100}%`,
                  minHeight: bar.value > 0 ? 2 : 0,
                  borderRadius: '3px 3px 0 0',
                  bgcolor: bar.color,
                  opacity: bar.opacity,
                }}
              />
            </Box>
          </Tooltip>
        ))}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
        <Typography variant="caption" color="text.secondary">
          {bars[0].label}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {bars[bars.length - 1].label}
        </Typography>
      </Box>
    </Box>
  )
}

/**
 * How the current year is going, one card per exercise: the next year
 * to pass, how much that takes, and the shape of the years and months
 * behind it. Cyan is this year everywhere on the cards, as it is in
 * the mark the best year wears.
 */
export default function YearProgress({
  exercises,
  sets,
  repsByYear,
  today,
}: {
  exercises: Exercise[]
  /** The current year's sets. */
  sets: WorkoutSet[]
  repsByYear: ReadonlyMap<number, RepsByExercise>
  today: string
}) {
  const { t, i18n } = useTranslation()
  const thisYear = Number(today.slice(0, 4))
  const monthName = new Intl.DateTimeFormat(i18n.resolvedLanguage ?? i18n.language, {
    month: 'short',
    timeZone: 'UTC',
  })

  const cards = exercises.flatMap((exercise) => {
    const progress = progressFor(repsByYear, exercise.id, today)
    return progress ? [{ exercise, progress }] : []
  })
  if (cards.length === 0) return null

  return (
    <Box component="section" sx={{ mb: 3 }}>
      <Typography component="h2" variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>
        {t('workouts.progressTitle', { year: thisYear })}
      </Typography>
      <Box
        sx={{
          display: 'grid',
          gap: 1.5,
          gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 270px), 1fr))',
        }}
      >
        {cards.map(({ exercise, progress }) => {
          const { reps, target, left, perDay, runnerUp, years } = progress
          const Glyph = exerciseIcon(exercise.name)
          const message = target
            ? t('workouts.progressLeft', { left, year: target.year, perDay })
            : runnerUp
              ? t('workouts.progressRecord', { ahead: reps - runnerUp.reps, year: runnerUp.year })
              : t('workouts.progressFirst')
          return (
            <Box
              key={exercise.id}
              sx={{ p: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: 2 }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <Glyph sx={{ fontSize: '1.125rem' }} />
                <Typography variant="body2" noWrap sx={{ fontWeight: 700, flex: 1 }}>
                  {exercise.name}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>
                  {t('workouts.progressRank', { rank: progress.rank, count: progress.ranked })}
                </Typography>
              </Box>
              <Typography sx={{ fontSize: '1.5rem', fontWeight: 700, lineHeight: 1.3 }}>
                {reps}
                {target && (
                  <Typography component="span" variant="body2" color="text.secondary">
                    {' '}
                    / {target.reps}
                  </Typography>
                )}
              </Typography>
              <LinearProgress
                variant="determinate"
                color="secondary"
                value={target ? (reps / (reps + left)) * 100 : 100}
                aria-label={`${exercise.name}: ${message}`}
                sx={{ height: 6, borderRadius: 3, my: 0.5 }}
              />
              <Typography variant="body2" sx={{ mb: 1 }}>
                {message}
              </Typography>
              <Box sx={{ display: 'flex', gap: 2 }}>
                {/* One year has nothing to be compared with. */}
                {years.length > 1 && (
                  <MiniBars
                    title={t('workouts.progressByYear')}
                    bars={years.map((row) => ({
                      label: String(row.year),
                      value: row.reps,
                      color: row.year === thisYear ? 'secondary.main' : 'text.secondary',
                      // The year to pass stands out from the rest.
                      opacity: row.year === thisYear ? 1 : row.year === target?.year ? 0.95 : 0.4,
                    }))}
                  />
                )}
                <MiniBars
                  title={t('workouts.progressByMonth', { year: thisYear })}
                  bars={repsByMonth(sets, exercise.id).map((value, month) => ({
                    label: monthName.format(Date.UTC(thisYear, month, 1)),
                    value,
                    color: 'secondary.main',
                  }))}
                />
              </Box>
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}
