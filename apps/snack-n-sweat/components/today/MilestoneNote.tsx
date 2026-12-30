import { StyleSheet, View } from 'react-native'
import Card from '@/components/data/Card'
import { AppText } from '@/components/ui/AppText'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import { FAB_GUTTER } from '@/lib/today'
import { spacing, touchTarget } from '@/theme'

/** Text is held at twice its size, as on the weekly card. */
const MAX_SCALE = 2

type Props = {
  title: string
  /** Undefined while paused. */
  onOpen?: () => void
  /** Undefined while paused: no note can be dismissed then. */
  onDismiss?: () => void
}

// The weight milestone note on Today (SNW-72, mockup milestones.html "On Today, once"): one row
// in the highlights place of the note stack, for 7 days after the day it was reached. Quiet: no
// figure, no toast, no notification. shortcut: a card of its own until SNW-68's Highlights card
// lands; its `weight_milestone` rule then carries this row.
export default function MilestoneNote({ title, onOpen, onDismiss }: Props) {
  return (
    <Card style={styles.card}>
      <Caps header maxFontSizeMultiplier={MAX_SCALE}>Highlights</Caps>
      <View style={styles.row}>
        <PressableScale onPress={onOpen} disabled={!onOpen} scaleTo={0.98} style={styles.main} accessibilityRole="button" accessibilityLabel={`Highlight. ${title}. Opens Progress.`}>
          <Icon name="goals" size={16} containerSize={32} containerRadius={10} container="square" gradient="teal" />
          <AppText size="sm" weight="bold" style={styles.flex} maxFontSizeMultiplier={MAX_SCALE}>{title}</AppText>
        </PressableScale>
        {onDismiss && (
          <PressableScale onPress={onDismiss} scaleTo={0.95} style={styles.hide} accessibilityRole="button" accessibilityLabel="Dismiss this highlight">
            <Icon name="close" size={18} color="inkDim" />
          </PressableScale>
        )}
      </View>
    </Card>
  )
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: touchTarget },
  hide: { minWidth: touchTarget, minHeight: touchTarget, marginRight: FAB_GUTTER, alignItems: 'flex-end', justifyContent: 'center' },
})
