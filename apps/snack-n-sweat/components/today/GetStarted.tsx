import { StyleSheet, View } from 'react-native'
import Card from '@/components/data/Card'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import type { OnboardingProgress, OnboardingStep } from '@/lib/onboarding'
import { colors, radius, spacing } from '@/theme'

type Props = {
  progress: OnboardingProgress
  /** Undefined while paused: every step is a write. */
  onStepPress?: (step: OnboardingStep) => void
  onHide: () => void
}

function StepRow({ step, expanded, first, onPress }: { step: OnboardingStep; expanded: boolean; first: boolean; onPress?: () => void }) {
  const row = (
    <View style={[styles.row, !first && styles.rule]}>
      {step.done
        ? <View style={[styles.mark, styles.tick]}><Icon name="check" size={14} color="bg" /></View>
        : <View style={[styles.mark, styles.open]} />}
      <View style={styles.text}>
        <AppText size="sm" weight={step.done ? 'semibold' : 'bold'} color={step.done ? 'inkDim' : 'ink'} style={step.done && styles.struck}>{step.label}</AppText>
        {expanded && <AppText size="xs" color="inkDim">{step.hint}</AppText>}
      </View>
      {!step.done && onPress && <Icon name="chevronRight" size={18} color="inkDim" />}
    </View>
  )
  // A done step is there to be counted, not tapped again.
  if (step.done || !onPress) return <View accessible accessibilityLabel={`${step.label}, ${step.done ? 'done' : 'not done yet'}`}>{row}</View>
  return (
    <PressableScale onPress={onPress} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={`${step.label}, not done yet`} accessibilityHint={expanded ? step.hint : undefined}>
      {row}
    </PressableScale>
  )
}

// Today's first-run card (SNW-59, mockup tour.html), after Save n Spend Home's GetStartedCard:
// five steps that tick themselves from the account's data (lib/onboarding). Only the next open
// step shows its why. It goes when all five are done, or on Hide.
export default function GetStarted({ progress, onStepPress, onHide }: Props) {
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <AppText size="md" weight="black" accessibilityRole="header" style={styles.flex}>Get started</AppText>
        <PressableScale onPress={onHide} scaleTo={0.95} hitSlop={10} accessibilityRole="button" accessibilityLabel="Hide Get started">
          <AppText size="xs" weight="bold" color="primary">Hide</AppText>
        </PressableScale>
      </View>
      <View style={styles.track} accessible accessibilityLabel={`${progress.completed} of ${progress.total} done`}>
        <View style={[styles.fillBar, { width: `${Math.round(progress.share * 100)}%` }]} />
      </View>
      <AppText size="xs" color="inkDim" importantForAccessibility="no" accessibilityElementsHidden>{progress.completed} of {progress.total} done</AppText>
      <View>
        {progress.steps.map((step, i) => (
          <StepRow
            key={step.key}
            step={step}
            first={i === 0}
            expanded={step.key === progress.next?.key}
            onPress={onStepPress && (() => onStepPress(step))}
          />
        ))}
      </View>
    </Card>
  )
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center' },
  track: { height: 6, borderRadius: radius.full, backgroundColor: colors.track, overflow: 'hidden' },
  fillBar: { height: 6, borderRadius: radius.full, backgroundColor: colors.primary },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  mark: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tick: { backgroundColor: colors.success },
  open: { borderWidth: 1.5, borderColor: colors.gray500 },
  text: { flex: 1, gap: 2 },
  struck: { textDecorationLine: 'line-through' },
})
