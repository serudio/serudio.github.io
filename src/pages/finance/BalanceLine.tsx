import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import { useTheme } from '@mui/material/styles'
import { formatDateOnly } from '../../lib/formatDate'
import { segments, type DayAmount } from '../../lib/finance/history'
import { formatMoney } from './money'

const HEIGHT = 160
/** Taller where it is wide, or the line would look flat. */
const WIDE_HEIGHT = 240
const WIDE = 600
/** Room for the markers, which would otherwise be cut off at the edges. */
const INSET = 8

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000

/**
 * The balance over time, one point per saved day.
 *
 * Placed by date rather than by index, so days with no figure leave a
 * visible gap. The vertical scale fits the data instead of starting at
 * zero: the question here is which way it is moving, and the two
 * figures at the side say how much room that takes up.
 */
export default function BalanceLine({
  snapshots,
  currency,
  locale,
}: {
  /** Oldest first, at least one. */
  snapshots: DayAmount[]
  currency: string
  locale: string
}) {
  const { t } = useTranslation()
  const { palette } = useTheme()
  const frame = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const height = width < WIDE ? HEIGHT : WIDE_HEIGHT

  // Drawn at its real size rather than scaled from a viewBox, which
  // would stretch the line's weight along with the page.
  useEffect(() => {
    const element = frame.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const first = snapshots[0]
  const last = snapshots[snapshots.length - 1]
  const amounts = snapshots.map((snapshot) => snapshot.amount)
  const low = Math.min(...amounts)
  const high = Math.max(...amounts)

  const firstDay = dayNumber(first.day)
  const span = dayNumber(last.day) - firstDay
  const x = (snapshot: DayAmount) =>
    span === 0
      ? width / 2
      : INSET + ((dayNumber(snapshot.day) - firstDay) / span) * (width - INSET * 2)
  const y = (snapshot: DayAmount) =>
    high === low
      ? height / 2
      : INSET + ((high - snapshot.amount) / (high - low)) * (height - INSET * 2)

  const money = (amount: number) =>
    formatMoney(amount, currency, locale, { maximumFractionDigits: 0 })
  // The range can shrink under a point that was picked in a longer one.
  const shown = picked === null ? null : snapshots[picked] ?? null

  function pick(event: PointerEvent<HTMLDivElement>) {
    const pointer = event.clientX - event.currentTarget.getBoundingClientRect().left
    let nearest = 0
    snapshots.forEach((snapshot, index) => {
      if (Math.abs(x(snapshot) - pointer) < Math.abs(x(snapshots[nearest]) - pointer)) {
        nearest = index
      }
    })
    setPicked(nearest)
  }

  function step(event: KeyboardEvent) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const move = event.key === 'ArrowLeft' ? -1 : 1
    const from = picked ?? snapshots.length - (move === 1 ? 2 : 0)
    setPicked(Math.min(snapshots.length - 1, Math.max(0, from + move)))
  }

  return (
    <Box>
      {/* One line that is always there, so picking a day moves nothing. */}
      <Box
        aria-live="polite"
        sx={{ display: 'flex', justifyContent: 'space-between', minHeight: 24 }}
      >
        <Typography variant="body2" color="text.secondary">
          {shown ? formatDateOnly(shown.day, locale) : ''}
        </Typography>
        <Typography variant="body2" sx={{ fontWeight: 700 }}>
          {shown ? money(shown.amount) : ''}
        </Typography>
      </Box>

      <Box
        ref={frame}
        tabIndex={0}
        role="img"
        aria-label={t('finance.chartSummary', {
          from: formatDateOnly(first.day, locale),
          to: formatDateOnly(last.day, locale),
          start: money(first.amount),
          end: money(last.amount),
          low: money(low),
          high: money(high),
        })}
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setPicked(null)}
        onBlur={() => setPicked(null)}
        onKeyDown={step}
        sx={{
          height,
          // A sideways drag reads the chart; an upright one still scrolls.
          touchAction: 'pan-y',
          borderRadius: 1,
          '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
        }}
      >
        {width > 0 && (
          <svg width={width} height={height} aria-hidden style={{ display: 'block' }}>
            {[INSET, height - INSET].map((line) => (
              <line key={line} x1={0} x2={width} y1={line} y2={line} stroke={palette.divider} />
            ))}
            {segments(snapshots).map((run) =>
              run.length === 1 ? (
                <circle
                  key={run[0].day}
                  cx={x(run[0])}
                  cy={y(run[0])}
                  r={3}
                  fill={palette.primary.main}
                />
              ) : (
                <polyline
                  key={run[0].day}
                  points={run.map((snapshot) => `${x(snapshot)},${y(snapshot)}`).join(' ')}
                  fill="none"
                  stroke={palette.primary.main}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ),
            )}
            {shown && (
              <>
                <line
                  x1={x(shown)}
                  x2={x(shown)}
                  y1={0}
                  y2={height}
                  stroke={palette.text.secondary}
                />
                <circle
                  cx={x(shown)}
                  cy={y(shown)}
                  r={5}
                  fill={palette.primary.main}
                  stroke={palette.background.paper}
                  strokeWidth={2}
                />
              </>
            )}
          </svg>
        )}
      </Box>

      <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.5 }}>
        <Typography variant="caption" color="text.secondary">
          {formatDateOnly(first.day, locale)}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {high === low ? money(low) : `${money(low)} – ${money(high)}`}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {formatDateOnly(last.day, locale)}
        </Typography>
      </Box>
    </Box>
  )
}
