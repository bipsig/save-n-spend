import { Pressable, StyleSheet, View } from 'react-native'
import type { PressableProps, ViewStyle } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { AppText } from './AppText'
import Icon from './Icon'
import type { IconName } from '@/lib/icons'
import { haptics } from '@/lib/haptics'
import { colors, gradients, radius, spacing, withAlpha } from '@/theme'

type Props = PressableProps & {
  label: string
  selected?: boolean
  /** The "trail" state: an outline, no fill, for a parent whose child is the real selection. */
  active?: boolean
  grow?: boolean
  icon?: IconName
  /** Truncate rather than wrap, for a chip in a fixed-width slot. */
  singleLine?: boolean
  /** Snack n Sweat's older prop: `sm` is the tighter chip in dense rows (units, minutes). */
  size?: 'sm' | 'md'
}

// Glass pill, hairline border, dim 600 text; selected = the brand gradient, white 700 text, glow.
const Chip = ({ label, selected = false, active = false, grow = false, icon, singleLine = false, size = 'md', disabled, onPress, ...rest }: Props) => {
  const tint = selected ? 'surface' : active ? 'primary' : 'inkDim'
  return (
    <Pressable
      // `selectionAsync`: a chip row is a set you move through.
      onPress={(event) => {
        haptics.select()
        onPress?.(event)
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled: !!disabled }}
      hitSlop={size === 'sm' ? 6 : undefined}
      style={({ pressed }) => [
        styles.base,
        size === 'sm' && styles.sm,
        grow ? styles.grow : styles.hug,
        {
          backgroundColor: selected ? 'transparent' : active ? withAlpha(colors.brandLight, 0.14) : colors.surface2,
          borderColor: selected ? 'transparent' : active ? colors.primary : colors.line,
          opacity: disabled ? 0.4 : pressed ? 0.85 : 1,
        },
        selected && styles.glow,
      ]}
      {...rest}
    >
      {selected && (
        <LinearGradient
          colors={[...gradients.brand]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.8, y: 1 }}
          style={[StyleSheet.absoluteFill, styles.gradient]}
          pointerEvents="none"
        />
      )}
      <View style={styles.content}>
        {icon && <Icon name={icon} size={14} color={tint} />}
        <AppText
          weight={selected || active ? 'bold' : 'semibold'}
          size={size === 'sm' ? 'xs' : 'sm'}
          color={tint}
          style={styles.label}
          numberOfLines={singleLine ? 1 : undefined}
        >
          {label}
        </AppText>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1,
    borderRadius: radius.full,
    paddingVertical: 10,
    paddingHorizontal: spacing.lg,
    overflow: 'hidden',
  } as ViewStyle,
  sm: { paddingVertical: 7, paddingHorizontal: spacing.md },
  gradient: { borderRadius: radius.full },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  hug: { alignSelf: 'flex-start' },
  grow: { flex: 1, alignItems: 'center' },
  label: { textAlign: 'center' },
  glow: {
    shadowColor: colors.glow,
    shadowOpacity: 0.4,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
})

export default Chip
