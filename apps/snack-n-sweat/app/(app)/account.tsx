import { Pressable, StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import Screen from '@/components/shell/Screen'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import { signOut } from '@/lib/account'
import type { IconName } from '@/lib/icons'
import { useSession } from '@/store/session'
import { radius, spacing, useColors } from '@/theme'

const Line = ({ label, value, onPress }: { label: string; value: string; onPress?: () => void }) => (
  <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.line, pressed && { opacity: 0.7 }]} accessible accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={`${label}, ${value}`}>
    <AppText size="sm" color="gray700" style={styles.flex}>{label}</AppText>
    <AppText size="sm" weight="semibold" numberOfLines={1} style={styles.value}>{value}</AppText>
    {onPress && <Icon name="chevronRight" size={20} color="gray500" />}
  </Pressable>
)

const Action = ({ icon, label, onPress, danger }: { icon: IconName; label: string; onPress: () => void; danger?: boolean }) => (
  <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.line, pressed && { opacity: 0.7 }]}>
    <Icon name={icon} size={22} color={danger ? 'danger' : 'inkSecondary'} />
    <AppText size="sm" weight="semibold" color={danger ? 'danger' : 'ink'} style={styles.flex}>{label}</AppText>
    <Icon name="chevronRight" size={20} color="gray500" />
  </Pressable>
)

// Settings > Account (design 2.8, mockup 09): who is signed in, the time zone, the password,
// and the two ways out.
export default function Account() {
  const c = useColors()
  const user = useSession((s) => s.user)
  if (!user) return null
  const since = new Date(user.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: user.timeZone })
  return (
    <Screen title="Account" back>
      <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
        <Line label="Email" value={user.email} />
        {user.name && <Line label="Name" value={user.name} />}
        <Line label="Time zone" value={user.timeZone} onPress={() => router.push('/time-zone')} />
      </View>
      <AppText size="xs" color="inkDim">Member since {since} · notice version {user.consent.noticeVersion}</AppText>
      <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
        <Action icon="lock" label="Change password" onPress={() => router.push('/change-password')} />
        <Action icon="signOut" label="Sign out" onPress={() => void signOut()} />
        <Action icon="delete" label="Delete account" danger onPress={() => router.push('/delete-account')} />
      </View>
      <AppText size="xs" color="inkDim">Deleting signs you out on every phone and closes the account. Nothing is erased: sign in again to reopen it.</AppText>
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: radius.lg, borderWidth: 1, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52 },
  value: { maxWidth: '65%' },
})
