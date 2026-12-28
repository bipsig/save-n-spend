// Stops for expo-linear-gradient. The same in Daylight and Night: they sit under white text.
export const gradients = {
  brand: ['#FF9A5A', '#F0603C'],   // CTAs, the FAB, selected chips and segments
  danger: ['#FF9AA0', '#E5434E'],  // destructive confirm
} as const

export type GradientToken = keyof typeof gradients
