import { StyleSheet, View } from 'react-native'
import { AppText } from '@/components/ui/AppText'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import { colors, spacing } from '@/theme'

type Props = {
  name: string
  /** Already formatted and masked: "62 of 120 g", "at least 28 g", "Not tracked". */
  value: string
  /** A line under the figure: "58 g left", "Dal makhani has no sugars figure". */
  sub?: string | null
  /** A target's bar, 0 to 1; no bar without a target. */
  bar?: number | null
  /** The largest text sizes: the figure goes under the name (design 9.5). */
  stacked: boolean
  first?: boolean
  accessibilityLabel: string
  /** Opens what's behind the row (a meal's items for this nutrient, a target's sheet). */
  onPress?: () => void
  /** What a tap does, for VoiceOver. */
  hint?: string
  /** The value in the dim ink: "No target". */
  dim?: boolean
  /** A small caption under the value: a target's kind, "Reach" (SNW-113). */
  note?: string | null
}

// One nutrient in a list: name and figure, a neutral bar when there's a target, a line under.
// The bar keeps one colour under and over the target: no colour means good or bad (design 1).
export default function NutrientRow({ name, value, sub, bar, stacked, first = false, accessibilityLabel, onPress, hint = 'Shows the items it came from', dim = false, note = null }: Props) {
  const body = (
    <>
      <View style={[styles.line, stacked && styles.stacked]}>
        <AppText size="sm" weight="bold" style={!stacked && styles.name}>{name}</AppText>
        {note ? (
          <View style={[!stacked && styles.value, !stacked && styles.noted]}>
            <AppText size="sm" weight={dim ? 'semibold' : 'black'} color={dim ? 'inkDim' : undefined} style={!stacked && styles.right}>{value}</AppText>
            <Caps size="sm" color="inkDim" style={!stacked && styles.right}>{note}</Caps>
          </View>
        ) : (
          <AppText size="sm" weight={dim ? 'semibold' : 'black'} color={dim ? 'inkDim' : undefined} style={!stacked && styles.value}>{value}</AppText>
        )}
        {!!onPress && !stacked && <Icon name="chevronRight" size={16} color="inkDim" />}
      </View>
      {bar !== undefined && bar !== null && (
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.round(bar * 100)}%` }]} />
        </View>
      )}
      {!!sub && <AppText size="xs" color="inkDim">{sub}</AppText>}
    </>
  )
  const style = [styles.row, !first && styles.divider]
  return onPress ? (
    <PressableScale onPress={onPress} scaleTo={0.985} style={style} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityHint={hint}>
      {body}
    </PressableScale>
  ) : (
    <View style={style} accessible accessibilityLabel={accessibilityLabel}>{body}</View>
  )
}

const styles = StyleSheet.create({
  row: { paddingVertical: 12, paddingHorizontal: 16, gap: 6 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 2 },
  name: { flex: 1 },
  value: { flexShrink: 1, textAlign: 'right' },
  noted: { alignItems: 'flex-end' },
  right: { textAlign: 'right' },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.primary },
})
