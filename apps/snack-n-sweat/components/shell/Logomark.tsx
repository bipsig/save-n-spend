import { StyleSheet } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Icon from '@/components/ui/Icon'
import { colors, gradients, spacing } from '@/theme'

// The app's mark on the signed-out screens: the brand-gradient square with the button glow, as
// Save n Spend draws it on login (inline there, `styles.logomark`).
export default function Logomark() {
  return (
    <LinearGradient colors={[...gradients.brand]} start={{ x: 0, y: 0 }} end={{ x: 0.8, y: 1 }} style={styles.logomark}>
      <Icon name="streak" size={32} color="onBrand" />
    </LinearGradient>
  )
}

const styles = StyleSheet.create({
  logomark: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
    shadowColor: colors.glow,
    shadowOpacity: 0.5,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
})
