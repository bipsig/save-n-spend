import { useEffect } from 'react'
import { AppState } from 'react-native'
import { Stack, router, useSegments, type ErrorBoundaryProps } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { QueryClientProvider } from '@tanstack/react-query'
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import AppLockGate from '@/components/shell/AppLockGate'
import CrashScreen from '@/components/shell/CrashScreen'
import ScreenErrorBoundary from '@/components/shell/ScreenErrorBoundary'
import Toast from '@/components/shell/Toast'
import WakeGate from '@/components/shell/WakeGate'
import WhatsNewHost from '@/components/whatsNew/WhatsNewHost'
import { boot } from '@/lib/boot'
import { installGlobalErrorHandler, screenPattern, setCurrentScreen } from '@/lib/errorReporting'
import { queryClient } from '@/lib/query/useApiQuery'
// Loaded here so sign-out clears the reminders whichever screen it starts from.
import '@/lib/reminderSchedule'
// Loaded here so the offline queue follows sign-in, sign-out and connectivity from launch on.
import '@/store/outbox'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { useColors } from '@/theme'

const leave = () => router.replace(useSession.getState().status === 'authed' ? '/today' : '/welcome')
const leaveLabel = () => (useSession.getState().status === 'authed' ? 'Go to Today' : 'Go to Welcome')

export default function RootLayout() {
  const c = useColors()
  const segments = useSegments() as string[]
  const screen = screenPattern(segments)
  useEffect(() => {
    installGlobalErrorHandler()
    void boot()
  }, [])
  useEffect(() => setCurrentScreen(screen), [screen])
  // The paused re-check runs only while the app is on screen.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => useConnectivity.getState().setForeground(state === 'active'))
    return () => sub.remove()
  }, [])
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.bg }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <BottomSheetModalProvider>
            <StatusBar style="light" />
            {/* Outside the wake gate, so a cold server never shows figures before the lock. */}
            <AppLockGate>
            <WakeGate>
              <Stack
                screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}
                // Signed-out screens and the policy get a crash boundary each; signed-in ones get
                // theirs from the (app) and tab layouts, nearer the screen.
                screenLayout={({ children, route }) => (
                  <ScreenErrorBoundary routeName={route.name} onHome={leave} homeLabel={leaveLabel()}>{children}</ScreenErrorBoundary>
                )}
              />
            </WakeGate>
            {/* Inside the sheet provider, since all it draws is a sheet. */}
            <WhatsNewHost />
            </AppLockGate>
          </BottomSheetModalProvider>
          {/* Outside the sheet provider, as in Save n Spend: gorhom draws its sheets after the
              provider's children, so a toast inside would sit under an open sheet. */}
          <Toast />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}

// The last resort, for a throw in this layout itself: it replaces the whole navigator, so
// leaving starts it afresh.
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <CrashScreen
      error={error}
      onRetry={() => void retry()}
      homeLabel={leaveLabel()}
      onHome={() => void retry().then(leave)}
    />
  )
}
