import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Circle, Line, Path } from 'react-native-svg'
import { AppText } from '@/components/ui/AppText'
import { healthText } from '@/lib/format/health'
import { movingAverage, nearestIndex, weightScale, xPositions, type Entry } from '@/lib/progress/weightTrend'
import { dayHeading } from '@/lib/today'
import { useScrubTick } from '@/lib/useScrubTick'
import { radius, spacing, useColors } from '@/theme'

const AXIS_W = 40
const PAD_L = 8
const PAD_T = 12
const PAD_B = 8
const TIP_W = 148

type Props = {
  items: Entry[]
  targetG: number | null
  masked: boolean
  /** The entry being touched; owned by the screen so a tap elsewhere or a new range closes it. */
  activeIndex: number | null
  onScrub: (i: number | null) => void
  /** Read by VoiceOver in place of the drawing. */
  summary: string
  height?: number
}

// The weight trend (mockup 07): entries as dots, the 7-entry average as the line, the target as
// a dashed rule and the latest value as a tag on the right edge. In privacy mode the ticks, tag
// and tooltip are masked and the line keeps its shape.
export default function WeightChart({ items, targetG, masked, activeIndex, onScrub, summary, height = 180 }: Props) {
  const c = useColors()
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
  const kg = (g: number) => healthText(g, 'weight', masked)
  const pick = (x: number) => tick(nearestIndex(xs, x))
  const tipLeft = open ? Math.min(Math.max(xs[sel] - TIP_W / 2, 0), Math.max(0, w - AXIS_W - TIP_W)) : 0

  return (
    <View style={styles.block}>
      <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessible accessibilityLabel={summary}>
        {w > 0 && items.length > 0 && (
          <>
            <Svg width={w} height={height}>
              {ticks.map((t) => <Line key={t} x1={0} x2={w - AXIS_W} y1={y(t)} y2={y(t)} stroke={c.line} strokeWidth={1} />)}
              {targetG !== null && <Line x1={0} x2={w - AXIS_W} y1={y(targetG)} y2={y(targetG)} stroke={c.success} strokeWidth={1.5} strokeDasharray="5 4" />}
              {items.length > 1 && <Path d={line} stroke={c.primary} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
              {open && <Line x1={xs[sel]} x2={xs[sel]} y1={0} y2={height} stroke={c.ink} strokeOpacity={0.25} strokeDasharray="2 3" />}
              {items.map((e, i) => (
                <Circle key={e.day} cx={xs[i]} cy={y(e.weightG)} r={open && i === sel ? 5 : 3} fill={c.brandLight} fillOpacity={open && i === sel ? 1 : 0.7} />
              ))}
            </Svg>
            {ticks.map((t) => (
              <View key={t} pointerEvents="none" style={[styles.tick, { top: y(t) - 8, left: w - AXIS_W + 4 }]}>
                <AppText size="xs" color="inkDim" numberOfLines={1}>{masked ? '••' : String(t / 1000)}</AppText>
              </View>
            ))}
            <View pointerEvents="none" style={[styles.tag, { top: y(values[values.length - 1]) - 10, backgroundColor: c.brandDeep }]}>
              <AppText size="xs" weight="black" color="onBrand" numberOfLines={1}>{kg(values[values.length - 1])}</AppText>
            </View>
            {open && (
              <View pointerEvents="none" style={[styles.tip, { left: tipLeft, top: y(items[sel].weightG) >= 64 ? y(items[sel].weightG) - 64 : y(items[sel].weightG) + 12, backgroundColor: c.sheet, borderColor: c.fieldBorder }]}>
                <AppText size="xs" weight="bold" color="inkDim" numberOfLines={1}>{dayHeading(items[sel].day)}</AppText>
                <AppText size="xs" weight="black" numberOfLines={1}>{kg(items[sel].weightG)}</AppText>
                <AppText size="xs" weight="bold" color="primary" numberOfLines={1}>Average {kg(avg[sel])}</AppText>
              </View>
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
      <View style={styles.legend}>
        <View style={styles.key}><View style={[styles.dot, { backgroundColor: c.brandLight }]} /><AppText size="xs" color="inkDim">Entries</AppText></View>
        <View style={styles.key}><View style={[styles.dash, { backgroundColor: c.primary }]} /><AppText size="xs" color="inkDim">7-entry average</AppText></View>
        {targetG !== null && <View style={styles.key}><View style={[styles.dash, { backgroundColor: c.success }]} /><AppText size="xs" color="inkDim">Target</AppText></View>}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  tick: { position: 'absolute', width: AXIS_W - 4 },
  tag: { position: 'absolute', right: 0, borderRadius: radius.full, paddingHorizontal: 6, paddingVertical: 2 },
  tip: { position: 'absolute', width: TIP_W, borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, gap: 1 },
  legend: { flexDirection: 'row', gap: spacing.lg, flexWrap: 'wrap' },
  key: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dash: { width: 14, height: 3, borderRadius: 2 },
})
