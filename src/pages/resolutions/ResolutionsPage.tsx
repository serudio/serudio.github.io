import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import CircularProgress from '@mui/material/CircularProgress'
import Container from '@mui/material/Container'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogContentText from '@mui/material/DialogContentText'
import DialogTitle from '@mui/material/DialogTitle'
import IconButton from '@mui/material/IconButton'
import Paper from '@mui/material/Paper'
import Snackbar from '@mui/material/Snackbar'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import AddIcon from '@mui/icons-material/Add'
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents'
import Seo from '../../components/Seo'
import Footer from '../../components/Footer'
import { todayIso } from '../../lib/formatDate'
import { categoriesOf } from '../../lib/resolutions/categories'
import {
  addMark,
  createResolution,
  deleteMarks,
  deleteResolution,
  getMarks,
  getResolutions,
  updateResolution,
  type Mark,
  type Resolution,
  type ResolutionInput,
} from '../../lib/resolutions/db'
import { adjustTo, daysBetween, standingOf } from '../../lib/resolutions/standing'
import ProgressDialog from './ProgressDialog'
import ResolutionCard from './ResolutionCard'
import ResolutionDialog from './ResolutionDialog'

/**
 * Year resolutions: what each year was meant to be about, and how much
 * of it happened.
 *
 * Behind <RequireAuth>, and migration 0025 scopes both tables to
 * auth.uid() independently — guards in a client-side app are UX, not
 * security.
 *
 * Every year keeps its own list and its score stays on its chip, so a
 * finished year is never more than a tap away. The page only ever says
 * what is left and what that takes; being behind is not marked as a
 * failure, because a list that scolds is a list that stops being opened.
 */

/** Starting points for an empty year: [key, target]. */
const IDEAS = [
  ['books', 12],
  ['run', 300],
  ['places', 4],
  ['skill', 1],
  ['health', 1],
] as const

const EMPTY: ResolutionInput = { title: '', why: null, target: 1, categories: [] }

type Editing = { resolution: Resolution | null; initial: ResolutionInput } | null

export default function ResolutionsPage() {
  const { t } = useTranslation()

  const today = useMemo(() => todayIso(), [])
  const thisYear = Number(today.slice(0, 4))

  // In the URL, so a reload or the back button keeps the year in view.
  const [params, setParams] = useSearchParams()
  const asked = Number(params.get('year'))
  const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2200 ? asked : thisYear

  const openYear = (next: number) => {
    setParams(next === thisYear ? {} : { year: String(next) })
    // The chips are at the foot of the page; the year starts at the top.
    window.scrollTo({ top: 0 })
  }

  const [resolutions, setResolutions] = useState<Resolution[]>([])
  const [marks, setMarks] = useState<Mark[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<Editing>(null)
  const [setting, setSetting] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Resolution | null>(null)
  const [wanted, setWanted] = useState<string[]>([])
  const [status, setStatus] = useState<'open' | 'kept' | null>(null)
  const [cheer, setCheer] = useState<string | null>(null)

  const fail = useCallback(
    (caught: unknown) => setError(caught instanceof Error ? caught.message : String(caught)),
    [],
  )

  useEffect(() => {
    Promise.all([getResolutions(), getMarks()])
      .then(([rows, steps]) => {
        setResolutions(rows)
        setMarks(steps)
      })
      .catch(fail)
      .finally(() => setLoaded(true))
  }, [fail])

  const rows = useMemo(() => {
    const byResolution = new Map<string, Mark[]>()
    for (const mark of marks) {
      const own = byResolution.get(mark.resolutionId)
      if (own) own.push(mark)
      else byResolution.set(mark.resolutionId, [mark])
    }
    return resolutions.map((resolution) => {
      const own = byResolution.get(resolution.id) ?? []
      return { resolution, marks: own, standing: standingOf(resolution, own, today) }
    })
  }, [resolutions, marks, today])

  const scores = useMemo(() => {
    // This year and the next are always offered; the next is where
    // December's thinking goes.
    const found = new Map([
      [thisYear, { kept: 0, total: 0 }],
      [thisYear + 1, { kept: 0, total: 0 }],
      // Whichever year is open, so it is never missing from its own row.
      [year, { kept: 0, total: 0 }],
    ])
    for (const { resolution, standing } of rows) {
      const score = found.get(resolution.year) ?? { kept: 0, total: 0 }
      score.total += 1
      if (standing.kept) score.kept += 1
      found.set(resolution.year, score)
    }
    return [...found].sort((a, b) => b[0] - a[0])
  }, [rows, thisYear, year])
  const earlier = scores[scores.length - 1][0] - 1

  // Still open first; what is kept moves down but stays on the page.
  const shown = rows
    .filter((row) => row.resolution.year === year)
    .sort((a, b) => Number(a.standing.kept) - Number(b.standing.kept))
  const kept = shown.filter((row) => row.standing.kept).length
  const inYear = categoriesOf(shown.map((row) => row.resolution))
  // A filter only counts in a year that has something to apply it to;
  // otherwise it would empty the list with nothing on screen to undo it.
  const picked = wanted.filter((name) => inYear.includes(name))
  const mixed = kept > 0 && kept < shown.length
  const state = mixed ? status : null
  const visible = shown.filter(
    (row) =>
      (picked.length === 0 || picked.some((name) => row.resolution.categories.includes(name))) &&
      (state === null || row.standing.kept === (state === 'kept')),
  )
  const overall =
    shown.length > 0
      ? Math.round((shown.reduce((sum, row) => sum + row.standing.fraction, 0) / shown.length) * 100)
      : 0

  /** One write at a time: a second tap waits rather than counting twice. */
  const run = async (work: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try {
      await work()
      setError(null)
    } catch (caught) {
      fail(caught)
    } finally {
      setBusy(false)
    }
  }

  // Filling in a year that is over dates the step to its last day.
  const stepDay = year === thisYear ? today : `${year}-12-31`

  const celebrate = (row: (typeof rows)[number], own: Mark[]) => {
    if (row.standing.kept || !standingOf(row.resolution, own, today).kept) return
    setCheer(
      kept + 1 === shown.length
        ? t('resolutions.cheerAll', { year })
        : t('resolutions.cheer', { kept: kept + 1, total: shown.length }),
    )
  }

  const add = (row: (typeof rows)[number], amount: number) =>
    run(async () => {
      const mark = await addMark(row.resolution.id, stepDay, amount)
      setMarks((previous) => [...previous, mark])
      celebrate(row, [...row.marks, mark])
    })

  const setProgress = (row: (typeof rows)[number], total: number, target: number) =>
    run(async () => {
      let resolution = row.resolution
      if (target !== resolution.target) {
        const saved = await updateResolution(resolution.id, { ...resolution, target })
        resolution = saved
        setResolutions((previous) => previous.map((each) => (each.id === saved.id ? saved : each)))
      }
      const { drop, add: step } = adjustTo(row.marks, total, stepDay)
      let own = row.marks
      if (drop.length > 0) {
        await deleteMarks(drop)
        own = own.filter((mark) => !drop.includes(mark.id))
        setMarks((previous) => previous.filter((mark) => !drop.includes(mark.id)))
      }
      if (step) {
        const mark = await addMark(row.resolution.id, step.doneOn, step.amount)
        own = [...own, mark]
        setMarks((previous) => [...previous, mark])
      }
      setSetting(null)
      celebrate({ ...row, resolution }, own)
    })

  const undo = (own: Mark[]) =>
    run(async () => {
      const last = own[own.length - 1]
      await deleteMarks([last.id])
      setMarks((previous) => previous.filter((mark) => mark.id !== last.id))
    })

  const save = (input: ResolutionInput) =>
    run(async () => {
      const target = editing?.resolution
      if (target) {
        const saved = await updateResolution(target.id, input)
        setResolutions((previous) => previous.map((row) => (row.id === saved.id ? saved : row)))
      } else {
        const created = await createResolution(year, input)
        setResolutions((previous) => [...previous, created])
        // What was just added should be there to see.
        setStatus(null)
        if (!picked.some((name) => created.categories.includes(name))) setWanted([])
      }
      setEditing(null)
    })

  const remove = (resolution: Resolution) =>
    run(async () => {
      await deleteResolution(resolution.id)
      setResolutions((previous) => previous.filter((row) => row.id !== resolution.id))
      setMarks((previous) => previous.filter((mark) => mark.resolutionId !== resolution.id))
      setDeleting(null)
      setEditing(null)
    })

  // A finished year hands over to this one, and this one to the next —
  // but only once it is nearly out; before that the offer is to give up.
  const endingSoon = year === thisYear && Number(today.slice(5, 7)) >= 11
  const nextHome = year < thisYear ? thisYear : endingSoon ? thisYear + 1 : null
  const carry = (resolution: Resolution) =>
    run(async () => {
      if (nextHome === null) return
      const created = await createResolution(nextHome, resolution)
      setResolutions((previous) => [...previous, created])
      setCheer(t('resolutions.carried', { year: nextHome }))
    })

  const canCarry = (row: (typeof rows)[number]) =>
    nextHome !== null &&
    !row.standing.kept &&
    !resolutions.some(
      (other) => other.year === nextHome && other.title === row.resolution.title,
    )

  if (!loaded) {
    return (
      <Container maxWidth="sm" disableGutters>
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress />
        </Box>
      </Container>
    )
  }

  const settingRow = rows.find((row) => row.resolution.id === setting)

  // The one nearest to done, among those already begun.
  const nearest = shown
    .filter((row) => !row.standing.kept && row.standing.sum > 0)
    .sort((a, b) => b.standing.fraction - a.standing.fraction)[0]

  let headline: string
  if (year > thisYear) {
    headline = t('resolutions.startsIn', { count: daysBetween(today, `${year}-01-01`), year })
  } else if (shown.length > 0 && kept === shown.length) {
    headline = t('resolutions.allKept')
  } else if (year < thisYear) {
    headline = t('resolutions.pastYear')
  } else {
    headline = t('resolutions.daysLeft', { count: daysBetween(today, `${year}-12-31`) + 1 })
  }

  return (
    <Container maxWidth="sm" disableGutters>
      {/* noindex: one account's private list is not a search result. */}
      <Seo
        title={t('resolutions.seoTitle')}
        description={t('resolutions.seoDescription')}
        path="/resolutions"
        noIndex
      />
      <Paper elevation={0} sx={{ p: { xs: 2.5, sm: 3 } }}>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2.5, mb: 3 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1 }}>
              <Box component="h1" sx={{ m: 0 }}>
                <Typography
                  component="span"
                  variant="body2"
                  color="text.secondary"
                  sx={{ display: 'block', mb: 0.5 }}
                >
                  {t('resolutions.title')}
                </Typography>
                <Typography
                  component="span"
                  sx={{
                    display: 'table',
                    fontSize: { xs: '3.25rem', sm: '4.5rem' },
                    fontWeight: 800,
                    lineHeight: 1,
                    letterSpacing: '-0.03em',
                    backgroundImage: (theme) => theme.palette.accentGradient,
                    backgroundClip: 'text',
                    WebkitBackgroundClip: 'text',
                    color: 'transparent',
                  }}
                >
                  {year}
                </Typography>
              </Box>
              <Tooltip title={t('resolutions.add')}>
                <IconButton
                  color="primary"
                  onClick={() =>
                    setEditing({ resolution: null, initial: { ...EMPTY, categories: picked } })
                  }
                  aria-label={t('resolutions.add')}
                  // Centred on the figures, which are taller than it is.
                  sx={{ mb: { xs: 0.75, sm: 2 } }}
                >
                  <AddIcon />
                </IconButton>
              </Tooltip>
            </Box>
            <Typography sx={{ mt: 1, fontWeight: 600 }}>{headline}</Typography>
            {year !== thisYear && (
              <Button size="small" onClick={() => openYear(thisYear)} sx={{ ml: -0.625 }}>
                {t('resolutions.backTo', { year: thisYear })}
              </Button>
            )}
            {year === thisYear && nearest && (
              <Typography variant="body2" color="text.secondary">
                {t('resolutions.nearest', { title: nearest.resolution.title })}
              </Typography>
            )}
          </Box>
          {year <= thisYear && shown.length > 0 && (
            <Box sx={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}>
              <CircularProgress
                variant="determinate"
                value={100}
                size={104}
                thickness={4}
                aria-hidden
                sx={{ color: 'divider' }}
              />
              <CircularProgress
                variant="determinate"
                value={overall}
                size={104}
                thickness={4}
                color={kept === shown.length ? 'success' : 'primary'}
                aria-label={t('resolutions.overall')}
                sx={{ position: 'absolute', left: 0, '& circle': { strokeLinecap: 'round' } }}
              />
              <Box
                sx={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Typography sx={{ fontSize: '1.375rem', fontWeight: 700, lineHeight: 1.1 }}>
                  {overall}%
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t('resolutions.keptOf', { kept, total: shown.length })}
                </Typography>
              </Box>
            </Box>
          )}
        </Box>

        {shown.length === 0 && (
          <Box sx={{ mb: 3 }}>
            <Typography color="text.secondary" sx={{ mb: 1.5 }}>
              {t(year < thisYear ? 'resolutions.emptyPast' : 'resolutions.empty')}
            </Typography>
            {year >= thisYear && (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                {IDEAS.map(([key, target]) => {
                  const title = t(`resolutions.idea_${key}`)
                  return (
                    <Chip
                      key={key}
                      variant="outlined"
                      icon={<AddIcon />}
                      label={target > 1 ? `${title} · ${target}` : title}
                      onClick={() =>
                        setEditing({ resolution: null, initial: { ...EMPTY, title, target } })
                      }
                    />
                  )
                })}
              </Box>
            )}
          </Box>
        )}

        {(inYear.length > 0 || mixed) && (
          <Box
            role="group"
            aria-label={t('resolutions.filters')}
            sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1.5 }}
          >
            {inYear.map((name) => {
              const on = picked.includes(name)
              return (
                <Chip
                  key={name}
                  size="small"
                  label={name}
                  color={on ? 'primary' : 'default'}
                  variant={on ? 'filled' : 'outlined'}
                  aria-pressed={on}
                  onClick={() =>
                    setWanted(on ? picked.filter((each) => each !== name) : [...picked, name])
                  }
                />
              )
            })}
            {mixed &&
              (['open', 'kept'] as const).map((each) => {
                const on = state === each
                return (
                  <Chip
                    key={each}
                    size="small"
                    label={t(`resolutions.filter_${each}`)}
                    color={on ? 'success' : 'default'}
                    variant={on ? 'filled' : 'outlined'}
                    aria-pressed={on}
                    onClick={() => setStatus(on ? null : each)}
                    sx={{ fontStyle: 'italic' }}
                  />
                )
              })}
          </Box>
        )}

        {shown.length > 0 && visible.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {t('resolutions.noMatches')}
          </Typography>
        )}

        {/* One under another: a list is read down, and side by side the
            order of the promises was lost. */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, mb: 3 }}>
          {visible.map((row) => (
            <ResolutionCard
              key={row.resolution.id}
              resolution={row.resolution}
              marks={row.marks}
              standing={row.standing}
              started={year <= thisYear}
              busy={busy}
              carryTo={canCarry(row) ? nextHome : null}
              onAdd={(amount) => void add(row, amount)}
              onUndo={() => void undo(row.marks)}
              onSetProgress={() => setSetting(row.resolution.id)}
              onEdit={() => setEditing({ resolution: row.resolution, initial: row.resolution })}
              onCarry={() => void carry(row.resolution)}
            />
          ))}
        </Box>

        {/* Below the list: the year being lived is what the page is for,
            and the others are somewhere to go from it. */}
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          {t('resolutions.years')}
        </Typography>
        <Box
          role="group"
          aria-label={t('resolutions.years')}
          sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 3 }}
        >
          {scores.map(([each, score]) => (
            <Chip
              key={each}
              icon={
                score.total > 0 && score.kept === score.total ? <EmojiEventsIcon /> : undefined
              }
              label={score.total > 0 ? `${each} · ${score.kept}/${score.total}` : each}
              color={each === year ? 'primary' : 'default'}
              variant={each === year ? 'filled' : 'outlined'}
              aria-pressed={each === year}
              onClick={() => openYear(each)}
            />
          ))}
          {/* Years lived before this page was: they can be written down
              after the fact, one step further back at a time. */}
          {earlier >= 2000 && (
            <Chip
              icon={<AddIcon />}
              label={earlier}
              variant="outlined"
              title={t('resolutions.earlier', { year: earlier })}
              onClick={() => openYear(earlier)}
              sx={{ borderStyle: 'dashed', color: 'text.secondary' }}
            />
          )}
        </Box>

        {settingRow && (
          <ProgressDialog
            resolution={settingRow.resolution}
            marks={settingRow.marks}
            sum={settingRow.standing.sum}
            busy={busy}
            onSave={(total, target) => void setProgress(settingRow, total, target)}
            onClose={() => setSetting(null)}
          />
        )}

        {editing && (
          <ResolutionDialog
            heading={t(editing.resolution ? 'resolutions.editTitle' : 'resolutions.addTitle', {
              year,
            })}
            initial={editing.initial}
            known={categoriesOf(resolutions)}
            onSave={(input) => void save(input)}
            onClose={() => setEditing(null)}
            onDelete={editing.resolution ? () => setDeleting(editing.resolution) : undefined}
          />
        )}

        <Dialog open={deleting !== null} onClose={() => setDeleting(null)}>
          <DialogTitle>{t('resolutions.deleteTitle')}</DialogTitle>
          <DialogContent>
            <DialogContentText>
              {t('resolutions.deleteBody', { title: deleting?.title ?? '' })}
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleting(null)}>{t('resolutions.cancel')}</Button>
            <Button
              color="error"
              disabled={busy}
              onClick={() => deleting && void remove(deleting)}
            >
              {t('resolutions.delete')}
            </Button>
          </DialogActions>
        </Dialog>

        <Snackbar
          open={cheer !== null}
          autoHideDuration={5000}
          onClose={(_event, reason) => {
            if (reason !== 'clickaway') setCheer(null)
          }}
        >
          <Alert severity="success" variant="filled" icon={<EmojiEventsIcon fontSize="inherit" />}>
            {cheer}
          </Alert>
        </Snackbar>

        <Footer />
      </Paper>
    </Container>
  )
}
