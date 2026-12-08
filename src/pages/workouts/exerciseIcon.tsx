import type { SvgIconComponent } from '@mui/icons-material'
import { createSvgIcon } from '@mui/material/utils'
import AirlineSeatLegroomExtraIcon from '@mui/icons-material/AirlineSeatLegroomExtra'
import DirectionsBikeIcon from '@mui/icons-material/DirectionsBike'
import DirectionsRunIcon from '@mui/icons-material/DirectionsRun'
import DirectionsWalkIcon from '@mui/icons-material/DirectionsWalk'
import FitnessCenterIcon from '@mui/icons-material/FitnessCenter'
import PoolIcon from '@mui/icons-material/Pool'
import RowingIcon from '@mui/icons-material/Rowing'
import SelfImprovementIcon from '@mui/icons-material/SelfImprovement'
import SportsGymnasticsIcon from '@mui/icons-material/SportsGymnastics'
import SportsMartialArtsIcon from '@mui/icons-material/SportsMartialArts'

/**
 * Parallel bars: MUI's ViewStream, stood on end.
 *
 * Redrawn upright rather than turned with a transform, so it stays a
 * plain SvgIcon like every other mark here and needs nothing of
 * whatever it is rendered inside. The same two rounded rules the icon
 * ships, swapped axis for axis: heavier and taller than the Pause
 * glyph that briefly stood in for it, and not already spoken for.
 */
const ParallelBarsIcon = createSvgIcon(
  <>
    <rect x="5" y="3" width="6" height="18" rx="2" />
    <rect x="13" y="3" width="6" height="18" rx="2" />
  </>,
  'ParallelBars',
)

/**
 * A mark for an exercise, worked out from its name.
 *
 * Exercises are free text that the owner types, and nothing in the
 * database says what any of them is — so this guesses from words in
 * the name rather than from a column. That means two exercises can
 * share a mark, and one can be plain wrong for a name nothing here
 * anticipates. Both are fine: the name is still written beside it,
 * and the icon is there to make a row of chips scannable, not to
 * identify anything on its own.
 *
 * Ukrainian and English both, because the names are typed in whichever
 * the owner was thinking in. Matched as substrings, so one entry
 * covers a word's endings — "ніг" catches "ноги" and "для ніг" alike.
 *
 * First rule to match wins, so the order is the specific before the
 * general: "підтягування" has to reach the bar rule before the pull
 * rule reaches "тяга".
 */
const RULES: ReadonlyArray<readonly [readonly string[], SvgIconComponent]> = [
  [['bar', 'брус'], ParallelBarsIcon],
  [['pull', 'підтяг', 'турнік', 'dip'], SportsGymnasticsIcon],
  [['burpee', 'берпі', 'jump', 'стрибк'], SportsMartialArtsIcon],
  [['ab', 'прес', 'core', 'plank', 'планк', 'stretch', 'розтяж'], SelfImprovementIcon],
  [['calf', 'calve', 'литк'], DirectionsWalkIcon],
  [['leg', 'ніг', 'ног', 'squat', 'присід'], AirlineSeatLegroomExtraIcon],
  [['run', 'біг', 'cardio', 'кардіо'], DirectionsRunIcon],
  [['bike', 'велос'], DirectionsBikeIcon],
  [['swim', 'плав'], PoolIcon],
  [['row', 'тяг'], RowingIcon],
]

/** The icon to draw beside an exercise, never null — a dumbbell if nothing fits. */
export function exerciseIcon(name: string): SvgIconComponent {
  const text = name.toLowerCase()
  for (const [words, Icon] of RULES) {
    if (words.some((word) => text.includes(word))) return Icon
  }
  return FitnessCenterIcon
}
