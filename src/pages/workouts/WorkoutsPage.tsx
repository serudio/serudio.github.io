import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import Chip from '@mui/material/Chip'
import CircularProgress from '@mui/material/CircularProgress'
import Container from '@mui/material/Container'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogContentText from '@mui/material/DialogContentText'
import DialogTitle from '@mui/material/DialogTitle'
import IconButton from '@mui/material/IconButton'
import FormControlLabel from '@mui/material/FormControlLabel'
import ListItemButton from '@mui/material/ListItemButton'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import AddIcon from '@mui/icons-material/Add'
import CheckIcon from '@mui/icons-material/Check'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import DownloadIcon from '@mui/icons-material/Download'
import FilterAltIcon from '@mui/icons-material/FilterAlt'
import FilterAltOffIcon from '@mui/icons-material/FilterAltOff'
import TuneIcon from '@mui/icons-material/Tune'
import { ThemeProvider } from '@mui/material/styles'
import { exerciseIcon } from './exerciseIcon'
import { useRetrowaveTheme } from './retrowave'
import Seo from '../../components/Seo'
import Footer from '../../components/Footer'
import { useDeclarePageChrome } from '../../components/pageChrome'
import { todayIso } from '../../lib/formatDate'
import {
  addSets,
  clearCell,
  clearCells,
  copySets,
  createExercise,
  deleteExercise,
  getAllSets,
  getExercises,
  getYear,
  getYearTotals,
  setCell,
  writeCells,
  type Exercise,
  type WorkoutSet,
  type YearTotal,
} from '../../lib/workouts/db'
import { buildExport } from '../../lib/workouts/exportWorkbook'
import { nextSlot, repsOf } from '../../lib/workouts/grid'
import type { RepsByExercise } from '../../lib/workouts/progress'
import { noSpinners } from './numberField'
import { buildWorkbook } from '../../lib/xlsx'
import YearProgress from './YearProgress'
import YearGrid, { type GridActions, type PastePlan } from './YearGrid'

/**
 * Workouts: every set, laid out the way the records were already kept.
 *
 * Behind <RequireAuth>, and migration 0020 scopes both tables to
 * auth.uid() independently — guards in a client-side app are UX, not
 * security.
 *
 * The current year is always open. Past years are one line each until
 * opened, and opening one is what fetches it: three sets a day is about
 * a thousand rows a year, so loading every year on every visit would
 * cost more with each year of use.
 */

const yearOf = (date: string) => Number(date.slice(0, 4))

const VIEW_KEY = 'serudio_workouts_view'

/** How many of an exercise's own recent counts to offer as chips. */
const REP_CHIPS = 2

/**
 * How much of the year the grid draws: this week, this month, or all
 * of it, in the order the chips are shown.
 */
const SPANS = ['week', 'month', 'year'] as const
type Span = (typeof SPANS)[number]
const SET_COUNTS = [1, 2, 3, 4]

interface View {
  /** Days with nothing on them are dropped from the grid. */
  hideEmpty: boolean
  /** Exercises whose columns are not drawn, by id. */
  hidden: string[]
  /**
   * How much of the year is drawn: the current week, the current
   * month, or every month of it.
   *
   * This was two checkboxes, "hide past months" and "only this week",
   * which between them could also say "this week, and also every
   * month before this one" — a thing nobody wanted and the page had
   * to render. Three states say the same as the two that were meant.
   */
  span: Span
  /** Never draw more than four set columns, however many were done. */
  fourColumns: boolean
  /**
   * The years behind this one are left off the page entirely.
   *
   * They are one line each and already folded, which is little enough
   * to carry — until there are ten of them under a grid showing one
   * week.
   */
  hidePastYears: boolean
  /**
   * The whole strip of filters under the form is put away.
   *
   * Once the columns and the month rules are set they tend to stay
   * set for months, and the strip is then a band of controls above
   * the only thing on this page anyone came to read.
   */
  filtersHidden: boolean
  /**
   * Months the reader has folded or unfolded by hand, "2026-10" -> open.
   *
   * Only the exceptions are kept. Everything else follows the rule
   * below — the month in progress is open, the ones behind it are shut —
   * so a stored choice never has to be rewritten as time passes.
   */
  months: Record<string, boolean>
}

const DEFAULTS: View = {
  hideEmpty: false,
  hidden: [],
  // The page opens on the month being trained in: ten folded headers
  // above it are ten rows of nothing to read.
  span: 'month',
  fourColumns: false,
  hidePastYears: false,
  filtersHidden: false,
  months: {},
}

/**
 * The span a stored view asks for, including one stored as the two
 * checkboxes this replaced: "only this week" won over "hide past
 * months" on the page as well, and a view from before either existed
 * came back with past months hidden.
 */
function spanOf(parsed: Partial<View> & { weekOnly?: unknown; hidePastMonths?: unknown }): Span {
  if (SPANS.includes(parsed.span as Span)) return parsed.span as Span
  if (parsed.weekOnly === true) return 'week'
  return parsed.hidePastMonths === false ? 'year' : 'month'
}

function readView(): View {
  try {
    const raw = localStorage.getItem(VIEW_KEY)
    if (!raw) {
      return DEFAULTS
    }
    const parsed = JSON.parse(raw) as Partial<View>
    return {
      hideEmpty: parsed.hideEmpty === true,
      fourColumns: parsed.fourColumns === true,
      span: spanOf(parsed),
      hidePastYears: parsed.hidePastYears === true,
      filtersHidden: parsed.filtersHidden === true,
      hidden: Array.isArray(parsed.hidden)
        ? parsed.hidden.filter((id) => typeof id === 'string')
        : [],
      months:
        parsed.months && typeof parsed.months === 'object' ? parsed.months : {},
    }
  } catch {
    // Private browsing or unparseable storage: show everything, which
    // is the harmless direction to fail in.
    return DEFAULTS
  }
}

function writeView(view: View): void {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(view))
  } catch {
    // Nothing useful to do; the choice just will not survive a reload.
  }
}

function WorkoutsLog() {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? i18n.language
  useDeclarePageChrome({ width: 'xl' })

  const today = useMemo(() => todayIso(), [])
  const currentYear = yearOf(today)

  const [exercises, setExercises] = useState<Exercise[]>([])
  const [totals, setTotals] = useState<YearTotal[]>([])
  const [byYear, setByYear] = useState<Record<number, WorkoutSet[]>>({})
  const [open, setOpen] = useState<number[]>([currentYear])
  const [busyYear, setBusyYear] = useState<number | null>(null)

  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [pickedExercise, setPickedExercise] = useState('')
  const [reps, setReps] = useState('')
  const [count, setCount] = useState('1')
  const [newExercise, setNewExercise] = useState('')
  const [managing, setManaging] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [removing, setRemoving] = useState<Exercise | null>(null)

  const [view, setView] = useState<View>(readView)

  const [dayMenu, setDayMenu] = useState<
    { anchor: HTMLElement; day: string; exerciseId: string } | null
  >(null)
  const [copyFrom, setCopyFrom] = useState<{ day: string; exerciseId: string } | null>(null)
  const [pendingPaste, setPendingPaste] = useState<PastePlan | null>(null)
  const [pendingClear, setPendingClear] = useState<WorkoutSet[] | null>(null)

  const fail = useCallback((caught: unknown) => {
    setError(caught instanceof Error ? caught.message : String(caught))
  }, [])

  useEffect(() => {
    void (async () => {
      try {
        const [list, years, thisYear] = await Promise.all([
          getExercises(),
          getYearTotals(),
          getYear(currentYear),
        ])
        setExercises(list)
        setTotals(years)
        setByYear({ [currentYear]: thisYear })
        setPickedExercise((previous) => previous || list[0]?.id || '')
        setError(null)
      } catch (caught) {
        fail(caught)
      } finally {
        setLoading(false)
        setLoaded(true)
      }
    })()
  }, [currentYear, fail])

  const openYear = async (year: number) => {
    if (open.includes(year)) {
      setOpen((previous) => previous.filter((value) => value !== year))
      return
    }
    setOpen((previous) => [...previous, year])
    if (byYear[year]) return

    setBusyYear(year)
    try {
      const rows = await getYear(year)
      setByYear((previous) => ({ ...previous, [year]: rows }))
    } catch (caught) {
      fail(caught)
    } finally {
      setBusyYear(null)
    }
  }

  /** Puts rows into the bucket for the year they fall in. */
  const absorb = (rows: WorkoutSet[]) =>
    setByYear((previous) => {
      const next = { ...previous }
      for (const row of rows) {
        const year = yearOf(row.doneOn)
        if (!next[year]) continue
        next[year] = [...next[year].filter((set) => set.id !== row.id), row]
      }
      return next
    })

  const setsFor = (year: number) => byYear[year] ?? []

  const actions: GridActions = {
    write: (day, exerciseId, slot, value) => {
      void setCell({ exerciseId, doneOn: day, slot, reps: value })
        .then((row) => absorb([row]))
        .catch(fail)
    },

    clear: (set) => {
      setByYear((previous) => {
        const year = yearOf(set.doneOn)
        if (!previous[year]) return previous
        return { ...previous, [year]: previous[year].filter((row) => row.id !== set.id) }
      })
      void clearCell(set.id).catch(fail)
    },

    clearBlock: (sets) => setPendingClear(sets),

    paste: (plan) => {
      // A paste onto empty days is just filling the grid in and goes
      // straight through. One that replaces or empties records already
      // there is asked about first: there is no undo here, and a block
      // dropped one row off can wipe a week of training.
      if (plan.overwrites > 0) setPendingPaste(plan)
      else void applyPaste(plan)
    },

    openDayMenu: (anchor, day, exerciseId) => setDayMenu({ anchor, day, exerciseId }),
  }

  /** Drop deleted sets from the grid without waiting for a refetch. */
  const forget = (sets: WorkoutSet[]) => {
    const gone = new Set(sets.map((set) => set.id))
    setByYear((previous) =>
      Object.fromEntries(
        Object.entries(previous).map(([year, rows]) => [
          year,
          rows.filter((row) => !gone.has(row.id)),
        ]),
      ),
    )
  }

  /**
   * Empty a selection.
   *
   * Always asked about first: unlike a paste, there is nothing here
   * that is not a record being deleted, and there is no undo.
   */
  const applyClear = async (sets: WorkoutSet[]) => {
    setPendingClear(null)
    try {
      await clearCells(sets.map((set) => set.id))
      forget(sets)
    } catch (caught) {
      fail(caught)
    }
  }

  const applyPaste = async (plan: PastePlan) => {
    setPendingPaste(null)
    try {
      // Both halves in one go, so the grid does not show the cleared
      // cells empty for a moment before the written ones arrive.
      const [written] = await Promise.all([
        writeCells(
          plan.write.map((cell) => ({
            exerciseId: cell.exerciseId,
            doneOn: cell.day,
            slot: cell.slot,
            reps: cell.reps,
          })),
        ),
        clearCells(plan.clear.map((set) => set.id)),
      ])

      forget(plan.clear)
      absorb(written)
    } catch (caught) {
      fail(caught)
    }
  }

  const handleQuickAdd = async () => {
    const value = Number.parseInt(reps, 10)
    const times = Math.max(1, Number.parseInt(count, 10) || 1)
    if (!pickedExercise || !Number.isFinite(value) || value <= 0) return

    try {
      const rows = await addSets({
        exerciseId: pickedExercise,
        doneOn: today,
        reps: value,
        count: times,
        firstSlot: nextSlot(setsFor(currentYear), pickedExercise, today),
      })
      absorb(rows)
      setReps('')
    } catch (caught) {
      fail(caught)
    }
  }

  /** Both copies are the same move: these reps, somewhere else. */
  const copy = async (toExerciseId: string, toDay: string) => {
    const source = copyFrom ?? dayMenu
    if (!source) return
    setDayMenu(null)
    setCopyFrom(null)

    const reading = repsOf(setsFor(yearOf(source.day)), source.exerciseId, source.day)
    if (reading.length === 0) return

    try {
      const rows = await copySets({
        reps: reading,
        toExerciseId,
        toDay,
        firstSlot: nextSlot(setsFor(yearOf(toDay)), toExerciseId, toDay),
      })
      // Copying into a year that is not open has nowhere to land on
      // screen; opening it is what fetches it.
      if (!byYear[yearOf(toDay)]) await openYear(yearOf(toDay))
      else absorb(rows)
    } catch (caught) {
      fail(caught)
    }
  }

  /**
   * The whole history as a workbook, for keeping somewhere else.
   *
   * Reads every year rather than the ones open on screen: a backup that
   * silently held only what was loaded would be worse than no backup,
   * because it would look like one.
   */
  const handleExport = async () => {
    setExporting(true)
    try {
      const all = await getAllSets()
      const sheets = buildExport(all, exercises, locale)
      const bytes = buildWorkbook(sheets)
      const url = URL.createObjectURL(
        new Blob([bytes], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      )
      const link = document.createElement('a')
      link.href = url
      link.download = `${t('workouts.title').toLowerCase()}-${today}.xlsx`
      link.click()
      URL.revokeObjectURL(url)
    } catch (caught) {
      fail(caught)
    } finally {
      setExporting(false)
    }
  }

  const handleAddExercise = async () => {
    const name = newExercise.trim()
    if (!name) return
    try {
      const created = await createExercise(name, exercises.length)
      setExercises((previous) => [...previous, created])
      setPickedExercise((previous) => previous || created.id)
      setNewExercise('')
    } catch (caught) {
      fail(caught)
    }
  }

  const handleRemoveExercise = async () => {
    const target = removing
    setRemoving(null)
    if (!target) return
    try {
      await deleteExercise(target.id)
      setExercises((previous) => previous.filter((row) => row.id !== target.id))
      setByYear((previous) =>
        Object.fromEntries(
          Object.entries(previous).map(([year, rows]) => [
            year,
            rows.filter((row) => row.exerciseId !== target.id),
          ]),
        ),
      )
      setTotals(await getYearTotals())
    } catch (caught) {
      fail(caught)
    }
  }

  /**
   * The last two counts this exercise was done in.
   *
   * Recency rather than frequency, and two rather than a row of them.
   * What you are about to do is nearly always what you did last time
   * or the time before, so counting up the whole year only buries
   * those two among numbers from a programme you have since left.
   *
   * This year alone, because opening an old year to look at it must
   * not change what the chips offer.
   */
  const recentReps = useMemo(() => {
    const mine = (byYear[currentYear] ?? []).filter(
      (set) => set.exerciseId === pickedExercise,
    )
    // Latest day first, and within a day the later set before the
    // earlier, so "last used" means it however the rows arrived.
    mine.sort((a, b) =>
      a.doneOn === b.doneOn ? b.slot - a.slot : a.doneOn < b.doneOn ? 1 : -1,
    )
    const latest: number[] = []
    for (const set of mine) {
      if (latest.includes(set.reps)) continue
      latest.push(set.reps)
      if (latest.length === REP_CHIPS) break
    }
    return latest
  }, [byYear, currentYear, pickedExercise])

  /**
   * What has already been trained today. Marked on the chips because
   * it is the question you arrive on this page asking, and the answer
   * is otherwise several columns apart on today's row of the grid.
   */
  const doneToday = useMemo(() => {
    const ids = new Set<string>()
    for (const set of byYear[currentYear] ?? []) {
      if (set.doneOn === today) ids.add(set.exerciseId)
    }
    return ids
  }, [byYear, currentYear, today])

  const setsOfExercise = (exercise: Exercise) =>
    Object.values(byYear).flat().filter((row) => row.exerciseId === exercise.id).length

  const updateView = (change: Partial<View>) =>
    setView((previous) => {
      const next = { ...previous, ...change }
      writeView(next)
      return next
    })

  /**
   * The columns actually drawn. Every total in the grid is over these,
   * so filtering down to two exercises gives their combined figures
   * rather than the whole day's.
   */
  const shown = exercises.filter((exercise) => !view.hidden.includes(exercise.id))

  const currentMonth = Number(today.slice(5, 7))
  const monthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`

  /**
   * The month being trained in is open; everything behind it is folded.
   *
   * A year is twelve blocks of thirty rows, and eleven of them are
   * finished business — the totals on the closed header say what
   * happened in each, which is what a past month is consulted for.
   */
  const isMonthOpen = (year: number, month: number) => {
    const stored = view.months[monthKey(year, month)]
    if (stored !== undefined) return stored
    return year === currentYear && month === currentMonth
  }

  const toggleMonth = (year: number, month: number) =>
    updateView({
      months: { ...view.months, [monthKey(year, month)]: !isMonthOpen(year, month) },
    })

  const pastYears = totals.filter((row) => row.year !== currentYear)

  /**
   * Per exercise, the biggest single set of any year — the figure a
   * year's own best is worth marking for matching.
   *
   * Over every year, the open one included, so a year is only marked
   * when nothing since has beaten it. The sets loaded on the page are
   * folded in as well: the year summaries are fetched once, and a
   * record set today should move the mark without a reload.
   */
  const allTimeBest = useMemo(() => {
    const best: Record<string, number> = {}
    const note = (exerciseId: string, reps: number) => {
      best[exerciseId] = Math.max(best[exerciseId] ?? 0, reps)
    }
    for (const year of totals) {
      for (const line of year.exercises) note(line.exerciseId, line.best)
    }
    for (const set of Object.values(byYear).flat()) note(set.exerciseId, set.reps)
    return best
  }, [totals, byYear])

  /** Reps per exercise in every year there is anything recorded for. */
  const repsByYear = useMemo(() => {
    const perYear = new Map<number, RepsByExercise>()
    for (const year of totals) {
      const line: RepsByExercise = {}
      for (const item of year.exercises) line[item.exerciseId] = item.reps
      perYear.set(year.year, line)
    }
    // A year whose sets are loaded is counted from those instead: the
    // summaries are fetched once, and sets added today have to move
    // the marks without a reload.
    for (const [year, sets] of Object.entries(byYear)) {
      const line: RepsByExercise = {}
      for (const set of sets) {
        line[set.exerciseId] = (line[set.exerciseId] ?? 0) + set.reps
      }
      perYear.set(Number(year), line)
    }
    return perYear
  }, [totals, byYear])

  /**
   * Per exercise, the most of it done in any one year.
   *
   * The other half of what a year is worth marking for. A best set
   * says how much was done at once; this says how much was done over
   * a year, and the two are rarely the same year — one is a day you
   * were strong, the other twelve months you kept turning up.
   */
  const bestYearReps = useMemo(() => {
    const best: RepsByExercise = {}
    for (const line of repsByYear.values()) {
      for (const [exerciseId, reps] of Object.entries(line)) {
        best[exerciseId] = Math.max(best[exerciseId] ?? 0, reps)
      }
    }
    return best
  }, [repsByYear])

  if (loading && !loaded) {
    return (
      <Container maxWidth="xl" disableGutters>
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress />
        </Box>
      </Container>
    )
  }

  return (
    <Container maxWidth="xl" disableGutters>
      {/* noindex: one account's training log is not a search result. */}
      <Seo
        title={t('workouts.seoTitle')}
        description={t('workouts.seoDescription')}
        path="/workouts"
        noIndex
      />
      <Paper elevation={0} sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mb: 2 }}>
          <Typography
            variant="h5"
            component="h1"
            sx={{ textTransform: 'uppercase', letterSpacing: '1.2px', flexGrow: 1 }}
          >
            {t('workouts.title')}
          </Typography>
          <Tooltip title={t('workouts.exportHint')}>
            <span>
              <IconButton
                size="small"
                disabled={exporting || exercises.length === 0}
                onClick={() => void handleExport()}
                aria-label={t('workouts.export')}
              >
                <DownloadIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          {exercises.length > 0 && (
            <Tooltip
              title={t(view.filtersHidden ? 'workouts.showFilters' : 'workouts.hideFilters')}
            >
              <IconButton
                size="small"
                aria-pressed={!view.filtersHidden}
                aria-label={t(
                  view.filtersHidden ? 'workouts.showFilters' : 'workouts.hideFilters',
                )}
                onClick={() => updateView({ filtersHidden: !view.filtersHidden })}
              >
                {view.filtersHidden ? (
                  <FilterAltOffIcon fontSize="small" />
                ) : (
                  <FilterAltIcon fontSize="small" />
                )}
              </IconButton>
            </Tooltip>
          )}
          <Tooltip title={t('workouts.manage')}>
            <IconButton size="small" onClick={() => setManaging(true)} aria-label={t('workouts.manage')}>
              <TuneIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>

        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        {exercises.length === 0 ? (
          <Stack direction="row" sx={{ gap: 1, alignItems: 'center', mb: 3 }}>
            <TextField
              size="small"
              value={newExercise}
              placeholder={t('workouts.newExercise')}
              onChange={(event) => setNewExercise(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && void handleAddExercise()}
            />
            <Button size="small" variant="contained" onClick={() => void handleAddExercise()}>
              {t('workouts.addExercise')}
            </Button>
          </Stack>
        ) : (
          <Box sx={{ mb: 3 }}>
            {/* Where the sets are about to land. Chips rather than a
                menu: picking the exercise is the first move here, and
                a dropdown hides every option but one behind a press.
                On its own line above the numbers, because it is read
                first and answers something on its own — a tick says
                that exercise has already been trained today.

                There is a second row of exercise chips below the grid
                controls, and the two do completely different things —
                that one decides what the grid shows, this one decides
                what gets written. So they are deliberately not the
                same object: this row is large, purple, and only ever
                has one chip filled; the filter row is small, indigo,
                and normally has them all filled at once. */}
            <Stack
              direction="row"
              useFlexGap
              flexWrap="wrap"
              role="radiogroup"
              aria-label={t('workouts.pickExercise')}
              sx={{ gap: 0.75, mb: 1.5 }}
            >
              {exercises.map((exercise) => {
                const picked = exercise.id === pickedExercise
                const trained = doneToday.has(exercise.id)
                const Glyph = exerciseIcon(exercise.name)
                return (
                  <Chip
                    key={exercise.id}
                    size="small"
                    role="radio"
                    aria-checked={picked}
                    /* The whole label is built here rather than left to
                       the chip's own icon slot, which holds one thing:
                       the mark for the exercise goes before the name
                       and the tick for "already done today" after it,
                       so neither has to give up its place to the
                       other. Both inherit the chip's colour. */
                    label={
                      <Box
                        component="span"
                        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}
                      >
                        <Glyph sx={{ fontSize: '1.0625rem' }} />
                        {exercise.name}
                        {trained && <CheckIcon sx={{ fontSize: '0.9375rem' }} />}
                      </Box>
                    }
                    variant={picked ? 'filled' : 'outlined'}
                    color={picked ? 'secondary' : 'default'}
                    onClick={() => setPickedExercise(exercise.id)}
                    /* Bigger and bolder than anything else in the
                       form. This is the one control you have to read
                       before pressing anything, so it gets the weight
                       and the filter row gives some back.

                       Green for trained today, which is the same thing
                       green says everywhere else on the site. A chip
                       that is both trained and picked keeps the purple
                       fill and carries the tick in white: being about
                       to be written to is the more urgent of the two
                       facts, and the tick still says the other. */
                    sx={{
                      height: 30,
                      fontSize: '0.875rem',
                      fontWeight: 600,
                      '& .MuiChip-label': { px: 1.25 },
                      ...(trained &&
                        !picked && {
                          color: 'success.main',
                          borderColor: 'success.main',
                        }),
                    }}
                  />
                )
              })}
            </Stack>
            <Stack
              direction="row"
              useFlexGap
              flexWrap="wrap"
              sx={{ gap: 1, alignItems: 'center' }}
            >
              <TextField
                size="small"
                type="number"
                value={reps}
                label={t('workouts.reps')}
                sx={{ width: 92, '& input': noSpinners }}
                onChange={(event) => setReps(event.target.value)}
                onKeyDown={(event) => event.key === 'Enter' && void handleQuickAdd()}
              />
              {/* The last counts this exercise was done in, beside the
                  field rather than instead of it: an unusual day
                  happens, and typing one must stay as easy as it
                  was. */}
              <Stack direction="row" useFlexGap flexWrap="wrap" sx={{ gap: 0.5 }}>
                {recentReps.map((value) => (
                  <Chip
                    key={value}
                    size="small"
                    label={value}
                    variant={reps === String(value) ? 'filled' : 'outlined'}
                    color={reps === String(value) ? 'primary' : 'default'}
                    onClick={() => setReps(String(value))}
                  />
                ))}
              </Stack>

              <Typography variant="body2" color="text.secondary" sx={{ ml: 1 }}>
                {t('workouts.sets')}
              </Typography>
              {/* Nobody does seven sets off the bar, so this is a choice
                  of four rather than a number to type. */}
              <Stack direction="row" sx={{ gap: 0.5 }}>
                {SET_COUNTS.map((value) => (
                  <Chip
                    key={value}
                    size="small"
                    label={value}
                    variant={count === String(value) ? 'filled' : 'outlined'}
                    color={count === String(value) ? 'primary' : 'default'}
                    onClick={() => setCount(String(value))}
                  />
                ))}
              </Stack>
              <Button
                size="small"
                variant="contained"
                startIcon={<AddIcon />}
                onClick={() => void handleQuickAdd()}
              >
                {t('workouts.add')}
              </Button>
            </Stack>
          </Box>
        )}

        {exercises.length > 0 && !view.filtersHidden && (
          <Stack
            direction="row"
            useFlexGap
            flexWrap="wrap"
            aria-label={t('workouts.shownExercises')}
            sx={{ gap: 1, alignItems: 'center', mb: 2 }}
          >
            {exercises.map((exercise) => {
              const on = !view.hidden.includes(exercise.id)
              return (
                <Chip
                  key={exercise.id}
                  size="small"
                  label={exercise.name}
                  variant={on ? 'filled' : 'outlined'}
                  color={on ? 'primary' : 'default'}
                  onClick={() =>
                    updateView({
                      hidden: on
                        ? [...view.hidden, exercise.id]
                        : view.hidden.filter((id) => id !== exercise.id),
                    })
                  }
                  /* Deliberately the smallest type on the page. The
                     filter is set once and then ignored, so it reads
                     as a strip of labels rather than competing with
                     the row above it. */
                  sx={{
                    height: 20,
                    fontSize: '0.6875rem',
                    textTransform: 'lowercase',
                    letterSpacing: '1.1px',
                    '& .MuiChip-label': { px: 1 },
                  }}
                />
              )
            })}
            <Box sx={{ flexGrow: 1 }} />
            {/* One ring around the three, so they read as one control
                being set rather than three chips being toggled -- the
                exercise chips a few inches to the left are toggles,
                and these are not. */}
            <Box
              role="radiogroup"
              aria-label={t('workouts.spanLabel')}
              sx={{
                display: 'flex',
                gap: 0.25,
                p: '2px',
                borderRadius: 999,
                border: '1px solid',
                borderColor: 'divider',
              }}
            >
              {SPANS.map((span) => {
                const on = view.span === span
                return (
                  <Chip
                    key={span}
                    size="small"
                    role="radio"
                    aria-checked={on}
                    label={t(`workouts.span_${span}`)}
                    variant={on ? 'filled' : 'outlined'}
                    color={on ? 'primary' : 'default'}
                    onClick={() => updateView({ span })}
                    sx={{
                      height: 22,
                      fontSize: '0.75rem',
                      border: on ? undefined : 0,
                      '& .MuiChip-label': { px: 1 },
                    }}
                  />
                )
              })}
            </Box>
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={view.fourColumns}
                  onChange={(event) => updateView({ fourColumns: event.target.checked })}
                />
              }
              label={
                <Typography variant="body2" color="text.secondary">
                  {t('workouts.fourColumns')}
                </Typography>
              }
            />
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={view.hideEmpty}
                  onChange={(event) => updateView({ hideEmpty: event.target.checked })}
                />
              }
              label={
                <Typography variant="body2" color="text.secondary">
                  {t('workouts.hideEmptyDays')}
                </Typography>
              }
            />
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={view.hidePastYears}
                  onChange={(event) => updateView({ hidePastYears: event.target.checked })}
                />
              }
              label={
                <Typography variant="body2" color="text.secondary">
                  {t('workouts.hidePastYears')}
                </Typography>
              }
            />
          </Stack>
        )}

        {open.includes(currentYear) && (
          <YearGrid
            year={currentYear}
            exercises={shown}
            sets={setsFor(currentYear)}
            today={today}
            actions={actions}
            hideEmpty={view.hideEmpty}
            weekOnly={view.span === 'week'}
            hidePastMonths={view.span !== 'year'}
            columnCap={view.fourColumns ? 4 : undefined}
            bestYearReps={bestYearReps}
            allTimeBest={allTimeBest}
            isMonthOpen={isMonthOpen}
            onToggleMonth={toggleMonth}
          />
        )}

        {/* Under the grid, not over it: logging a set is what the page
            is opened for, and this is what there is to see after. */}
        <YearProgress
          exercises={shown}
          sets={setsFor(currentYear)}
          repsByYear={repsByYear}
          today={today}
        />

        {/* A year already open stays on the page: folding the past
            away should not pull the thing being read out from under
            the reader, and shutting it then takes it with the rest. */}
        {pastYears
          .filter((row) => !view.hidePastYears || open.includes(row.year))
          .map((row) => (
          <Box key={row.year} sx={{ mb: 2 }}>
            <ListItemButton onClick={() => void openYear(row.year)} sx={{ borderRadius: 1 }}>
              {open.includes(row.year) ? (
                <ExpandMoreIcon fontSize="small" sx={{ mr: 1 }} />
              ) : (
                <ChevronRightIcon fontSize="small" sx={{ mr: 1 }} />
              )}
              <Typography sx={{ fontWeight: 700, mr: 2 }}>{row.year}</Typography>
              {/* What the year's grid would say in its header, without
                  opening the year: each exercise's total and its
                  biggest single set. A rep count for the whole year
                  mixed every exercise into one number, and the count of
                  sets beside it was not a figure anyone acted on. */}
              <Box
                sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2, rowGap: 0.5, minWidth: 0 }}
              >
                {shown.map((exercise) => {
                  const line = row.exercises.find((item) => item.exerciseId === exercise.id)
                  // Nothing done that year: a column of zeroes would
                  // push the exercises that were trained off the line.
                  if (!line) return null
                  const bestYear = line.reps > 0 && line.reps === bestYearReps[exercise.id]
                  return (
                    <Typography
                      key={exercise.id}
                      component="span"
                      variant="body2"
                      color="text.secondary"
                    >
                      <Box component="span" sx={{ color: 'text.primary' }}>
                        {exercise.name}
                      </Box>{' '}
                      {/* The year this exercise was done most in, in a
                          colour of its own: it sits beside the best
                          set and the two mean different things, so
                          one mark in two places would read as one
                          claim repeated. */}
                      <Box
                        component="span"
                        sx={bestYear ? { color: 'secondary.main', fontWeight: 700 } : undefined}
                        title={bestYear ? t('workouts.bestYearHint') : undefined}
                      >
                        {line.reps}
                      </Box>{' '}
                      {/* The year that holds the all-time best for this
                          exercise is marked. More than one year can
                          match: a record equalled is still the record,
                          and quietly crediting only the earlier one
                          would be a different claim than the numbers
                          make. */}
                      <Box
                        component="span"
                        sx={
                          line.best === allTimeBest[exercise.id]
                            ? { color: 'primary.main', fontWeight: 700 }
                            : { opacity: 0.75 }
                        }
                        title={t(
                          line.best === allTimeBest[exercise.id]
                            ? 'workouts.bestEverHint'
                            : 'workouts.bestSetHint',
                        )}
                      >
                        {t('workouts.bestSet', { value: line.best })}
                      </Box>
                    </Typography>
                  )
                })}
              </Box>
            </ListItemButton>

            {busyYear === row.year && <CircularProgress size={18} sx={{ m: 2 }} />}

            {open.includes(row.year) && byYear[row.year] && (
              <YearGrid
                year={row.year}
                exercises={shown}
                sets={setsFor(row.year)}
                today={today}
                actions={actions}
                hideEmpty={view.hideEmpty}
                weekOnly={view.span === 'week'}
                hidePastMonths={view.span !== 'year'}
                columnCap={view.fourColumns ? 4 : undefined}
                bestYearReps={bestYearReps}
                allTimeBest={allTimeBest}
                isMonthOpen={isMonthOpen}
                onToggleMonth={toggleMonth}
              />
            )}
          </Box>
        ))}

        <Menu
          open={dayMenu !== null}
          anchorEl={dayMenu?.anchor ?? null}
          onClose={() => setDayMenu(null)}
        >
          <MenuItem
            onClick={() => {
              setCopyFrom(dayMenu ? { day: dayMenu.day, exerciseId: dayMenu.exerciseId } : null)
              setDayMenu(null)
            }}
          >
            {t('workouts.copyTo')}
          </MenuItem>
          {dayMenu?.day !== today && (
            <MenuItem onClick={() => void copy(dayMenu!.exerciseId, today)}>
              {t('workouts.repeatToday')}
            </MenuItem>
          )}
        </Menu>

        <Dialog open={copyFrom !== null} onClose={() => setCopyFrom(null)}>
          <DialogTitle>{t('workouts.copyToTitle')}</DialogTitle>
          <DialogContent>
            <DialogContentText sx={{ mb: 1 }}>
              {t('workouts.copyToBody', {
                reps: copyFrom
                  ? repsOf(setsFor(yearOf(copyFrom.day)), copyFrom.exerciseId, copyFrom.day).join(', ')
                  : '',
              })}
            </DialogContentText>
            <Stack>
              {exercises
                .filter((exercise) => exercise.id !== copyFrom?.exerciseId)
                .map((exercise) => (
                  <ListItemButton
                    key={exercise.id}
                    onClick={() => void copy(exercise.id, copyFrom!.day)}
                  >
                    {exercise.name}
                  </ListItemButton>
                ))}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setCopyFrom(null)}>{t('workouts.cancel')}</Button>
          </DialogActions>
        </Dialog>

        <Dialog open={managing} onClose={() => setManaging(false)} fullWidth maxWidth="xs">
          <DialogTitle>{t('workouts.manage')}</DialogTitle>
          <DialogContent>
            <Stack sx={{ gap: 1, mt: 1 }}>
              {exercises.map((exercise) => (
                <Stack
                  key={exercise.id}
                  direction="row"
                  sx={{ alignItems: 'center', gap: 1 }}
                >
                  <Typography sx={{ flexGrow: 1 }}>{exercise.name}</Typography>
                  <Button size="small" color="error" onClick={() => setRemoving(exercise)}>
                    {t('workouts.delete')}
                  </Button>
                </Stack>
              ))}
              <Stack direction="row" sx={{ gap: 1, mt: 1 }}>
                <TextField
                  size="small"
                  fullWidth
                  value={newExercise}
                  placeholder={t('workouts.newExercise')}
                  onChange={(event) => setNewExercise(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && void handleAddExercise()}
                />
                <Button size="small" onClick={() => void handleAddExercise()}>
                  {t('workouts.addExercise')}
                </Button>
              </Stack>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setManaging(false)}>{t('workouts.close')}</Button>
          </DialogActions>
        </Dialog>

        <Dialog open={removing !== null} onClose={() => setRemoving(null)}>
          <DialogTitle>{t('workouts.deleteExerciseTitle')}</DialogTitle>
          <DialogContent>
            <DialogContentText>
              {/* Says what goes with it: every set ever recorded under
                  that name, which a list of names does not show. */}
              {t('workouts.deleteExerciseBody', {
                name: removing?.name ?? '',
                count: removing ? setsOfExercise(removing) : 0,
              })}
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setRemoving(null)}>{t('workouts.cancel')}</Button>
            <Button color="error" onClick={() => void handleRemoveExercise()}>
              {t('workouts.delete')}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Only ever opened by a paste that destroys something: the
            count is of records replaced or emptied, not of cells
            filled, because the cells that were empty cost nothing. */}
        <Dialog open={pendingClear !== null} onClose={() => setPendingClear(null)}>
          <DialogTitle>{t('workouts.clearTitle')}</DialogTitle>
          <DialogContent>
            <DialogContentText>
              {t('workouts.clearBody', { sets: pendingClear?.length ?? 0 })}
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setPendingClear(null)}>{t('workouts.cancel')}</Button>
            <Button
              color="error"
              onClick={() => pendingClear && void applyClear(pendingClear)}
            >
              {t('workouts.clearConfirm')}
            </Button>
          </DialogActions>
        </Dialog>

        <Dialog open={pendingPaste !== null} onClose={() => setPendingPaste(null)}>
          <DialogTitle>{t('workouts.pasteTitle')}</DialogTitle>
          <DialogContent>
            <DialogContentText>
              {t('workouts.pasteBody', { sets: pendingPaste?.overwrites ?? 0 })}
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setPendingPaste(null)}>{t('workouts.cancel')}</Button>
            <Button
              color="error"
              onClick={() => pendingPaste && void applyPaste(pendingPaste)}
            >
              {t('workouts.pasteConfirm')}
            </Button>
          </DialogActions>
        </Dialog>

        <Footer />
      </Paper>
    </Container>
  )
}

/**
 * The log in its own colours.
 *
 * A nested theme rather than page-local sx: every chip, checkbox,
 * dialog and menu in here then takes the palette without being told,
 * and the dialogs keep it although they render through a portal,
 * because context follows the React tree and not the DOM.
 */
export default function WorkoutsPage() {
  const theme = useRetrowaveTheme()
  return (
    <ThemeProvider theme={theme}>
      <WorkoutsLog />
    </ThemeProvider>
  )
}
