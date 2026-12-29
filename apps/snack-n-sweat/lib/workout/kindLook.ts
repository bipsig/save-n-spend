import type { WorkoutKind } from '@snack-n-sweat/types'
import type { IconName } from '@/lib/icons'
import type { ChipTint } from '@/theme'

/** Each workout kind's glyph and chip tint, on its tile and its row. */
export const KIND_LOOK: Record<WorkoutKind, { icon: IconName; tint: ChipTint }> = {
  walk: { icon: 'walk', tint: 'green' },
  run: { icon: 'run', tint: 'orange' },
  cycle: { icon: 'cycle', tint: 'blue' },
  gym: { icon: 'workout', tint: 'violet' },
  yoga: { icon: 'yoga', tint: 'pink' },
  swim: { icon: 'swim', tint: 'teal' },
  sport: { icon: 'sport', tint: 'lime' },
  other: { icon: 'more', tint: 'amber' },
}
