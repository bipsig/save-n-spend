import { useEffect } from 'react'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { QueryClientProvider } from '@tanstack/react-query'
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import Toast from '@/components/shell/Toast'
import WakeGate from '@/components/shell/WakeGate'
import KeyboardDoneBar from '@/components/ui/KeyboardDoneBar'
import { boot } from '@/lib/boot'
import { queryClient } from '@/lib/query/useApiQuery'
import { useColors } from '@/theme'

export default function RootLayout() {
  const c = useColors()
  useEffect(() => {
    void boot()
  }, [])
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.bg }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <BottomSheetModalProvider>
            <StatusBar style="light" />
            <WakeGate>
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />
            </WakeGate>
          </BottomSheetModalProvider>
          {/* Outside the sheet provider, as in Save n Spend: gorhom draws its sheets after the
              provider's children, so a toast inside would sit under an open sheet. */}
          <Toast />
          {/* Once for the app: iOS finds the Done bar by its id from every field. */}
          <KeyboardDoneBar />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
