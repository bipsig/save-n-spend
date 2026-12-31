import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import type { NutrientDaysReply, TargetKinds } from '@snack-n-sweat/types'
import Card from '@/components/data/Card'
import NutrientChart from '@/components/nutrients/NutrientChart'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Chip from '@/components/ui/Chip'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import SectionHeader from '@/components/ui/SectionHeader'
import { HIDDEN_LABEL, nutrientSpoken } from '@/lib/format/health'
import {
  averageText, chartDays, chartSummary, chipOf, countedDays, nutrientAverage, PROGRESS_RANGE, progressKeys, seeLine, trackedLine, type ChipAsk,
} from '@/lib/nutrients/average'
import { NUTRIENT } from '@/lib/nutrients/list'
import { kindOf } from '@/lib/nutrients/targets'
import { spacing } from '@/theme'

type Props = {
  reply: NutrientDaysReply | undefined
  range: { from: string; to: string }
  sinceDay: string | null
  loading: boolean
  error: string | null
  onRetry: () => void
  masked: boolean
  onPeek: () => void
  /** The touched day; Progress owns it, so a tap elsewhere or a new view closes it. */
  activeIndex: number | null
  onScrub: (i: number | null) => void
  /** The chip a link asked for (a protein or fibre run note, SNW-113). */
  asked: ChipAsk | null
  /** The session's kinds, for a saved reply from before the update (review S5). */
  sessionKinds: TargetKinds | undefined
}

// Progress → Nutrients (SNW-67 design 9.3, mockup trend.html): chips, protein first, then the
// nutrients with a target, then the rest of Main; for the chosen one the last 30 days' average
// ("of 30 days" says the range)
// over the tracked days, with how many, and a small chart. "See …" opens the nutrient's page.
export default function NutrientsView({ reply, range, sinceDay, loading, error, onRetry, masked, onPeek, activeIndex, onScrub, asked, sessionKinds }: Props) {
  const [pick, setPick] = useState<ChipAsk | null>(null)
  if (error && !reply) {
    return (
      <>
        <AppText size="sm" weight="bold" color="danger">{error}</AppText>
        <Button label="Try again" variant="secondary" size="sm" onPress={onRetry} />
      </>
    )
  }
  if (!reply) return loading ? <AppText size="sm" color="inkDim">Loading nutrients...</AppText> : null

  const keys = progressKeys(reply.targets)
  const key = chipOf(keys, pick, asked)
  const info = NUTRIENT[key]
  const target = reply.targets[key]
  const kind = kindOf(key, reply.targetKinds ?? sessionKinds)
  const avg = nutrientAverage(reply.days, key, countedDays(range, sinceDay, reply.days))
  const spoken = avg.value === null ? 'no tracked days' : masked ? HIDDEN_LABEL : `${nutrientSpoken(avg.value, info, false)} a day`
  return (
    <>
      <SectionHeader label="Nutrients" detail="Estimates" />
      <View style={styles.chips} accessibilityRole="tablist" accessibilityLabel="Nutrient">
        {keys.map((k) => (
          <Chip
            key={k}
            label={NUTRIENT[k].name}
            size="sm"
            selected={k === key}
            accessibilityRole="tab"
            accessibilityState={{ selected: k === key }}
            onPress={() => {
              onScrub(null)
              setPick({ key: k, at: Date.now() })
            }}
          />
        ))}
      </View>
      <Card style={styles.card}>
        <PressableScale onPress={onPeek} disabled={!masked} scaleTo={0.98} haptic={masked} style={styles.head} accessibilityLabel={`${info.name}, ${spoken}, ${trackedLine(avg)}`} accessibilityHint={masked ? 'Shows the figures for a moment' : undefined}>
          <AppText size="lg" weight="black" maxFontSizeMultiplier={2}>{averageText(avg, key, masked)}</AppText>
          <AppText size="xs" weight="semibold" color="inkDim" maxFontSizeMultiplier={2}>{trackedLine(avg)}</AppText>
        </PressableScale>
        {reply.days.length === 0
          ? <AppText size="sm" color="inkDim">No meals logged in the last 30 days.</AppText>
          : (
              <NutrientChart
                days={chartDays(reply.days, key, range)}
                nutrient={key}
                target={target}
                average={avg.value}
                masked={masked}
                activeIndex={activeIndex}
                onScrub={onScrub}
                summary={chartSummary(key, range, avg, target, masked, kind)}
                height={130}
                legend={false}
              />
            )}
        <PressableScale
          onPress={() => router.push({ pathname: '/nutrient/[key]', params: { key, range: PROGRESS_RANGE } })}
          scaleTo={0.98}
          style={styles.link}
          accessibilityRole="link"
          accessibilityLabel={seeLine(key)}
        >
          <AppText size="sm" weight="bold" color="primary" style={styles.flex} maxFontSizeMultiplier={2}>{seeLine(key)}</AppText>
          <Icon name="chevronRight" size={18} color="primary" />
        </PressableScale>
      </Card>
    </>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  card: { gap: spacing.sm },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: spacing.sm },
  link: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
})
