import { useState } from 'react'
import { StyleSheet } from 'react-native'
import Screen from '@/components/shell/Screen'
import { AppText } from '@/components/ui/AppText'
import HoldButton from '@/components/ui/HoldButton'
import Input from '@/components/ui/Input'
import { deleteAccount } from '@/lib/account'
import { messageOf } from '@/lib/api/error'
import { haptics } from '@/lib/haptics'
import { spacing } from '@/theme'

// Withdraw consent: delete the account and erase everything (design 2.8). Two taps, the
// password and a hold: the password stops someone holding an unlocked phone from erasing it.
export default function DeleteAccount() {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const erase = async () => {
    setError(null)
    setBusy(true)
    try {
      await deleteAccount(password)
    }
    catch (err) {
      haptics.error()
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <Screen
      title="Delete account"
      back
      footer={<HoldButton label={busy ? 'Deleting...' : 'Hold to delete'} onHeld={() => void erase()} disabled={!password || busy} />}
    >
      <AppText size="sm" color="gray700">
        Deletes your Snack n Sweat account and erases every meal, workout, weight, water entry and goal. It can't be undone.
      </AppText>
      <AppText size="sm" color="gray700">
        A Save n Spend account with the same email is a different account and is not touched.
      </AppText>
      <Input label="Password" placeholder="Your Snack n Sweat password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" textContentType="password" />
      {error && <AppText size="sm" weight="bold" color="danger" style={styles.error}>{error}</AppText>}
    </Screen>
  )
}

const styles = StyleSheet.create({
  error: { marginTop: spacing.xs },
})
