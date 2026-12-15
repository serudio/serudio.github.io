import Box from '@mui/material/Box'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'

export interface Bar {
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
export default function MiniBars({ title, bars }: { title: string; bars: Bar[] }) {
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
