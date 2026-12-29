import { useState } from 'react'
import { router } from 'expo-router'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import FormError from '@/components/ui/FormError'
import Input from '@/components/ui/Input'
import PasswordMeter from '@/components/ui/PasswordMeter'
import { changePassword } from '@/lib/account'
import { messageOf } from '@/lib/api/error'
import { haptics } from '@/lib/haptics'
import { passwordProblem } from '@/lib/signUp'
import { toast } from '@/store/toast'

// Settings > Account > Change password (design 2.8). The server signs every other phone out and
// hands this one a new pair, so it stays signed in.
export default function ChangePassword() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const problem = passwordProblem(next) ?? (next && next === current ? 'Pick a password different from the current one' : null)
  const ready = !!current && !!next && !problem

  const submit = async () => {
    setError(null)
    setBusy(true)
    try {
      await changePassword(current, next)
      toast.success('Password changed. Other phones are signed out')
      router.back()
    }
    catch (err) {
      haptics.error()
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <ScreenScaffold
      title="Change password"
      back
      peek={false}
      footer={
        <>
          <FormError message={error} />
          <Button label="Change password" onPress={() => void submit()} disabled={!ready} loading={busy} />
        </>
      }
    >
      <Input label="Current password" value={current} onChangeText={setCurrent} secureTextEntry autoCapitalize="none" textContentType="password" autoFocus />
      <Input label="New password" value={next} onChangeText={setNext} secureTextEntry autoCapitalize="none" textContentType="newPassword" error={next ? (problem ?? undefined) : undefined} />
      <PasswordMeter password={next} />
      <AppText size="xs" color="inkDim">Every other phone signed in to this account is signed out. This one stays signed in.</AppText>
    </ScreenScaffold>
  )
}
