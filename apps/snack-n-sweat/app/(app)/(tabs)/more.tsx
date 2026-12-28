import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import TabHeader from '@/components/shell/TabHeader'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import Toggle from '@/components/ui/Toggle'
import { signOut } from '@/lib/account'
import type { IconName } from '@/lib/icons'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { radius, spacing, useColors } from '@/theme'

const Row = ({ icon, label, onPress, danger }: { icon: IconName; label: string; onPress: () => void; danger?: boolean }) => (
  <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
    <Icon name={icon} size={22} color={danger ? 'danger' : 'inkSecondary'} />
    <AppText size="sm" weight="semibold" color={danger ? 'danger' : 'ink'} style={styles.flex}>{label}</AppText>
    <Icon name="chevronRight" size={20} color="gray500" />
  </Pressable>
)

// More (design 2.1): privacy mode, Goals, Account, sign out.
export default function More() {
  const c = useColors()
  const user = useSession((s) => s.user)
  const privacyMode = useSettings((s) => s.privacyMode)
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
          <Row icon="signOut" label="Sign out" onPress={() => void signOut()} />
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: spacing.xl, paddingTop: spacing.md, gap: spacing.lg, paddingBottom: 120 },
  card: { borderRadius: radius.lg, borderWidth: 1, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingVertical: spacing.sm },
})
