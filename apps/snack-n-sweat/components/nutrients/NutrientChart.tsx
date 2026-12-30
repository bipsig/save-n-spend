import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Defs, Line, Path, Pattern, Rect } from 'react-native-svg'
import type { NutrientKey } from '@snack-n-sweat/types'
import { AppText } from '@/components/ui/AppText'
import ChartLegend from '@/components/ui/ChartLegend'
import ChartTooltip from '@/components/ui/ChartTooltip'
import { dayMonth } from '@/lib/days'
import { axisStart, chartDayText, chartDayTitle, ruleLabel, type ChartDay } from '@/lib/nutrients/average'
import { nearestIndex } from '@/lib/progress/weightTrend'
import { useScrubTick } from '@/lib/useScrubTick'
import { chartGrid, chartScrubLine, chartTargetColor, chartValueColor, colors, spacing } from '@/theme'

const PAD_T = 18
const PAD_B = 4
const TIP_H = 46
const STUB = 4
const AVERAGE_COLOR = 'rgba(251,239,230,0.45)'

type Props = {
  days: ChartDay[]
  nutrient: NutrientKey
  target: number | undefined
  /** Drawn as a rule: the average over the tracked days, null when none counts. */
  average: number | null
  masked: boolean
  /** The touched day; owned by the screen so a tap elsewhere or a new range closes it. */
  activeIndex: number | null
  onScrub: (i: number | null) => void
  /** Read by VoiceOver in place of the drawing. */
  summary: string
  height?: number
  /** Progress's small chart leaves the legend to the nutrient's page. */
  legend?: boolean
}

// A nutrient a day (SNW-67 design 9.3, mockup trend.html): a bar a day, the target as a dashed
// rule, the average as a solid one. A day partly tracked is an outlined bar ("at least"), a day
// with meals but none tracked a short hatched stub, a day with no meal an empty slot: nothing
// reads as 0. In privacy mode the shape stays, the labels are masked and no tooltip opens (as
// the weight chart). One colour above and below the target: no colour means good or bad.
export default function NutrientChart({ days, nutrient, target, average, masked, activeIndex, onScrub, summary, height = 170, legend = true }: Props) {
  const [w, setW] = useState(0)
  const tick = useScrubTick(activeIndex, onScrub)
  const top = Math.max(1, ...days.map((d) => d.value), target ?? 0, average ?? 0) * 1.08
  const plotH = height - PAD_T - PAD_B
  const y = (v: number) => PAD_T + (1 - v / top) * plotH
  const slot = days.length ? w / days.length : 0
  const barW = Math.max(1, slot * 0.68)
  const xs = days.map((_, i) => (i + 0.5) * slot)
  const open = !masked && activeIndex !== null && activeIndex < days.length
  const sel = open ? (activeIndex as number) : -1
  const pick = (x: number) => tick(nearestIndex(xs, x))
  const base = height - PAD_B
  const shown = days.filter((d) => d.kind !== 'none')
  const kinds = new Set(shown.map((d) => d.kind))
  // The two labels sit on the far sides of their rules, so close rules never stack them.
  const averageAbove = target !== undefined && average !== null && average > target

  return (
    <View style={styles.block}>
      <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessible accessibilityLabel={summary}>
        {w > 0 && days.length > 0 && (
          <>
            <Svg width={w} height={height}>
              <Defs>
                <Pattern id="untracked" patternUnits="userSpaceOnUse" width={4} height={4}>
                  <Path d="M0,4 L4,0" stroke={colors.inkDim} strokeWidth={1} />
                </Pattern>
              </Defs>
              <Line x1={0} x2={w} y1={base} y2={base} stroke={chartGrid} strokeWidth={1} />
              {days.map((d, i) => {
                const x = xs[i] - barW / 2
                const dim = open && i !== sel ? 0.45 : 1
                if (d.kind === 'none') return null
                if (d.kind === 'untracked') return <Rect key={d.day} x={x} y={base - STUB} width={barW} height={STUB} fill="url(#untracked)" opacity={dim} />
                const h = Math.max(2, base - y(d.value))
                return d.kind === 'tracked'
                  ? <Rect key={d.day} x={x} y={base - h} width={barW} height={h} rx={Math.min(2, barW / 2)} fill={chartValueColor} opacity={dim} />
                  : <Rect key={d.day} x={x + 0.75} y={base - h + 0.75} width={Math.max(0.5, barW - 1.5)} height={Math.max(0.5, h - 1.5)} rx={Math.min(2, barW / 2)} fill="none" stroke={chartValueColor} strokeWidth={1.5} opacity={dim} />
              })}
              {target !== undefined && <Line x1={0} x2={w} y1={y(target)} y2={y(target)} stroke={chartTargetColor} strokeWidth={1.5} strokeDasharray="5 4" />}
              {average !== null && <Line x1={0} x2={w} y1={y(average)} y2={y(average)} stroke={AVERAGE_COLOR} strokeWidth={1} />}
              {open && <Line x1={xs[sel]} x2={xs[sel]} y1={0} y2={base} stroke={chartScrubLine} strokeDasharray="2 3" />}
            </Svg>
            {target !== undefined && (
              <View pointerEvents="none" style={[styles.rule, { top: averageAbove ? y(target) + 2 : y(target) - 18 }]}>
                <AppText size="xs" weight="bold" color="inkDim" numberOfLines={1} maxFontSizeMultiplier={1.4}>{ruleLabel('Target', target, nutrient, masked)}</AppText>
              </View>
            )}
            {average !== null && (
              <View pointerEvents="none" style={[styles.rule, { top: averageAbove ? y(average) - 18 : y(average) + 2 }]}>
                <AppText size="xs" weight="bold" color="inkDim" numberOfLines={1} maxFontSizeMultiplier={1.4}>{ruleLabel('Average', average, nutrient, masked)}</AppText>
              </View>
            )}
            {open && (
              <ChartTooltip
                x={xs[sel]}
                chartWidth={w}
                top={y(days[sel].value) >= TIP_H + 6 ? Math.max(0, y(days[sel].value) - TIP_H - 6) : 0}
                title={chartDayTitle(days[sel])}
                lines={[{ value: chartDayText(days[sel], nutrient, masked) }]}
              />
            )}
            {!masked && (
              <View
                style={StyleSheet.absoluteFill}
                onStartShouldSetResponder={() => true}
                onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
                onResponderMove={(e) => pick(e.nativeEvent.locationX)}
                onResponderTerminationRequest={() => true}
              />
            )}
          </>
        )}
      </View>
      <View style={styles.axis} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <AppText size="xs" color="inkDim" maxFontSizeMultiplier={1.4}>{days.length ? axisStart(days[0].day, days[days.length - 1].day) : ''}</AppText>
        {days.length > 2 && <AppText size="xs" color="inkDim" maxFontSizeMultiplier={1.4}>{dayMonth(days[Math.floor(days.length / 2)].day)}</AppText>}
        <AppText size="xs" color="inkDim" maxFontSizeMultiplier={1.4}>{days.length ? dayMonth(days[days.length - 1].day) : ''}</AppText>
      </View>
      {legend && (
        <ChartLegend
          items={[
            { label: 'Tracked', color: chartValueColor, mark: 'dot' },
            ...(kinds.has('partly') ? [{ label: 'Partly tracked (at least)', color: chartValueColor, mark: 'outline' as const }] : []),
            ...(kinds.has('untracked') ? [{ label: 'Not tracked', color: colors.inkDim, mark: 'stub' as const }] : []),
            ...(average !== null ? [{ label: 'Average', color: AVERAGE_COLOR, mark: 'line' as const }] : []),
            ...(target !== undefined ? [{ label: 'Your target', color: chartTargetColor, mark: 'dashed' as const }] : []),
          ]}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  rule: { position: 'absolute', right: 0, paddingHorizontal: 4, borderRadius: 4, backgroundColor: 'rgba(20,12,8,0.6)' },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -spacing.xs },
})
