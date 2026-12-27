// Stops for expo-linear-gradient. The same in Daylight and Night: they sit under white text.
export const gradients = {
  brand: ['#FF9A5A', '#F0603C'],   // CTAs, the FAB, selected chips and segments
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
