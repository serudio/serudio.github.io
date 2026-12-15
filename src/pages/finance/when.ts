import { formatTimestamp } from '../../lib/formatDate.ts'

const DAY_MS = 24 * 60 * 60 * 1000

function formatTime(date: Date, locale: string): string {
  return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
}

/** "15-Dec-26 07:00", with "3 days ago" added once it is not recent. */
export function formatMoment(value: string, now: Date, locale: string): string {
  const date = new Date(value)
  const moment = `${formatTimestamp(value, locale)} ${formatTime(date, locale)}`

  const days = Math.floor((now.getTime() - date.getTime()) / DAY_MS)
  if (days < 1) return moment
  return `${moment} (${new Intl.RelativeTimeFormat(locale).format(-days, 'day')})`
}

/**
 * The short form for a row: "07:05" for today, "3 days ago" otherwise.
 * An old figure has to look old at a glance, which a bare date does not.
 */
export function formatAge(value: string, now: Date, locale: string): string {
  const date = new Date(value)
  const midnight = (moment: Date) => new Date(moment).setHours(0, 0, 0, 0)
  // Rounded, because a day the clocks change is not 24 hours long.
  const days = Math.round((midnight(now) - midnight(date)) / DAY_MS)
  return days < 1
    ? formatTime(date, locale)
    : new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-days, 'day')
}
