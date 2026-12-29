// Snack n Sweat's palette, named by role. Dark only, like Save n Spend: a warm charcoal ground
// with coral and amber, its own identity next to Save n Spend's Midnight Glass.

export const colors = {
  ink: '#FBEFE6',
  inkSecondary: '#E9D6C8',
  inkDim: 'rgba(251,239,230,0.60)',
  gray700: '#CDB8A9',
  gray500: '#9C8576',
  line: 'rgba(255,220,200,0.10)',
  lineSoft: 'rgba(255,220,200,0.06)',

  gray400: '#7D695B',
  bg: '#1C130E',
  bgDeep: '#140D09',
  card: '#271B14',
  sheet: '#2C1F17',
  surface: '#FFFFFF',
  surface2: 'rgba(255,220,200,0.06)',
  fieldBorder: 'rgba(255,220,200,0.14)',
  track: 'rgba(255,220,200,0.10)',
  tabBar: 'rgba(23,15,11,0.96)',
  scrim: '#080503',

  // Save n Spend's roles in this palette: glass cards, gradient plates, the ambient glow.
  glass: 'rgba(255,220,200,0.10)',
  glassBorder: 'rgba(255,220,200,0.14)',
  onGradientDim: 'rgba(255,255,255,0.72)',
  sheetTop: '#33241A',
  sheetBottom: '#1F160F',
  stripBg: '#2A1D15',
  toastTop: '#36271D',
  toastBottom: '#22180F',
  glowDeep: '#E2502E',
  glowAccent: '#F59A2D',

  primary: '#FF8A5B',
  primarySoft: 'rgba(255,138,91,0.16)',
  primaryInk: '#7A2A12',
  accent: '#F0603C',
  accentLight: '#FF9A5A',
  accentSoft: 'rgba(255,138,91,0.18)',
  onBrand: '#FFFFFF',
  brandLight: '#FF9A5A',
  brandDeep: '#F0603C',
  glow: '#F0603C',

  success: '#34E0A1',
  successSoft: 'rgba(52,224,161,0.16)',
  successDeep: '#12B981',
  danger: '#FF6B74',
  dangerSoft: 'rgba(255,107,116,0.16)',
  dangerDeep: '#F5525C',
  warning: '#FFB15C',
  warningSoft: 'rgba(255,177,92,0.16)',
  // Report badges and kind chips (SNW-49): Looking at it, and an idea.
  info: '#7FB4FF',
  infoSoft: 'rgba(127,180,255,0.16)',
  violet: '#B0A2FF',
  violetSoft: 'rgba(176,162,255,0.16)',
} as const

export type ColorToken = keyof typeof colors
export type Palette = Record<ColorToken, string>

/**
 * The palette. shortcut: kept as a hook so the screens that call it didn't change with the
 * dark-only ruling; Save n Spend's screens import `colors` directly, switch these when folding.
 */
export const useColors = (): Palette => colors

/** A colour at an alpha: `withAlpha(c.primary, 0.55)`. Takes `#RRGGBB`. */
export const withAlpha = (hex: string, alpha: number): string => {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};
