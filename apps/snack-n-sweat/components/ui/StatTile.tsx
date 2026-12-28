import { Pressable, StyleSheet } from 'react-native'
import { AppText } from './AppText'
import { caps, radius, spacing, useColors } from '@/theme'

type Props = {
  label: string
  value: string
  sub?: string
  /** Read in place of value and sub, e.g. when the figure is masked. */
  accessibilityLabel?: string
  children?: React.ReactNode
  /** Opens what the tile is about (Add a workout, Add weight). */
  onPress?: () => void
  onLongPress?: () => void
  accessibilityHint?: string
  /** A counter tile (water): VoiceOver swipes up and down to change it. */
  adjust?: { increment: () => void; decrement: () => void }
}

// One of the three tiles across on Today: a caption, a figure and a line under it.
export default function StatTile({ label, value, sub, accessibilityLabel, children, onPress, onLongPress, accessibilityHint, adjust }: Props) {
  const c = useColors()
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={!onPress}
      accessibilityRole={adjust ? 'adjustable' : onPress ? 'button' : undefined}
      accessibilityHint={accessibilityHint}
      accessibilityActions={adjust ? [{ name: 'increment' }, { name: 'decrement' }] : undefined}
      onAccessibilityAction={adjust ? (e) => (e.nativeEvent.actionName === 'increment' ? adjust.increment() : adjust.decrement()) : undefined}
      style={({ pressed }) => [styles.tile, { backgroundColor: c.card, borderColor: c.line }, pressed && { opacity: 0.7 }]}
      accessible
      accessibilityLabel={accessibilityLabel ?? `${label}, ${value}${sub ? `, ${sub}` : ''}`}
    >
      <AppText weight="bold" color="inkDim" style={[caps.sm, styles.caps]}>{label}</AppText>
      <AppText size="md" weight="black" numberOfLines={1} adjustsFontSizeToFit>{value}</AppText>
      {children}
      {sub && <AppText size="xs" color="gray700" numberOfLines={2}>{sub}</AppText>}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  tile: { flex: 1, borderRadius: radius.md, borderWidth: 1, padding: spacing.md, gap: 2 },
  caps: { textTransform: 'uppercase' },
})
