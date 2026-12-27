import { Redirect, Stack, useSegments } from 'expo-router'
import { useSession } from '@/store/session'
import { useColors } from '@/theme'

/** The only signed-in screens reachable while a newer notice waits for an answer. */
const NOTICE_ROUTES = new Set(['notice', 'delete-account'])

// Signed-in screens. Signing out lands on Welcome; a newer notice comes before anything else.
export default function AppLayout() {
  const c = useColors()
  const status = useSession((s) => s.status)
  const consentCurrent = useSession((s) => s.consentCurrent)
  const segments = useSegments() as string[]
  if (status !== 'authed') return <Redirect href="/welcome" />
  if (!consentCurrent && !NOTICE_ROUTES.has(segments[segments.length - 1] ?? '')) return <Redirect href="/notice" />
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
      <Stack.Screen name="food-entry" options={{ presentation: 'modal' }} />
      <Stack.Screen name="dish-picker" options={{ presentation: 'modal' }} />
      <Stack.Screen name="workout-entry" options={{ presentation: 'modal' }} />
    </Stack>
  )
}
