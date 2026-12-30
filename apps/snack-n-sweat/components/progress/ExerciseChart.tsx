import { useState } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg'
import type { ExerciseMeasure } from '@snack-n-sweat/types'
import { AppText } from '@/components/ui/AppText'
import ChartTooltip from '@/components/ui/ChartTooltip'
import { addDays, dayCount, dayMonth } from '@/lib/days'
import { axisStart } from '@/lib/nutrients/average'
import { chartModel, pointText, type ExerciseMetric, type Point } from '@/lib/progress/exercises'
import { nearestIndex, xPositions } from '@/lib/progress/weightTrend'
import { shortDay } from '@/lib/workout/exercises'
import { useScrubTick } from '@/lib/useScrubTick'
import { chartGrid, chartScrubLine, chartValueColor, colors, spacing } from '@/theme'

// An axis label's width per character at the xs size, held at 1.4× like the labels.
const CHAR_W = 7.4
const TICK_SCALE = 1.4
const PAD_X = 8
const PAD_T = 12
const PAD_B = 6
const TIP_H = 46

type Props = {
  points: Point[]
  measure: ExerciseMeasure
  metric: ExerciseMetric
  masked: boolean
  /** The touched session; owned by the screen so a tap elsewhere, a new range or metric closes it. */
  activeIndex: number | null
  onScrub: (i: number | null) => void
  /** Read by VoiceOver in place of the drawing. */
  summary: string
  height?: number
}

// An exercise over time (SNW-120 10.2, mockup history-options.html B): Best set is a line through
// each session's best, Volume a bar a session, placed by day. Scrub with ticks and one tooltip. In
// privacy mode the shape stays, the axis is dots and no tooltip opens (as the nutrient chart).
export default function ExerciseChart({ points, measure, metric, masked, activeIndex, onScrub, summary, height = 180 }: Props) {
  const [w, setW] = useState(0)
  const tick = useScrubTick(activeIndex, onScrub)
  const { scale, ticks, values } = chartModel(points, measure, metric, masked)
  // As wide as the longest label ("1,500 kg"), so none is cut.
  const fontScale = Math.min(useWindowDimensions().fontScale, TICK_SCALE)
  const AXIS_W = Math.max(40, Math.ceil(Math.max(0, ...ticks.map((t) => t.label.length)) * CHAR_W * fontScale) + 8)
  const plotW = Math.max(0, w - AXIS_W - PAD_X * 2)
  const xs = xPositions(points, PAD_X, plotW)
  const base = height - PAD_B
  const y = (v: number) => PAD_T + (1 - (v - scale.lo) / (scale.hi - scale.lo)) * (base - PAD_T)
  const open = !masked && activeIndex !== null && activeIndex < points.length
  const sel = open ? (activeIndex as number) : -1
  const pick = (x: number) => tick(nearestIndex(xs, x))
  const barW = Math.max(2, Math.min(14, (plotW / Math.max(1, points.length)) * 0.6))
  const line = values.map((v, i) => `${i ? 'L' : 'M'} ${xs[i]},${y(v)}`).join(' ')

  return (
    <View style={styles.block}>
      <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessible accessibilityLabel={summary}>
        {w > 0 && points.length > 0 && (
          <>
            <Svg width={w} height={height}>
              {ticks.map((t) => <Line key={t.value} x1={0} x2={w - AXIS_W} y1={y(t.value)} y2={y(t.value)} stroke={chartGrid} strokeWidth={1} />)}
              {metric === 'volume'
                ? values.map((v, i) => {
                    const h = Math.max(2, base - y(v))
                    return <Rect key={points[i].workoutId} x={xs[i] - barW / 2} y={base - h} width={barW} height={h} rx={Math.min(3, barW / 2)} fill={chartValueColor} opacity={open && i !== sel ? 0.45 : 1} />
                  })
                : (
                    <>
                      {points.length > 1 && <Path d={line} stroke={chartValueColor} strokeOpacity={0.25} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
                      {points.length > 1 && <Path d={line} stroke={chartValueColor} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
                      {values.map((v, i) => (
                        <Circle key={points[i].workoutId} cx={xs[i]} cy={y(v)} r={open && i === sel ? 5 : 3} fill={open && i === sel ? colors.bg : chartValueColor} stroke={chartValueColor} strokeWidth={open && i === sel ? 2 : 0} />
                      ))}
                    </>
                  )}
              {open && <Line x1={xs[sel]} x2={xs[sel]} y1={0} y2={base} stroke={chartScrubLine} strokeDasharray="2 3" />}
            </Svg>
            {ticks.map((t) => (
              <View key={t.value} pointerEvents="none" style={[styles.tick, { top: y(t.value) - 8, left: w - AXIS_W + 4, width: AXIS_W - 4 }]}>
                <AppText size="xs" color="inkDim" numberOfLines={1} maxFontSizeMultiplier={TICK_SCALE}>{t.label}</AppText>
              </View>
            ))}
            {open && (
              <ChartTooltip
                x={xs[sel]}
                chartWidth={w}
                rightInset={AXIS_W}
                top={y(values[sel]) >= TIP_H + 6 ? y(values[sel]) - TIP_H - 6 : Math.min(base - TIP_H, y(values[sel]) + 12)}
                title={shortDay(points[sel].day)}
                lines={[{ value: pointText(measure, metric, points[sel], masked) }]}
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
      <View style={[styles.axis, { marginRight: AXIS_W }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <AppText size="xs" color="inkDim" maxFontSizeMultiplier={1.4}>{points.length ? axisStart(points[0].day, points[points.length - 1].day) : ''}</AppText>
        {points.length > 2 && <AppText size="xs" color="inkDim" maxFontSizeMultiplier={1.4}>{dayMonth(addDays(points[0].day, Math.round((dayCount(points[0].day, points[points.length - 1].day) - 1) / 2)))}</AppText>}
        {points.length > 1 && <AppText size="xs" color="inkDim" maxFontSizeMultiplier={1.4}>{dayMonth(points[points.length - 1].day)}</AppText>}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  tick: { position: 'absolute' },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -spacing.xs },
})
