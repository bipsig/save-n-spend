import { StyleSheet, View } from 'react-native'
import Card from '@/components/data/Card'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import { NOTICE_DATE, NOTICE_SECTIONS, NOTICE_VERSION, POLICY_SECTIONS, type NoticeSection } from '@/lib/notice'
import { spacing } from '@/theme'

const Sections = ({ sections }: { sections: NoticeSection[] }) => (
  <Card style={styles.card}>
    {sections.map((s) => (
      <View key={s.title} style={styles.row} accessible accessibilityLabel={`${s.title}. ${s.body}`}>
        <Icon name={s.icon} size={16} container="square" containerSize={30} containerRadius={9} gradient="orange" />
        <View style={styles.text}>
          <AppText size="sm" weight="bold">{s.title}</AppText>
          <AppText size="xs" color="inkDim" style={styles.body}>{s.body}</AppText>
        </View>
      </View>
    ))}
  </Card>
)

// The privacy policy: the notice's sections word for word, then the detail (lib/notice.ts).
// At the root of app/, not under (app), so it opens signed out too: from Welcome and Sign up.
export default function PrivacyPolicy() {
  return (
    <ScreenScaffold title="Privacy policy" subtitle={`Notice version ${NOTICE_VERSION} · ${NOTICE_DATE}`} back peek={false}>
      <Sections sections={NOTICE_SECTIONS} />
      <View style={styles.group}>
        <Caps header>More detail</Caps>
        <Sections sections={POLICY_SECTIONS} />
      </View>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.md },
  text: { flex: 1, gap: 2 },
  body: { lineHeight: 18 },
  group: { gap: spacing.sm },
})
