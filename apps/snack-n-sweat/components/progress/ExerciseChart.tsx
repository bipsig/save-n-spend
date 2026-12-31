import { forwardRef, memo, useImperativeHandle, useMemo, useState } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg'
import type { ExerciseMeasure } from '@snack-n-sweat/types'
import { AppText } from '@/components/ui/AppText'
import ChartTooltip from '@/components/ui/ChartTooltip'
import { axisDays, chartModel, dayWithYear, pointText, type ExerciseMetric, type Point } from '@/lib/progress/exercises'
import { nearestIndex, xPositions } from '@/lib/progress/weightTrend'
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
  /** Read by VoiceOver in place of the drawing. */
  summary: string
  /** The account's today: a day outside its year carries the year. */
  today: string
  height?: number
}

/** The screen closes the tooltip on a tap outside the chart. */
export type ExerciseChartHandle = { close: () => void }

// An exercise over time (SNW-120 10.2, mockup history-options.html B): Best set is a line through
// each session's best, Volume a bar a session, placed by day. Scrub with ticks and one tooltip. In
// privacy mode the shape stays, the axis is dots and no tooltip opens (as the nutrient chart).
// The touched session lives here, not in the screen, so a scrub tick redraws only the scrub line,
// the touched mark and the tooltip: never the screen's sessions or the up to 2,000 marks (SNW-156).
const ExerciseChart = forwardRef<ExerciseChartHandle, Props>(({ points, measure, metric, masked, summary, today, height = 180 }, ref) => {
  const [w, setW] = useState(0)
  const [active, setActive] = useState<number | null>(null)
  // A new range or metric gives new points: the tooltip closes before they're drawn.
  const [pointsShown, setPointsShown] = useState(points)
  if (pointsShown !== points) {
    setPointsShown(points)
    setActive(null)
  }
  useImperativeHandle(ref, () => ({ close: () => setActive(null) }), [])
  const tick = useScrubTick(active, setActive)
  const { scale, ticks, values } = useMemo(() => chartModel(points, measure, metric, masked), [points, measure, metric, masked])
  // As wide as the longest label ("1,500 kg"), so none is cut.
  const fontScale = Math.min(useWindowDimensions().fontScale, TICK_SCALE)
  const AXIS_W = Math.max(40, Math.ceil(Math.max(0, ...ticks.map((t) => t.label.length)) * CHAR_W * fontScale) + 8)
  const plotW = Math.max(0, w - AXIS_W - PAD_X * 2)
  const xs = useMemo(() => xPositions(points, PAD_X, plotW), [points, plotW])
  const base = height - PAD_B
  const y = (v: number) => PAD_T + (1 - (v - scale.lo) / (scale.hi - scale.lo)) * (base - PAD_T)
  const open = !masked && active !== null && active < points.length
  const sel = open ? (active as number) : -1
  const pick = (x: number) => tick(nearestIndex(xs, x))
  const barW = Math.max(2, Math.min(14, (plotW / Math.max(1, points.length)) * 0.6))

  return (
    <View style={styles.block}>
      <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessible accessibilityLabel={summary}>
        {w > 0 && points.length > 0 && (
          <>
            <Marks w={w} height={height} axisW={AXIS_W} base={base} scale={scale} ticks={ticks} values={values} xs={xs} points={points} metric={metric} barW={barW} dim={open && metric === 'volume'} />
            {open && (
              <Svg width={w} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
                <Line x1={xs[sel]} x2={xs[sel]} y1={0} y2={base} stroke={chartScrubLine} strokeDasharray="2 3" />
                {metric === 'volume'
                  ? <Rect x={xs[sel] - barW / 2} y={base - Math.max(2, base - y(values[sel]))} width={barW} height={Math.max(2, base - y(values[sel]))} rx={Math.min(3, barW / 2)} fill={chartValueColor} />
                  : <Circle cx={xs[sel]} cy={y(values[sel])} r={5} fill={colors.bg} stroke={chartValueColor} strokeWidth={2} />}
              </Svg>
            )}
            {open && (
              <ChartTooltip
                x={xs[sel]}
                chartWidth={w}
                rightInset={AXIS_W}
                top={y(values[sel]) >= TIP_H + 6 ? y(values[sel]) - TIP_H - 6 : Math.min(base - TIP_H, y(values[sel]) + 12)}
                title={dayWithYear(points[sel].day, today)}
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
        {axisDays(points, today).map((d, i) => <AppText key={i} size="xs" color="inkDim" maxFontSizeMultiplier={1.4}>{d}</AppText>)}
      </View>
    </View>
  )
})
ExerciseChart.displayName = 'ExerciseChart'
export default ExerciseChart

type MarksProps = {
  w: number
  height: number
  axisW: number
  base: number
  scale: { lo: number; hi: number }
  ticks: { value: number; label: string }[]
  values: number[]
  xs: number[]
  points: Point[]
  metric: ExerciseMetric
  barW: number
  /** A Volume tooltip is open: the other bars fade. Changes as it opens and closes, not on each
   *  tick; a line fades nothing, so its marks don't redraw at all. */
  dim: boolean
}

// The grid, the axis labels and every session's mark. Memoised: a scrub tick changes none of its props.
const Marks = memo(function Marks({ w, height, axisW, base, scale, ticks, values, xs, points, metric, barW, dim }: MarksProps) {
  const y = (v: number) => PAD_T + (1 - (v - scale.lo) / (scale.hi - scale.lo)) * (base - PAD_T)
  const line = values.map((v, i) => `${i ? 'L' : 'M'} ${xs[i]},${y(v)}`).join(' ')
  return (
    <>
      <Svg width={w} height={height}>
        {ticks.map((t) => <Line key={t.value} x1={0} x2={w - axisW} y1={y(t.value)} y2={y(t.value)} stroke={chartGrid} strokeWidth={1} />)}
        {metric === 'volume'
          ? values.map((v, i) => {
              const h = Math.max(2, base - y(v))
              return <Rect key={points[i].workoutId} x={xs[i] - barW / 2} y={base - h} width={barW} height={h} rx={Math.min(3, barW / 2)} fill={chartValueColor} opacity={dim ? 0.45 : 1} />
            })
          : (
              <>
                {points.length > 1 && <Path d={line} stroke={chartValueColor} strokeOpacity={0.25} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
                {points.length > 1 && <Path d={line} stroke={chartValueColor} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
                {values.map((v, i) => <Circle key={points[i].workoutId} cx={xs[i]} cy={y(v)} r={3} fill={chartValueColor} />)}
              </>
            )}
      </Svg>
      {ticks.map((t) => (
        <View key={t.value} pointerEvents="none" style={[styles.tick, { top: y(t.value) - 8, left: w - axisW + 4, width: axisW - 4 }]}>
          <AppText size="xs" color="inkDim" numberOfLines={1} maxFontSizeMultiplier={TICK_SCALE}>{t.label}</AppText>
        </View>
      ))}
    </>
  )
})

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  tick: { position: 'absolute' },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -spacing.xs },
})
