import { StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import { NOTICE_SECTIONS } from '@/lib/notice'
import { caps, gradients, radius, spacing, useColors } from '@/theme'

// "Before you start": the notice in short sections (design 2.2, mockup 08).
export default function NoticeList() {
  const c = useColors()
  return (
    <View style={styles.wrap}>
      <AppText weight="bold" color="inkDim" style={[caps.md, styles.caps]} accessibilityRole="header">Before you start</AppText>
      <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
        {NOTICE_SECTIONS.map((s) => (
          <View key={s.title} style={styles.row} accessible accessibilityLabel={`${s.title}. ${s.body}`}>
            <LinearGradient colors={[...gradients.brand]} style={styles.icon}>
              <Icon name={s.icon} size={16} color="onBrand" />
            </LinearGradient>
            <View style={styles.text}>
              <AppText size="sm" weight="bold">{s.title}</AppText>
              <AppText size="xs" color="gray700">{s.body}</AppText>
            </View>
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  caps: { textTransform: 'uppercase' },
  card: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.lg, gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.md },
  icon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
})
