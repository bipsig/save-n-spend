import { useState } from 'react'
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import TabHeader from '@/components/shell/TabHeader'
import ExportSheet from '@/components/sheets/ExportSheet'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import Toggle from '@/components/ui/Toggle'
import { signOut } from '@/lib/account'
import type { IconName } from '@/lib/icons'
import { DATA_REQUEST_EMAIL } from '@/lib/notice'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { radius, spacing, useColors } from '@/theme'

const Row = ({ icon, label, sub, onPress, danger }: { icon: IconName; label: string; sub?: string; onPress: () => void; danger?: boolean }) => (
  <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={sub ? `${label}, ${sub}` : label} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
    <Icon name={icon} size={22} color={danger ? 'danger' : 'inkSecondary'} />
    <View style={styles.flex}>
      <AppText size="sm" weight="semibold" color={danger ? 'danger' : 'ink'}>{label}</AppText>
      {sub && <AppText size="xs" color="gray700">{sub}</AppText>}
    </View>
    <Icon name="chevronRight" size={20} color="gray500" />
  </Pressable>
)

// More (design 2.1, mockup 09): privacy mode, Goals, Account, export, where the figures come
// from, data requests, sign out.
export default function More() {
  const c = useColors()
  const user = useSession((s) => s.user)
  const privacyMode = useSettings((s) => s.privacyMode)
  const [exporting, setExporting] = useState(false)
  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: c.bg }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.body}>
        <TabHeader title="More" overline={user?.email} />
        <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
          <View style={styles.row}>
            <Icon name="privacy" size={22} color="inkSecondary" />
            <View style={styles.flex}>
              <AppText size="sm" weight="semibold">Privacy mode</AppText>
              <AppText size="xs" color="gray700">Hides every figure on this phone. Tap a hidden figure to peek.</AppText>
            </View>
            <Toggle value={privacyMode} onValueChange={(on) => useSettings.getState().setPrivacyMode(on)} label="Privacy mode" />
          </View>
        </View>
        <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
          <Row icon="goals" label="Goals" onPress={() => router.push('/goals')} />
          <Row icon="account" label="Account" onPress={() => router.push('/account')} />
        </View>
        <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
          <Row icon="export" label="Export my data" sub="JSON or CSV, to your share sheet" onPress={() => setExporting(true)} />
          <Row icon="info" label="About the figures" sub="USDA FoodData Central, our recipes, 2024 Adult Compendium" onPress={() => router.push('/about')} />
          <Row icon="mail" label="Data requests" sub={`${DATA_REQUEST_EMAIL} · answered within 90 days`} onPress={() => void Linking.openURL(`mailto:${DATA_REQUEST_EMAIL}?subject=Snack%20n%20Sweat%20data%20request`)} />
        </View>
        <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
          <Row icon="signOut" label="Sign out" onPress={() => void signOut()} />
        </View>
      </ScrollView>
      <ExportSheet visible={exporting} onClose={() => setExporting(false)} />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: spacing.xl, paddingTop: spacing.md, gap: spacing.lg, paddingBottom: 120 },
  card: { borderRadius: radius.lg, borderWidth: 1, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingVertical: spacing.sm },
})
