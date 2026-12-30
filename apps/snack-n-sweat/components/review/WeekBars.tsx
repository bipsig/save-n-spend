import { StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { AppText } from '@/components/ui/AppText'
import type { WeekBar } from '@/lib/weekReview'
import { barGradients, colors, spacing } from '@/theme'

type Props = {
  bars: WeekBar[]
  /** Where the dashed target rule sits, 0 to 1 of the chart's height; null with no target. */
  targetShare: number | null
  /** "2,000", or masked "•••". */
  targetLabel: string | null
  /** The VoiceOver sentence; the bars themselves are not read. */
  label: string
}

const HEIGHT = 68
const MIN_BAR = 4

// The week screen's seven bars, Monday to Sunday (mockup detail.html): each day's eaten estimate
// against the daily target as a dashed rule. A day with no meal is a dashed stub; a day before
// the account is left empty and its letter dimmed. Their size stays fixed at any text size.
export default function WeekBars({ bars, targetShare, targetLabel, label }: Props) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label}>
      <View style={styles.plot}>
        {targetShare !== null && (
          <View pointerEvents="none" style={[styles.target, { bottom: Math.min(1, targetShare) * HEIGHT }]}>
            {!!targetLabel && <AppText size="xs" weight="semibold" color="inkDim" style={styles.targetLabel} maxFontSizeMultiplier={1.4}>{targetLabel}</AppText>}
          </View>
        )}
        {bars.map((b) => (
          <View key={b.day} style={styles.slot}>
            {b.kind === 'logged' && (
              <LinearGradient colors={[barGradients.orange[0], barGradients.orange[1]]} style={[styles.bar, { height: Math.max(MIN_BAR, b.share * HEIGHT) }]} />
            )}
            {b.kind === 'none' && <View style={styles.stub} />}
          </View>
        ))}
      </View>
      <View style={styles.letters}>
        {bars.map((b) => (
          <AppText key={b.day} size="xs" weight="semibold" color="inkDim" style={[styles.letter, b.kind === 'before' && styles.before]} maxFontSizeMultiplier={1.4}>{b.letter}</AppText>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  plot: { height: HEIGHT, flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, marginTop: spacing.lg },
  slot: { flex: 1, justifyContent: 'flex-end' },
  bar: { borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  stub: { height: 6, borderRadius: 3, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.gray500 },
  target: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderStyle: 'dashed', borderColor: colors.gray500, zIndex: 1 },
  targetLabel: { position: 'absolute', right: 0, bottom: 2 },
  letters: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  letter: { flex: 1, textAlign: 'center' },
  before: { opacity: 0.4 },
})
