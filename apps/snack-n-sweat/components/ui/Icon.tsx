import { StyleSheet, View } from 'react-native'
import { MaterialIcons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { iconMap } from '@/lib/icons'
import type { IconName } from '@/lib/icons'
import { chipGlow, chipGradients, chipInk, chipTintFor, colors, radius } from '@/theme'
import type { ChipTint, ColorToken } from '@/theme'

type Props = {
  name: IconName
  size?: number
  color?: ColorToken
  container?: 'none' | 'circle' | 'square'
  containerColor?: ColorToken
  /** A soft shadow in the container's colour. */
  glow?: boolean
  /**
   * The gradient chip: a vivid gradient, a deep-ink glyph and a glow. A tint name, or a role
   * token (success, primary...) mapped to one. Overrides `containerColor`/`color`; needs a container.
   */
  gradient?: ChipTint | ColorToken
  /** The container's side. Defaults to the icon size and padding. */
  containerSize?: number
  /** The square's corner radius. */
  containerRadius?: number
}

// Decorative: the control or text beside it carries the label.
const Glyph = ({ name, size, color }: { name: IconName; size: number; color: string }) => (
  <MaterialIcons name={iconMap[name]} size={size} color={color} accessibilityElementsHidden importantForAccessibility="no" />
)

const Icon = ({
  name,
  size = 24,
  color = 'ink',
  container = 'none',
  containerColor = 'accentSoft',
  glow = false,
  gradient,
  containerSize,
  containerRadius,
}: Props) => {
  if (container === 'none') return <Glyph name={name} size={size} color={colors[color]} />

  const borderRadius = container === 'circle' ? radius.full : containerRadius ?? radius.sm
  const box = containerSize ?? Math.round(size * 1.8)

  if (gradient) {
    const tint: ChipTint = gradient in chipGradients ? (gradient as ChipTint) : chipTintFor(gradient)
    return (
      <View
        style={[
          styles.container,
          {
            width: box,
            height: box,
            borderRadius,
            shadowColor: chipGlow[tint],
            shadowOpacity: 0.45,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 5 },
            elevation: 8,
          },
        ]}
      >
        <LinearGradient
          colors={[...chipGradients[tint]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.8, y: 1 }}
          style={[StyleSheet.absoluteFill, { borderRadius }]}
        />
        <Glyph name={name} size={size} color={chipInk[tint]} />
      </View>
    )
  }

  return (
    <View
      style={[
        styles.container,
        { width: box, height: box, backgroundColor: colors[containerColor], borderRadius },
        glow && {
          shadowColor: colors[containerColor],
          shadowOpacity: 0.55,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 4 },
          elevation: 8,
        },
      ]}
    >
      <Glyph name={name} size={size} color={colors[color]} />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', justifyContent: 'center' },
})

export default Icon
