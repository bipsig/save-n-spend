import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg'
import type { WeightMilestones } from '@snack-n-sweat/types'
import { AppText } from '@/components/ui/AppText'
import ChartLegend from '@/components/ui/ChartLegend'
import ChartTooltip from '@/components/ui/ChartTooltip'
import { healthText } from '@/lib/format/health'
import { ringMarks } from '@/lib/progress/milestones'
import { movingAverage, nearestIndex, weightScale, xPositions, type Entry } from '@/lib/progress/weightTrend'
import { dayHeading } from '@/lib/today'
import { useScrubTick } from '@/lib/useScrubTick'
import { chartEntryColor, chartGrid, chartScrubLine, chartTargetColor, chartValueColor, colors, radius, spacing } from '@/theme'

const AXIS_W = 40
const PAD_L = 8
const PAD_T = 12
const PAD_B = 8
const TIP_H = 58

type Props = {
  items: Entry[]
  targetG: number | null
  masked: boolean
  /** The entry being touched; owned by the screen so a tap elsewhere or a new range closes it. */
  activeIndex: number | null
  onScrub: (i: number | null) => void
  /** Read by VoiceOver in place of the drawing. */
  summary: string
  /** SNW-72: a ring on the average line on each day a quarter of the way was reached. */
  milestones?: WeightMilestones
  height?: number
}

// The weight trend (mockup 07): entries as dots, the 7-entry average as the line, the target as
// a dashed rule and the latest value as a tag on the right edge. In privacy mode the ticks, tag
// and tooltip are masked and the line keeps its shape. Tokens, tooltip and legend are Save n
// Spend's chart pieces.
export default function WeightChart({ items, targetG, masked, activeIndex, onScrub, summary, milestones, height = 180 }: Props) {
  const [w, setW] = useState(0)
  const tick = useScrubTick(activeIndex, onScrub)
  const values = items.map((e) => e.weightG)
  const avg = movingAverage(values)
  const { lo, hi, ticks } = weightScale([...values, ...avg], targetG)
  const plotW = Math.max(0, w - AXIS_W - PAD_L * 2)
  const xs = xPositions(items, PAD_L, plotW)
  const y = (g: number) => PAD_T + (1 - (g - lo) / (hi - lo)) * (height - PAD_T - PAD_B)
  const open = activeIndex !== null && activeIndex < items.length
  const sel = open ? (activeIndex as number) : items.length - 1
  const line = avg.map((g, i) => `${i ? 'L' : 'M'} ${xs[i]},${y(g)}`).join(' ')
  const area = items.length > 1 ? `${line} L ${xs[xs.length - 1]},${height} L ${xs[0]},${height} Z` : ''
  const last = items.length - 1
  const kg = (g: number) => healthText(g, 'weight', masked)
  const pick = (x: number) => tick(nearestIndex(xs, x))
  // On the line as drawn; they stay with privacy mode on, as the line's shape already shows.
  const rings = ringMarks(items, milestones)

  return (
    <View style={styles.block}>
      <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessible accessibilityLabel={summary}>
        {w > 0 && items.length > 0 && (
          <>
            <Svg width={w} height={height}>
              <Defs>
                <LinearGradient id="weightArea" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={chartValueColor} stopOpacity={0.28} />
                  <Stop offset="1" stopColor={chartValueColor} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              {ticks.map((t) => <Line key={t} x1={0} x2={w - AXIS_W} y1={y(t)} y2={y(t)} stroke={chartGrid} strokeWidth={1} />)}
              {targetG !== null && <Line x1={0} x2={w - AXIS_W} y1={y(targetG)} y2={y(targetG)} stroke={chartTargetColor} strokeWidth={1.5} strokeDasharray="5 4" />}
              {items.length > 1 && <Path d={area} fill="url(#weightArea)" />}
              {/* A wide faint stroke under the line is its glow. */}
              {items.length > 1 && <Path d={line} stroke={chartValueColor} strokeOpacity={0.25} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
              {items.length > 1 && <Path d={line} stroke={chartValueColor} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
              {open && <Line x1={xs[sel]} x2={xs[sel]} y1={0} y2={height} stroke={chartScrubLine} strokeDasharray="2 3" />}
              {items.map((e, i) => (
                <Circle key={e.day} cx={xs[i]} cy={y(e.weightG)} r={open && i === sel ? 5 : 3} fill={chartEntryColor} fillOpacity={open && i === sel ? 1 : 0.7} />
              ))}
              {rings.map((r) => <Circle key={r.quarter} cx={xs[r.index]} cy={y(avg[r.index])} r={6} fill={colors.bg} stroke={chartTargetColor} strokeWidth={2} />)}
              {!open && <Circle cx={xs[last]} cy={y(values[last])} r={5} fill={colors.bg} stroke={chartValueColor} strokeWidth={2} />}
            </Svg>
            {rings.map((r) => (
              <View key={r.quarter} pointerEvents="none" style={[styles.ringMark, { left: xs[r.index] - 10, top: y(avg[r.index]) - 26 }]}>
                <AppText size="xs" weight="black" color="success" maxFontSizeMultiplier={1.4}>{r.mark}</AppText>
              </View>
            ))}
            {ticks.map((t) => (
              <View key={t} pointerEvents="none" style={[styles.tick, { top: y(t) - 8, left: w - AXIS_W + 4 }]}>
                <AppText size="xs" color="inkDim" numberOfLines={1}>{masked ? '••' : String(t / 1000)}</AppText>
              </View>
            ))}
            <View pointerEvents="none" style={[styles.tag, { top: y(values[values.length - 1]) - 10 }]}>
              <AppText size="xs" weight="black" color="onBrand" numberOfLines={1}>{kg(values[values.length - 1])}</AppText>
            </View>
            {open && (
              <ChartTooltip
                x={xs[sel]}
                chartWidth={w}
                rightInset={AXIS_W}
                top={y(items[sel].weightG) >= TIP_H + 6 ? y(items[sel].weightG) - TIP_H - 6 : y(items[sel].weightG) + 12}
                title={dayHeading(items[sel].day)}
                lines={[{ value: kg(items[sel].weightG) }, { label: 'Average', value: kg(avg[sel]), tone: 'primary' }]}
              />
            )}
            <View
              style={StyleSheet.absoluteFill}
              onStartShouldSetResponder={() => true}
              onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
              onResponderMove={(e) => pick(e.nativeEvent.locationX)}
              onResponderTerminationRequest={() => true}
            />
          </>
        )}
      </View>
      <ChartLegend
        items={[
          { label: 'Entries', color: chartEntryColor, mark: 'dot' },
          { label: '7-entry average', color: chartValueColor, mark: 'line' },
          ...(targetG !== null ? [{ label: 'Target', color: chartTargetColor, mark: 'dashed' as const }] : []),
          ...(rings.length > 0 ? [{ label: 'Way to target', color: chartTargetColor, mark: 'ring' as const }] : []),
        ]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  tick: { position: 'absolute', width: AXIS_W - 4 },
  ringMark: { position: 'absolute', width: 20, alignItems: 'center' },
  tag: { position: 'absolute', right: 0, borderRadius: radius.full, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: colors.brandDeep },
})
