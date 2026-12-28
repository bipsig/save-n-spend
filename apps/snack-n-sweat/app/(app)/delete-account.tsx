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

// Delete account closes it and erases nothing, as in Save n Spend: signing in again reopens it.
// Two taps, the password and a hold: the password stops someone holding an unlocked phone from
// closing it.
export default function DeleteAccount() {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const close = async () => {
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
      footer={<HoldButton label={busy ? 'Deleting...' : 'Hold to delete'} onHeld={() => void close()} disabled={!password || busy} />}
    >
      <AppText size="sm" color="gray700">
        You'll be signed out on every phone. Nothing is erased: sign in again with the same email and password and every meal, workout, weight and goal comes back as it was.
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
