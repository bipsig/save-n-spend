import { colors, useColors, withAlpha } from './colors'
import { spacing, radius, touchTarget } from './spacing'
import { fontWeight, fontSize, caps } from './typography'
import { shadows } from './shadows'
import { chartEntryColor, chartValueColor, chartTargetColor, chartScrubLine, chartGrid, chartTooltip, chartLegend } from './charts'
import { gradients, slotGradients, chipGradients, chipInk, chipGlow, barGradients, chipTintFor, slotTints } from './gradients'

export const theme = {
  colors,
  spacing,
  radius,
  fontWeight,
  fontSize,
  shadows,
  gradients,
} as const

export { colors, useColors, withAlpha, spacing, radius, touchTarget, fontWeight, fontSize, caps, shadows, gradients, slotGradients, chipGradients, chipInk, chipGlow, barGradients, chipTintFor, slotTints }
export { chartEntryColor, chartValueColor, chartTargetColor, chartScrubLine, chartGrid, chartTooltip, chartLegend }

export type { ColorToken, Palette } from './colors'
export type { SpacingToken, RadiusToken } from './spacing'
export type { FontWeightToken, FontSizeToken, CapsSize } from './typography'
export type { ShadowToken } from './shadows'
export type { GradientToken, ChipTint } from './gradients'
