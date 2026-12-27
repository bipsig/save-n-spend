import { useState } from 'react'
import { Linking, Pressable, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { router } from 'expo-router'
import Screen from '@/components/shell/Screen'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import { signIn } from '@/lib/account'
import { messageOf } from '@/lib/api/error'
import { haptics } from '@/lib/haptics'
import { DATA_REQUEST_EMAIL } from '@/lib/notice'
import { canSignIn } from '@/lib/signUp'
import { gradients, radius, spacing } from '@/theme'

// Sign in (mockup 08). Wrong details show the server's own sentence.
export default function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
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
    <Screen back>
      <View style={styles.top}>
        <LinearGradient colors={[...gradients.brand]} style={styles.mark}>
          <Icon name="streak" size={28} color="onBrand" />
        </LinearGradient>
        <AppText size="lg" weight="black" accessibilityRole="header">Welcome back</AppText>
        <AppText size="sm" color="gray700">Sign in to Snack n Sweat</AppText>
      </View>
      <Input label="Email" placeholder="you@example.com" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" />
      <Input label="Password" placeholder="Your password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" textContentType="password" onSubmitEditing={() => canSignIn(email, password) && void submit()} />
      {error && <AppText size="sm" weight="bold" color="danger" accessibilityLiveRegion="polite">{error}</AppText>}
      <Button label="Sign in" onPress={() => void submit()} disabled={!canSignIn(email, password)} loading={busy} />
      <Button label="Create an account instead" variant="ghost" size="sm" onPress={() => router.replace('/sign-up')} />
      <Pressable onPress={() => void Linking.openURL(`mailto:${DATA_REQUEST_EMAIL}?subject=Snack%20n%20Sweat%20password`)} accessibilityRole="link" style={styles.forgot}>
        <AppText size="xs" color="inkDim" style={styles.center}>
          Forgot your password? <AppText size="xs" weight="bold" color="primary">Email us.</AppText> This is not your Save n Spend password unless you chose the same one.
        </AppText>
      </Pressable>
    </Screen>
  )
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: spacing.xs, marginVertical: spacing.lg },
  mark: { width: 56, height: 56, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  forgot: { marginTop: spacing.xl },
  center: { textAlign: 'center' },
})
