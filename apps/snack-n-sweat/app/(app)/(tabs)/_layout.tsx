import { Tabs } from 'expo-router'
import ScreenErrorBoundary from '@/components/shell/ScreenErrorBoundary'
import Icon from '@/components/ui/Icon'
import type { IconName } from '@/lib/icons'
import { haptics } from '@/lib/haptics'
import { useColors } from '@/theme'

const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: 'today', title: 'Today', icon: 'today' },
  { name: 'food', title: 'Food', icon: 'food' },
  { name: 'progress', title: 'Progress', icon: 'progress' },
  { name: 'more', title: 'More', icon: 'more' },
]

// Today, Food, Progress, More (design 2.1).
export default function TabsLayout() {
  const c = useColors()
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // As in Save n Spend: a tab switch is instant, the label 11/600, inactive in inkDim.
        animation: 'none',
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.inkDim,
        tabBarStyle: { backgroundColor: c.tabBar, borderTopColor: 'rgba(255,220,200,0.09)' },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        sceneStyle: { backgroundColor: c.bg },
      }}
      screenListeners={{ tabPress: () => haptics.select() }}
      // A tab that throws is replaced in place; the tab bar stays, so another tab is one tap away.
      screenLayout={({ children, navigation, route }) => (
        <ScreenErrorBoundary routeName={route.name} onHome={() => navigation.navigate('today')}>{children}</ScreenErrorBoundary>
      )}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarIcon: ({ focused }) => <Icon name={t.icon} size={24} color={focused ? 'primary' : 'inkDim'} />,
          }}
        />
      ))}
    </Tabs>
  )
}
