import { Image, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { AppText } from './AppText'
import Icon from './Icon'
import { colors, radius, withAlpha } from '@/theme'
import type { ColorToken } from '@/theme'
import type { IconName } from '@/lib/icons'

const AVATAR_GRADIENT = [colors.brandLight, colors.glow] as const

type Size = 'sm' | 'md' | 'lg'

type Props = {
  size?: Size
  /** A photo. */
  uri?: string
  /** e.g. "SD". */
  initials?: string
  /** The glyph when there are no initials. */
  iconName?: IconName
  background?: ColorToken
  /** Colour of the initials or glyph. */
  textColor?: ColorToken
  /** The brand-gradient disc (overrides background). */
  gradient?: boolean
}

const diameters: Record<Size, number> = { sm: 36, md: 44, lg: 58 }

// A photo, else initials, else a glyph, on a disc with a soft halo in its own colour.
const Avatar = ({ size = 'md', uri, initials, iconName, background = 'accentSoft', textColor = 'primary', gradient = false }: Props) => {
  const d = diameters[size]
  const base = { width: d, height: d, borderRadius: radius.full }

  if (uri) return <Image source={{ uri }} style={base} />

  return (
    <View
      style={[
        base,
        styles.center,
        {
          backgroundColor: gradient ? 'transparent' : colors[background],
          shadowColor: gradient ? withAlpha(colors.glow, 0.9) : colors[background],
          shadowOpacity: 0.5,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 3 },
          elevation: 6,
        },
      ]}
    >
      {gradient && (
        <LinearGradient
          colors={[...AVATAR_GRADIENT]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.8, y: 1 }}
          style={[StyleSheet.absoluteFill, { borderRadius: radius.full }]}
          pointerEvents="none"
        />
      )}
      {initials ? (
        <AppText weight="bold" size={size === 'lg' ? 'lg' : 'sm'} color={gradient ? 'surface' : textColor}>
          {initials.slice(0, 2).toUpperCase()}
        </AppText>
      ) : (
        <Icon name={iconName ?? 'account'} size={d * 0.5} color={gradient ? 'surface' : textColor} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
})

export default Avatar
