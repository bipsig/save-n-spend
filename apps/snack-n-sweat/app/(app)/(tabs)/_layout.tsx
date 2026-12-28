import { Tabs } from 'expo-router'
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
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.gray500,
        tabBarStyle: { backgroundColor: c.tabBar, borderTopColor: c.line },
        tabBarLabelStyle: { fontWeight: '700' },
        sceneStyle: { backgroundColor: c.bg },
      }}
      screenListeners={{ tabPress: () => haptics.select() }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarIcon: ({ focused }) => <Icon name={t.icon} size={24} color={focused ? 'primary' : 'gray500'} />,
          }}
        />
      ))}
    </Tabs>
  )
}
