import { useEffect } from 'react'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { QueryClientProvider } from '@tanstack/react-query'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import Toast from '@/components/shell/Toast'
import WakeGate from '@/components/shell/WakeGate'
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
          <StatusBar style="light" />
          <WakeGate>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />
          </WakeGate>
          <Toast />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
