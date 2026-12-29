import { StyleSheet, View } from 'react-native'
import Card from '@/components/data/Card'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import type { IconName } from '@/lib/icons'
import { NOTICE_DATE, NOTICE_VERSION } from '@/lib/notice'
import type { ChipTint } from '@/theme'
import { spacing } from '@/theme'

const SOURCES: { icon: IconName; tint: ChipTint; title: string; body: string }[] = [
  { icon: 'meal', tint: 'orange', title: 'Food', body: 'USDA FoodData Central (public domain), and Snack n Sweat recipe estimates for dishes it lacks, worked out from their ingredients. A figure you correct and keep is your own and is used only for you.' },
  { icon: 'burned', tint: 'amber', title: 'Calories burned', body: 'The 2024 Adult Compendium of Physical Activities: the activity\'s MET value × your latest weight × the time. Without a weight there is no estimate.' },
  { icon: 'info', tint: 'blue', title: 'All figures are estimates', body: 'Portions, recipes and bodies vary, so every kcal figure is an estimate and not medical advice. Burned calories are shown beside what you ate and never taken off it.' },
]

// Settings > About the figures (design 2.8): where every number comes from, and the notice version.
export default function About() {
  return (
    <ScreenScaffold title="About the figures" back peek={false}>
      <Card style={styles.card}>
        {SOURCES.map((s) => (
          <View key={s.title} style={styles.row} accessible accessibilityLabel={`${s.title}. ${s.body}`}>
            <Icon name={s.icon} size={17} containerSize={34} containerRadius={11} container="square" gradient={s.tint} />
            <View style={styles.flex}>
              <AppText size="sm" weight="bold">{s.title}</AppText>
              <AppText size="xs" color="inkDim">{s.body}</AppText>
            </View>
          </View>
        ))}
      </Card>
      <AppText size="xs" color="inkDim" style={styles.note}>Privacy notice version {NOTICE_VERSION}, {NOTICE_DATE}.</AppText>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  card: { gap: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  note: { paddingHorizontal: 2 },
})
