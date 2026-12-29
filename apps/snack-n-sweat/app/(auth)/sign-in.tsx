import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import BackButton from '@/components/shell/BackButton'
import Logomark from '@/components/shell/Logomark'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import FormError from '@/components/ui/FormError'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import PressableScale from '@/components/ui/PressableScale'
import { signIn } from '@/lib/account'
import { messageOf } from '@/lib/api/error'
import { haptics } from '@/lib/haptics'
import { mailUs } from '@/lib/mail'
import { canSignIn } from '@/lib/signUp'
import { spacing } from '@/theme'

// Sign in (mockup 08), with Save n Spend login's logomark header. Wrong details show the
// server's own sentence.
export default function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    setError(null)
    setBusy(true)
    try {
      await signIn(email, password)
    }
    catch (err) {
      haptics.error()
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <ScreenScaffold
      header={
        <View>
          <View style={styles.backRow}><BackButton /></View>
          <View style={styles.authhead}>
            <Logomark />
            <AppText size="2xl" weight="black" accessibilityRole="header">Welcome back</AppText>
            <AppText color="inkDim">Sign in to Snack n Sweat</AppText>
          </View>
        </View>
      }
    >
      <Input label="Email" placeholder="you@example.com" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" />
      <Input
        label="Password"
        placeholder="Your password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry={!show}
        autoCapitalize="none"
        textContentType="password"
        onSubmitEditing={() => canSignIn(email, password) && void submit()}
        rightSlot={
          <PressableScale onPress={() => setShow((s) => !s)} scaleTo={0.88} hitSlop={8} accessibilityLabel={show ? 'Hide password' : 'Show password'}>
            <Icon name={show ? 'eyeOff' : 'eye'} size={20} color="inkDim" />
          </PressableScale>
        }
      />
      <Button label="Sign in" onPress={() => void submit()} disabled={!canSignIn(email, password)} loading={busy} />
      <FormError message={error} />
      <Button label="Create an account instead" variant="ghost" size="sm" onPress={() => router.replace('/sign-up')} />
      <PressableScale onPress={() => void mailUs('Snack n Sweat password')} scaleTo={0.98} accessibilityRole="link">
        <AppText size="xs" color="inkDim" style={styles.center}>
          Forgot your password? <AppText size="xs" weight="bold" color="primary">Email us.</AppText> This is not your Save n Spend password unless you chose the same one.
        </AppText>
      </PressableScale>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  backRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  authhead: { alignItems: 'center', gap: spacing.xs, paddingTop: spacing.sm, paddingBottom: spacing.sm },
  center: { textAlign: 'center' },
})
