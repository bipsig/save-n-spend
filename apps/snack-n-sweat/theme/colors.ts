import { useColorScheme } from 'react-native'

// Snack n Sweat's palette, named by role. Daylight is the default; Night follows the phone.
// Both palettes carry the same tokens, so a screen never asks which one it is on.

const day = {
  ink: '#2B1B12',
  inkSecondary: '#4A3426',
  inkDim: 'rgba(43,27,18,0.60)',
  gray700: '#5C4436',
  gray500: '#8A7062',
  line: 'rgba(120,60,20,0.12)',
  lineSoft: 'rgba(120,60,20,0.07)',

  bg: '#FFF8F0',
  bgDeep: '#FFEFE3',
  card: '#FFFFFF',
  sheet: '#FFFFFF',
  surface: '#FFFFFF',
  surface2: 'rgba(120,60,20,0.05)',
  fieldBorder: 'rgba(120,60,20,0.16)',
  track: 'rgba(120,60,20,0.10)',
  tabBar: 'rgba(255,250,244,0.96)',
  scrim: 'rgba(43,27,18,0.28)',

  primary: '#C2410C',
  primarySoft: 'rgba(234,88,12,0.10)',
  onBrand: '#FFFFFF',
  brandLight: '#FF9A5A',
  brandDeep: '#F0603C',
  glow: '#F0603C',

  success: '#0E9F6E',
  successSoft: 'rgba(14,159,110,0.12)',
  danger: '#D93A45',
  dangerSoft: 'rgba(217,58,69,0.10)',
  warning: '#B86E00',
  warningSoft: 'rgba(184,110,0,0.12)',
} as const

export type ColorToken = keyof typeof day
export type Palette = Record<ColorToken, string>

const night: Palette = {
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
}

export const palettes: { day: Palette; night: Palette } = { day, night }

export type Scheme = keyof typeof palettes

export const schemeOf = (system: string | null | undefined): Scheme => (system === 'dark' ? 'night' : 'day')

/** The palette for the phone's current appearance. */
export const useColors = (): Palette => palettes[schemeOf(useColorScheme())]

/** A colour at an alpha: `withAlpha(c.primary, 0.55)`. Takes `#RRGGBB`. */
export const withAlpha = (hex: string, alpha: number): string => {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};
