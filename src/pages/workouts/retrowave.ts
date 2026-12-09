import { useMemo } from 'react'
import { useTheme, type PaletteOptions, type Theme } from '@mui/material/styles'
import { createAppTheme, type ThemeMode } from '../../theme'

/**
 * Retrowave, for the training log only.
 *
 * Magenta, cyan and violet: a grid of reps is the one page here that
 * is nothing but numbers, and numbers take a loud palette better than
 * prose does.
 *
 * Two of them, because the page follows the site's light and dark the
 * way the rest of it does. The dark set is the look as it is meant —
 * a lit sign at night. The light set is the same three hues weighted
 * for a bright ground, which is the only honest way to do it: neon is
 * light, and a neon put on white has to be read as ink instead, so
 * every hue drops far enough to be legible against paper rather than
 * glowing on it. The same re-weighting the brand palette does in
 * src/theme.ts, for the same reason.
 */
const RETROWAVE: Record<ThemeMode, PaletteOptions> = {
  dark: {
    primary: { main: '#ff2d95' },
    secondary: { main: '#00e5ff' },
    info: { main: '#b06cff' },
    success: { main: '#2bff88' },
    warning: { main: '#ffb347' },
    error: { main: '#ff4f6e' },
    background: { default: '#140b2b', paper: '#1b1140' },
    text: { primary: '#f6ecff', secondary: '#a992c9' },
    divider: '#3a2a66',
  },
  light: {
    primary: { main: '#d1006f' },
    secondary: { main: '#0092ad' },
    info: { main: '#7b3fe4' },
    success: { main: '#0b9e52' },
    warning: { main: '#c2690a' },
    error: { main: '#d81e46' },
    // Not white: a wash of the magenta, so the ground belongs to the
    // same palette as the ink standing on it.
    background: { default: '#fdf2f9', paper: '#fffafd' },
    text: { primary: '#2b0a3d', secondary: '#6b4f80' },
    divider: '#f0d3e6',
  },
}

/**
 * The theme to wrap the workouts page in, in the site's own mode.
 *
 * Read with useTheme, so this hook has to be called above the nested
 * provider it feeds — from inside it, it would read its own answer
 * back and the mode would never change again.
 */
export function useRetrowaveTheme(): Theme {
  const mode = useTheme().palette.mode === 'dark' ? 'dark' : 'light'
  return useMemo(() => createAppTheme(mode, RETROWAVE[mode]), [mode])
}
