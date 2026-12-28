import { Pressable, StyleSheet, View } from 'react-native'
import type { PressableProps } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { AppText } from './AppText'
import Icon from './Icon'
import type { IconName } from '@/lib/icons'
import { haptics } from '@/lib/haptics'
import { gradients, radius, spacing, useColors } from '@/theme'

type Props = PressableProps & {
  label: string
  selected?: boolean
  icon?: IconName
  size?: 'sm' | 'md'
}

// A pill in a set of choices: quiet when off, the brand gradient with white text when on.
const Chip = ({ label, selected = false, icon, size = 'md', disabled, onPress, ...rest }: Props) => {
  const c = useColors()
  const tint = selected ? 'onBrand' : 'inkSecondary'
  return (
    <Pressable
      onPress={(event) => {
        haptics.select()
        onPress?.(event)
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled: !!disabled }}
      hitSlop={size === 'sm' ? 8 : 4}
      style={({ pressed }) => [
        styles.base,
        size === 'sm' ? styles.sm : styles.md,
        {
          backgroundColor: selected ? 'transparent' : c.surface2,
          borderColor: selected ? 'transparent' : c.line,
          opacity: disabled ? 0.4 : pressed ? 0.85 : 1,
        },
        selected && { ...styles.glow, shadowColor: c.glow },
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
        <AppText weight={selected ? 'bold' : 'semibold'} size={size === 'sm' ? 'xs' : 'sm'} color={tint}>
          {label}
        </AppText>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: { borderWidth: 1, borderRadius: radius.full, alignSelf: 'flex-start' },
  md: { paddingVertical: 8, paddingHorizontal: 14 },
  sm: { paddingVertical: 6, paddingHorizontal: 11 },
  gradient: { borderRadius: radius.full },
  glow: { shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 4 },
  content: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
})

export default Chip
