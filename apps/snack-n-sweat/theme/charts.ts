// Chart tokens, as Save n Spend's theme/charts.ts, in this app's hues. Marks only; values and
// labels stay in ink.

// The weight chart: entries as dots, the 7-entry average as the line, the target as a rule.
export const chartEntryColor = '#FFB27A'
export const chartValueColor = '#FF8A5B'
export const chartTargetColor = '#34E0A1'
export const chartScrubLine = 'rgba(255,240,230,0.25)'
export const chartGrid = 'rgba(255,220,200,0.08)'

// One tooltip for every chart.
export const chartTooltip = {
  width: 164,
  radius: 12,
  plate: '#33241A',
  border: 'rgba(255,220,200,0.14)',
  paddingH: 10,
  paddingV: 6,
  dot: 8,
} as const

// One legend: a 9 pt mark for dots and bars, a 14×3 line for lines and rules.
export const chartLegend = {
  mark: 9,
  markRadius: 3,
  lineW: 14,
  lineH: 3,
  labelGap: 6,
  itemGap: 16,
} as const
