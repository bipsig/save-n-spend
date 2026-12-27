import { useState } from 'react'
import Screen from '@/components/shell/Screen'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import { deleteAccount } from '@/lib/account'
import { messageOf } from '@/lib/api/error'
import { haptics } from '@/lib/haptics'

// Withdraw consent: delete the account and erase everything (design 2.8). The password stops
// someone holding an unlocked phone from erasing it.
export default function DeleteAccount() {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const erase = async () => {
    setError(null)
    setBusy(true)
    try {
      await deleteAccount(password)
      haptics.heavy()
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
      footer={<Button label="Delete account and erase" variant="danger" onPress={() => void erase()} disabled={!password} loading={busy} />}
    >
      <AppText size="sm" color="gray700">
        Deletes your Snack n Sweat account and erases every meal, workout, weight and goal. It can't be undone. A Save n Spend account with the same email is a different account and is not touched.
      </AppText>
      <Input label="Password" placeholder="Your Snack n Sweat password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" textContentType="password" />
      {error && <AppText size="sm" weight="bold" color="danger">{error}</AppText>}
    </Screen>
  )
}
