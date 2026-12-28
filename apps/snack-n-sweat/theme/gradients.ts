// Stops for expo-linear-gradient. They sit under white text.

import type { ColorToken } from './colors'

export const gradients = {
  brand: ['#FF9A5A', '#F0603C'],   // CTAs, the FAB, selected chips and segments
  health: ['#2FE08A', '#12B981'],  // positive confirm (Button `success`)
  danger: ['#FF9AA0', '#E5434E'],  // destructive confirm
} as const

export type GradientToken = keyof typeof gradients

/** The icon chip for each meal slot (mockup 02). */
export const slotGradients = {
  breakfast: ['#FFCE7E', '#F59A2D'],
  lunch: ['#FF9A5A', '#F0603C'],
  dinner: ['#B0A2FF', '#7C66FF'],
  snack: ['#F9A8D4', '#EC4899'],
} as const

// Icon chips, as in Save n Spend: a vivid gradient, a deep-ink glyph and a glow in the chip's
// own hue. `chipTintFor` maps the role tokens onto a tint.

export type ChipTint =
  | 'blue' | 'green' | 'violet' | 'amber' | 'red'
  | 'teal' | 'pink' | 'lime' | 'orange' | 'indigo'

export const chipGradients: Record<ChipTint, readonly [string, string]> = {
  blue: ['#7FB4FF', '#3E7EF0'],
  green: ['#4DFFB0', '#17C98B'],
  violet: ['#B0A2FF', '#7C66FF'],
  amber: ['#FFCE7E', '#F59A2D'],
  red: ['#FF9AA0', '#F5525C'],
  teal: ['#5EEAD4', '#14B8A6'],
  pink: ['#FDA4C5', '#EC4899'],
  lime: ['#D9F99D', '#84CC16'],
  orange: ['#FFB27A', '#FB7136'],
  indigo: ['#A5B4FC', '#5B6EF0'],
}

export const chipInk: Record<ChipTint, string> = {
  blue: '#08101F',
  green: '#04140D',
  violet: '#0D0824',
  amber: '#1D1103',
  red: '#1F0608',
  teal: '#04140F',
  pink: '#1F0611',
  lime: '#16210A',
  orange: '#1F0E03',
  indigo: '#0A0C24',
}

export const chipGlow: Record<ChipTint, string> = {
  blue: 'rgba(80,140,255,0.9)',
  green: 'rgba(23,201,139,0.9)',
  violet: 'rgba(124,102,255,0.9)',
  amber: 'rgba(245,154,45,0.9)',
  red: 'rgba(245,82,92,0.9)',
  teal: 'rgba(20,184,166,0.9)',
  pink: 'rgba(236,72,153,0.9)',
  lime: 'rgba(132,204,22,0.9)',
  orange: 'rgba(251,113,54,0.9)',
  indigo: 'rgba(91,110,240,0.9)',
}

/** Progress-bar fills: the chip hues, bar-tuned. */
export const barGradients: Record<ChipTint, readonly [string, string]> = {
  blue: ['#7FB4FF', '#3E7EF0'],
  green: ['#3AFFB0', '#19D08E'],
  violet: ['#B0A2FF', '#7C66FF'],
  amber: ['#FFCE7E', '#F59A2D'],
  red: ['#FF9AA0', '#F5525C'],
  teal: ['#5EEAD4', '#14B8A6'],
  pink: ['#FDA4C5', '#EC4899'],
  lime: ['#D9F99D', '#84CC16'],
  orange: ['#FFB27A', '#FB7136'],
  indigo: ['#A5B4FC', '#5B6EF0'],
}

/** Each meal slot's chip tint, for `Icon gradient`. */
export const slotTints: Record<keyof typeof slotGradients, ChipTint> = {
  breakfast: 'amber',
  lunch: 'orange',
  dinner: 'violet',
  snack: 'pink',
}

// The brand roles take orange here, where Save n Spend's take violet.
const TINT_BY_TOKEN: Partial<Record<ColorToken, ChipTint>> = {
  success: 'green',
  danger: 'red',
  warning: 'amber',
  primary: 'orange',
  accent: 'orange',
  brandDeep: 'orange',
}

export const chipTintFor = (token?: string): ChipTint =>
  TINT_BY_TOKEN[(token ?? '') as ColorToken] ?? 'orange'
