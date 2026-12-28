import { StyleSheet, View } from 'react-native'
import Screen from '@/components/shell/Screen'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import type { IconName } from '@/lib/icons'
import { NOTICE_DATE, NOTICE_VERSION } from '@/lib/notice'
import { radius, spacing, useColors } from '@/theme'

const SOURCES: { icon: IconName; title: string; body: string }[] = [
  { icon: 'meal', title: 'Food', body: 'USDA FoodData Central (public domain), and Snack n Sweat recipe estimates for dishes it lacks, worked out from their ingredients. A figure you correct and keep is your own and is used only for you.' },
  { icon: 'burned', title: 'Calories burned', body: 'The 2024 Adult Compendium of Physical Activities: the activity\'s MET value × your latest weight × the time. Without a weight there is no estimate.' },
  { icon: 'info', title: 'All figures are estimates', body: 'Portions, recipes and bodies vary, so every kcal figure is an estimate and not medical advice. Burned calories are shown beside what you ate and never taken off it.' },
]

// Settings > About the figures (design 2.8): where every number comes from, and the notice version.
export default function About() {
  const c = useColors()
  return (
    <Screen title="About the figures" back>
      <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
        {SOURCES.map((s) => (
          <View key={s.title} style={styles.row} accessible accessibilityLabel={`${s.title}. ${s.body}`}>
            <Icon name={s.icon} size={20} color="primary" />
            <View style={styles.flex}>
              <AppText size="sm" weight="bold">{s.title}</AppText>
              <AppText size="xs" color="gray700">{s.body}</AppText>
            </View>
          </View>
        ))}
      </View>
      <AppText size="xs" color="inkDim">Privacy notice version {NOTICE_VERSION}, {NOTICE_DATE}.</AppText>
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  card: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.lg, gap: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
})
