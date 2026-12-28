import { Pressable, StyleSheet } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Icon from './Icon'
import { haptics } from '@/lib/haptics'
import { gradients, useColors } from '@/theme'

type Props = { label: string; onPress: () => void }

// The floating add button on Today and Food (mockup 02).
export default function Fab({ label, onPress }: Props) {
  const c = useColors()
  return (
    <Pressable
      onPress={() => {
        haptics.press()
        onPress()
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.wrap, { shadowColor: c.glow }, pressed && { transform: [{ scale: 0.95 }] }]}
    >
      <LinearGradient colors={[...gradients.brand]} style={styles.fab}>
        <Icon name="add" size={30} color="onBrand" />
      </LinearGradient>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', right: 20, bottom: 20, borderRadius: 30, shadowOpacity: 0.45, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  fab: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
})
