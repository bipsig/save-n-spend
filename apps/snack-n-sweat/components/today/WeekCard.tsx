import { StyleSheet, View, useWindowDimensions } from 'react-native'
import type { WeekReview } from '@snack-n-sweat/types'
import Card from '@/components/data/Card'
import { AppText } from '@/components/ui/AppText'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import type { IconName } from '@/lib/icons'
import { FAB_GUTTER } from '@/lib/today'
import {
  cardRange, foodFigure, foodLine, summaryLabel, waitingLine, weekTitle, weightCardLine, weightFigure, workoutCardLine, workoutFigure,
} from '@/lib/weekReview'
import type { ChipTint } from '@/theme/gradients'
import { colors, spacing, touchTarget } from '@/theme'

type Props = {
  review: WeekReview
  today: string
  masked: boolean
  /** Entries from the week still waiting on this phone. */
  waiting: number
  onOpen: () => void
  onHide: () => void
}

/** Text is held at twice its size, as the tour slides are; past this the icons drop out. */
const MAX_SCALE = 2
const BIG_TEXT = 1.6

function Row({ icon, tint, label, figure, line, first, big }: { icon: IconName; tint: ChipTint; label: string; figure: string; line: string | null; first: boolean; big: boolean }) {
  return (
    <View style={[styles.row, !first && styles.rule]}>
      {!big && <Icon name={icon} size={17} containerSize={34} containerRadius={11} container="square" gradient={tint} />}
      <View style={styles.flex}>
        <Caps maxFontSizeMultiplier={MAX_SCALE}>{label}</Caps>
        <AppText size="md" weight="black" maxFontSizeMultiplier={MAX_SCALE}>{figure}</AppText>
        {!!line && <AppText size="xs" color="inkDim" maxFontSizeMultiplier={MAX_SCALE}>{line}</AppText>}
      </View>
    </View>
  )
}

// Today's weekly review card (SNW-66, option A in mockups-weekly/card-options.html): the week
// just ended in three rows, in Today's tile words. It shows from Monday until × or the next
// Monday; × keeps clear of the floating + as Get started's Hide does.
export default function WeekCard({ review, today, masked, waiting, onOpen, onHide }: Props) {
  const big = useWindowDimensions().fontScale > BIG_TEXT
  const title = weekTitle(review.week.start, today, review.state)
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <PressableScale onPress={onOpen} scaleTo={0.985} style={[styles.flex, styles.headText]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {!big && <Icon name="review" size={18} containerSize={36} containerRadius={12} container="square" gradient="violet" />}
          <View style={styles.flex}>
            <AppText size="md" weight="black" maxFontSizeMultiplier={MAX_SCALE}>{title}</AppText>
            <AppText size="xs" color="inkDim" maxFontSizeMultiplier={MAX_SCALE}>{cardRange(review)}</AppText>
          </View>
        </PressableScale>
        <PressableScale onPress={onHide} scaleTo={0.95} style={styles.hide} accessibilityRole="button" accessibilityLabel={`Hide ${title.toLowerCase()}'s review`}>
          <Icon name="close" size={20} color="inkDim" />
        </PressableScale>
      </View>
      <PressableScale onPress={onOpen} scaleTo={0.985} style={styles.clear} accessibilityRole="button" accessibilityLabel={summaryLabel(review, today, masked)} accessibilityHint="Opens the week">
        <Row first big={big} icon="meal" tint="orange" label="Food" figure={foodFigure(review, masked)} line={foodLine(review, masked)} />
        <Row first={false} big={big} icon="workout" tint="green" label="Workouts" figure={workoutFigure(review, masked)} line={workoutCardLine(review, masked)} />
        <Row first={false} big={big} icon="weight" tint="blue" label="Weight" figure={weightFigure(review, masked)} line={weightCardLine(review, masked)} />
        {waiting > 0 && <AppText size="xs" weight="semibold" color="info" maxFontSizeMultiplier={MAX_SCALE}>{waitingLine(waiting)}</AppText>}
        <View style={styles.foot}>
          <AppText size="sm" weight="bold" color="primary" style={styles.flex} maxFontSizeMultiplier={MAX_SCALE}>See the week</AppText>
          {big && <Icon name="chevronRight" size={20} color="primary" />}
        </View>
      </PressableScale>
    </Card>
  )
}

const styles = StyleSheet.create({
  card: { gap: spacing.xs },
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center' },
  headText: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  // A full 44 pt target round the ×; the negative margin keeps the header's height.
  hide: { minWidth: touchTarget, minHeight: touchTarget, marginVertical: -spacing.sm, marginRight: FAB_GUTTER, alignItems: 'flex-end', justifyContent: 'center' },
  clear: { marginRight: FAB_GUTTER },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  foot: { flexDirection: 'row', alignItems: 'center', paddingTop: spacing.xs },
})
