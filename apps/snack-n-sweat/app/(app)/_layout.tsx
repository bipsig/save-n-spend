import { useRef } from 'react'
import { Redirect, Stack, router, useGlobalSearchParams, usePathname, useSegments } from 'expo-router'
import ScreenErrorBoundary from '@/components/shell/ScreenErrorBoundary'
import { type NoticeHold, holdNoticeBack, noticeBack } from '@/lib/notice'
import { useReminderBridge } from '@/lib/reminderSchedule'
import { useSession } from '@/store/session'
import { useColors } from '@/theme'

/** The only signed-in screens reachable while a newer notice waits for an answer. */
const NOTICE_ROUTES = new Set(['notice', 'delete-account'])

// Signed-in screens. Signing out lands on Welcome; a newer notice comes before anything else.
export default function AppLayout() {
  const c = useColors()
  // Signed in only: plans the week's reminders and opens a tapped one once the lock is gone.
  useReminderBridge()
  const status = useSession((s) => s.status)
  const consentCurrent = useSession((s) => s.consentCurrent)
  const segments = useSegments() as string[]
  const pathname = usePathname()
  const params = useGlobalSearchParams()
  const noticeHold = useRef<NoticeHold>(null)
  if (consentCurrent) noticeHold.current = null
  if (status !== 'authed') return <Redirect href="/welcome" />
  if (!consentCurrent && !NOTICE_ROUTES.has(segments[segments.length - 1] ?? '')) {
    noticeHold.current = holdNoticeBack(noticeHold.current, noticeBack(pathname, params))
    const { back } = noticeHold.current
    return <Redirect href={{ pathname: '/notice', params: back ? { back } : {} }} />
  }
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}
      // A pushed screen that throws is replaced in place; "Go to Today" pops back to the tabs,
      // which come back on whichever tab was last open, so it then switches to Today.
      screenLayout={({ children, navigation, route }) => (
        <ScreenErrorBoundary routeName={route.name} onHome={() => {
          if (navigation.canGoBack()) {
            (navigation as { popToTop?: () => void }).popToTop?.()
            router.navigate('/today')
          }
          else router.replace('/today')
        }}>
          {children}
        </ScreenErrorBoundary>
      )}
    >
      <Stack.Screen name="food-entry" options={{ presentation: 'modal' }} />
      <Stack.Screen name="dish-picker" options={{ presentation: 'modal' }} />
      <Stack.Screen name="workout-entry" options={{ presentation: 'modal' }} />
    </Stack>
  )
}
