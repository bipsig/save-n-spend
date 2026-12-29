import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import NoticeList from '@/components/account/NoticeList'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Checkbox from '@/components/ui/Checkbox'
import FormError from '@/components/ui/FormError'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import PasswordMeter from '@/components/ui/PasswordMeter'
import PressableScale from '@/components/ui/PressableScale'
import { signUp } from '@/lib/account'
import { messageOf } from '@/lib/api/error'
import { haptics } from '@/lib/haptics'
import { NOTICE_DATE, NOTICE_VERSION } from '@/lib/notice'
import { canSignUp, emailProblem, nameProblem, passwordProblem } from '@/lib/signUp'
import { spacing } from '@/theme'

// Create account with the notice and two unticked boxes (design 2.2, mockup 08).
export default function SignUp() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [adult, setAdult] = useState(false)
  const [agree, setAgree] = useState(false)
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fields = { email, password, name, adult, agree }

  const submit = async () => {
    setError(null)
    setBusy(true)
    try {
      await signUp(fields)
    }
    catch (err) {
      haptics.error()
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <ScreenScaffold
      title="Create account"
      back
      peek={false}
      footer={
        <>
          <FormError message={error} />
          <Button label="Create account" onPress={() => void submit()} disabled={!canSignUp(fields)} loading={busy} />
          <AppText size="xs" color="inkDim" style={styles.center}>Notice version {NOTICE_VERSION} · {NOTICE_DATE}</AppText>
        </>
      }
    >
      <Input label="Email" placeholder="you@example.com" value={email} onChangeText={setEmail} error={emailProblem(email) ?? undefined} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" />
      <View style={styles.gap}>
        <Input
          label="Password"
          placeholder="At least 8 characters"
          value={password}
          onChangeText={setPassword}
          error={passwordProblem(password) ?? undefined}
          secureTextEntry={!show}
          autoCapitalize="none"
          textContentType="newPassword"
          rightSlot={
            <PressableScale onPress={() => setShow((s) => !s)} scaleTo={0.88} hitSlop={8} accessibilityLabel={show ? 'Hide password' : 'Show password'}>
              <Icon name={show ? 'eyeOff' : 'eye'} size={20} color="inkDim" />
            </PressableScale>
          }
        />
        <PasswordMeter password={password} />
      </View>
      <Input label="Name (optional)" placeholder="What should we call you?" value={name} onChangeText={setName} error={nameProblem(name) ?? undefined} textContentType="givenName" />
      <NoticeList />
      <AppText size="xs" weight="bold" color="primary" onPress={() => router.push('/privacy-policy')} accessibilityRole="link">Read the full privacy policy</AppText>
      <View style={styles.ticks}>
        <Checkbox label="I'm 18 or older" checked={adult} onChange={setAdult} />
        <Checkbox label="I agree to Snack n Sweat keeping my entries for this purpose" checked={agree} onChange={setAgree} />
      </View>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  gap: { gap: spacing.sm },
  ticks: { gap: spacing.xs },
  center: { textAlign: 'center' },
})
