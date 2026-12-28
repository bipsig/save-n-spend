import type { TextStyle } from 'react-native';

// System font, as Save n Spend uses. Hierarchy is carried by weight:
// 800 titles and figures · 700 names · 600 meta · 400 body.
export const fontWeight = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  black: '800',
} as const satisfies Record<string, TextStyle['fontWeight']>;

// The design system's scale in device points.
export const fontSize = {
  xs: 13,
  sm: 15,
  md: 18,
  lg: 21,
  xl: 30,
  '2xl': 33,
} as const;

// The small uppercase caption. One tracking per size.
export const caps = {
  md: { fontSize: fontSize.xs, letterSpacing: 1.3 },
  sm: { fontSize: 11.5, letterSpacing: 1 },
} as const;

export type FontWeightToken = keyof typeof fontWeight;
export type FontSizeToken = keyof typeof fontSize;
export type CapsSize = keyof typeof caps;
