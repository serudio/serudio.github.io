import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import { formatMoney } from './money'

/** A line's total: dollars, with the same in hryvnias smaller beneath. */
export default function RowTotal({
  usd,
  uah,
  locale,
}: {
  /** Undefined when there is nothing to show yet. */
  usd: number | undefined
  /** Null when there is no rate to work it out with. */
  uah: number | null
  locale: string
}) {
  const whole = { maximumFractionDigits: 0 }
  return (
    <Box sx={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
      <Typography sx={{ fontWeight: 700 }}>
        {usd === undefined ? '—' : formatMoney(usd, 'USD', locale, whole)}
      </Typography>
      {usd !== undefined && uah !== null && (
        <Typography variant="caption" color="text.secondary" component="div">
          {formatMoney(uah, 'UAH', locale, whole)}
        </Typography>
      )}
    </Box>
  )
}
