import { Redirect, Stack } from 'expo-router'
import { useSession } from '@/store/session'
import { useColors } from '@/theme'

// Signed-out screens. Signing in or up flips the session, and this sends the app on.
export default function AuthLayout() {
  const c = useColors()
  const status = useSession((s) => s.status)
  if (status === 'authed') return <Redirect href="/" />
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />
}
