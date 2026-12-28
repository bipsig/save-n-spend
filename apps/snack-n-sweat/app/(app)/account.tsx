import { StyleSheet } from 'react-native'
import { router } from 'expo-router'
import Card from '@/components/data/Card'
import SettingsRow from '@/components/rows/SettingsRow'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import { signOut } from '@/lib/account'
import { useSession } from '@/store/session'
import { spacing } from '@/theme'

// Settings > Account (design 2.8, mockup 09): who is signed in, the time zone, the password,
// and the two ways out. Delete account sits alone in its own card, as Save n Spend's Log out does.
export default function Account() {
  const user = useSession((s) => s.user)
  if (!user) return null
  const since = new Date(user.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: user.timeZone })
  return (
    <ScreenScaffold title="Account" back peek={false}>
      <Card padded={false} style={styles.group}>
        <SettingsRow kind="value" first icon="mail" tint="blue" label="Email" value={user.email} />
        {user.name && <SettingsRow kind="value" icon="account" tint="orange" label="Name" value={user.name} />}
        <SettingsRow kind="value" icon="globe" tint="teal" label="Time zone" value={user.timeZone} onPress={() => router.push('/time-zone')} />
      </Card>
      <AppText size="xs" color="inkDim" style={styles.note}>Member since {since} · notice version {user.consent.noticeVersion}</AppText>
      <Card padded={false} style={styles.group}>
        <SettingsRow kind="nav" first icon="lock" tint="violet" label="Change password" onPress={() => router.push('/change-password')} />
        <SettingsRow kind="nav" icon="signOut" tint="amber" label="Sign out" sub="This phone only" onPress={() => void signOut()} />
      </Card>
      <Card padded={false} style={styles.group}>
        <SettingsRow kind="danger" first icon="delete" label="Delete account" onPress={() => router.push('/delete-account')} />
      </Card>
      <AppText size="xs" color="inkDim" style={styles.note}>Deleting signs you out on every phone and closes the account. Nothing is erased: sign in again to reopen it.</AppText>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  group: { paddingVertical: 2 },
  note: { paddingHorizontal: 2, marginTop: -spacing.sm },
})
