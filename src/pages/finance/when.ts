import { formatTimestamp } from '../../lib/formatDate'

const DAY_MS = 24 * 60 * 60 * 1000

/** "15-Dec-26 07:00", with "3 days ago" added once it is not recent. */
export function formatMoment(value: string, now: Date, locale: string): string {
  const date = new Date(value)
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })
  const moment = `${formatTimestamp(value, locale)} ${time}`

  const days = Math.floor((now.getTime() - date.getTime()) / DAY_MS)
  if (days < 1) return moment
  return `${moment} (${new Intl.RelativeTimeFormat(locale).format(-days, 'day')})`
}
