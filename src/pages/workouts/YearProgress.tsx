import { useTranslation } from 'react-i18next'
import Box from '@mui/material/Box'
import LinearProgress from '@mui/material/LinearProgress'
import Typography from '@mui/material/Typography'
import MiniBars from '../../components/MiniBars'
import type { Exercise, WorkoutSet } from '../../lib/workouts/db'
import { progressFor, repsByMonth, type RepsByExercise } from '../../lib/workouts/progress'
import { exerciseIcon } from './exerciseIcon'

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
