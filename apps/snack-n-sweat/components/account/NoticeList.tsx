import { StyleSheet, View } from 'react-native'
import Card from '@/components/data/Card'
import { AppText } from '@/components/ui/AppText'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import { NOTICE_SECTIONS } from '@/lib/notice'
import { spacing } from '@/theme'

// "Before you start": the notice in short sections (design 2.2, mockup 08), each with its chip.
export default function NoticeList() {
  return (
    <View style={styles.wrap}>
      <Caps header>Before you start</Caps>
      <Card style={styles.card}>
        {NOTICE_SECTIONS.map((s) => (
          <View key={s.title} style={styles.row} accessible accessibilityLabel={`${s.title}. ${s.body}`}>
            <Icon name={s.icon} size={16} containerSize={30} containerRadius={9} container="square" gradient="orange" />
            <View style={styles.text}>
              <AppText size="sm" weight="bold">{s.title}</AppText>
              <AppText size="xs" color="inkDim">{s.body}</AppText>
            </View>
          </View>
        ))}
      </Card>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  card: { gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.md },
  text: { flex: 1, gap: 2 },
})
