import { useMemo } from 'react'
import type { PaletteOptions, Theme } from '@mui/material/styles'
import { createAppTheme } from '../../theme'

/**
 * Retrowave, for the training log only.
 *
 * Hot magenta, cyan and violet over a deep indigo ground: a grid of
 * reps is the one page here that is nothing but numbers, and numbers
 * take a loud palette better than prose does.
 *
 * Dark whichever mode the rest of the site is in. The look is a lit
 * sign at night and there is no honest light version of it — the same
 * hues on white are a highlighter, not a neon. So this is a dark card
 * inside a light site rather than a washed-out imitation.
 */
const RETROWAVE: PaletteOptions = {
  primary: { main: '#ff2d95' },
  secondary: { main: '#00e5ff' },
  info: { main: '#b06cff' },
  success: { main: '#2bff88' },
  warning: { main: '#ffb347' },
  error: { main: '#ff4f6e' },
  background: { default: '#140b2b', paper: '#1b1140' },
  text: { primary: '#f6ecff', secondary: '#a992c9' },
  divider: '#3a2a66',
}

/** The theme to wrap the workouts page in. Built once. */
export function useRetrowaveTheme(): Theme {
  return useMemo(() => createAppTheme('dark', RETROWAVE), [])
}
