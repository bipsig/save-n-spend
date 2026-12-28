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

  bg: '#1C130E',
  bgDeep: '#140D09',
  card: '#271B14',
  sheet: '#2C1F17',
  surface: '#FFFFFF',
  surface2: 'rgba(255,220,200,0.06)',
  fieldBorder: 'rgba(255,220,200,0.14)',
  track: 'rgba(255,220,200,0.10)',
  tabBar: 'rgba(23,15,11,0.96)',
  scrim: 'rgba(8,5,3,0.55)',

  primary: '#FF8A5B',
  primarySoft: 'rgba(255,138,91,0.16)',
  onBrand: '#FFFFFF',
  brandLight: '#FF9A5A',
  brandDeep: '#F0603C',
  glow: '#F0603C',

  success: '#34E0A1',
  successSoft: 'rgba(52,224,161,0.16)',
  danger: '#FF6B74',
  dangerSoft: 'rgba(255,107,116,0.16)',
  warning: '#FFB15C',
  warningSoft: 'rgba(255,177,92,0.16)',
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
