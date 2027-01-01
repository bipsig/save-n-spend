// Gradient definitions for LinearGradient (expo-linear-gradient).
// Vivid on the dark ground — these are the "colored glass" hero surfaces.
// Each value is the array of stop colors passed to <LinearGradient colors={...} />.

import { colors, type ColorToken } from './colors'

export const gradients = {
  brand: ['#8B7BFF', '#6D5CF6'],  // violet — pill buttons, CTAs, FAB, month summary
  health: ['#2FE08A', '#12B981'], // green — Finance Health Score banner
  danger: ['#FF9AA0', '#F5525C'], // red — destructive confirm CTA (Delete)
} as const

export type GradientToken = keyof typeof gradients

// Category / icon chip gradients (spec .g-blue … .g-red).
// A chip is a vivid 150° gradient with a DEEP ink glyph and a glow shadow in
// the chip's own hue. Keyed by tint name; `chipTintFor` maps the semantic
// color tokens the data layer already uses (category.color / goal.color).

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

// Deep ink for the glyph sitting on each gradient (spec: color:#04140d etc.)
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

// Glow shadow color per tint (spec: box-shadow 0 5px 15px rgba(...,.4))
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

// Progress-bar fills (spec .track > i gradients) — same hues, bar-tuned stops.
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

// Semantic color token → chip tint. The mock data colors goals/categories with
// role tokens (success/info/…); the chips render them as the spec gradients.
const TINT_BY_TOKEN: Partial<Record<ColorToken, ChipTint>> = {
  success: 'green',
  danger: 'red',
  info: 'blue',
  warning: 'amber',
  accent: 'violet',
  primary: 'violet',
  teal: 'teal',
  pink: 'pink',
  lime: 'lime',
  orange: 'orange',
  indigo: 'indigo',
}

export const chipTintFor = (token?: string): ChipTint =>
  TINT_BY_TOKEN[(token ?? '') as ColorToken] ?? 'violet'

// Chip tint → the colour token text in that hue uses.
const TOKEN_BY_TINT: Record<ChipTint, ColorToken> = {
  blue: 'info', green: 'success', violet: 'accent', amber: 'warning', red: 'danger',
  teal: 'teal', pink: 'pink', lime: 'lime', orange: 'orange', indigo: 'indigo',
}

/**
 * A stored goal or category colour as a text colour token. The API keeps any string, and a tint
 * name such as "green" is not a colour token: as text it drew in the default black on the dark
 * card, while the chip (which takes tints) showed green. Anything unknown reads as the chip's
 * own fallback, violet (the accent token, as before).
 */
export const textToneFor = (stored: string | undefined): ColorToken => {
  if (stored && Object.prototype.hasOwnProperty.call(colors, stored)) return stored as ColorToken
  if (stored && Object.prototype.hasOwnProperty.call(TOKEN_BY_TINT, stored)) return TOKEN_BY_TINT[stored as ChipTint]
  return 'accent'
}

// A trip card's band, by the colour key stored on the trip.
export const tripGradients: Record<string, [string, string]> = {
  teal: ["#14b8a6", "#6d5cf6"],
  sunset: ["#f59e0b", "#e24a55"],
  ocean: ["#3b82f6", "#7b68ee"],
  forest: ["#10b981", "#3b82f6"],
  rose: ["#ec4899", "#8b5cf6"],
  sand: ["#eab308", "#f97316"],
};
