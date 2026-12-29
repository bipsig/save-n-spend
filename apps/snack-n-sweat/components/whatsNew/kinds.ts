import type { NoteKind } from '@/data/releaseNotes'
import type { IconName } from '@/lib/icons'
import type { ChipTint } from '@/theme'

// Each kind's caption, and the chip for a note with no glyph of its own.
export const KIND_LOOK: Record<NoteKind, { label: string; icon: IconName; tint: ChipTint }> = {
  new: { label: 'New', icon: 'sparkles', tint: 'pink' },
  improved: { label: 'Improved', icon: 'improved', tint: 'blue' },
  fixed: { label: 'Fixed', icon: 'fixed', tint: 'green' },
}

// A note's own glyph in its own tint, so a page of notes isn't one colour.
export const ICON_TINT: Partial<Record<IconName, ChipTint>> = {
  warning: 'red', help: 'teal', privacy: 'violet', meal: 'orange', food: 'orange', workout: 'amber',
  weight: 'blue', goals: 'orange', export: 'teal', more: 'indigo',
}
