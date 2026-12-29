import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { AppText } from './AppText'
import { colors, radius, spacing } from '@/theme'
import type { ColorToken } from '@/theme'

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral'
type Size = 'sm' | 'md'

type Props = {
  label: string
  /** One of five tones: bright text on a soft fill. */
  tone?: BadgeTone
  size?: Size
  /** `alignSelf: 'center'` beside a row's text. */
  style?: StyleProp<ViewStyle>
}

type Look = { soft: ColorToken; ink: ColorToken }

// Save n Spend's Badge, tones only (Snack n Sweat has no bill statuses). Sentence case, as the
// m3 mockups draw it; Save n Spend's upper-cases its label.
const toneColors: Record<BadgeTone, Look> = {
  success: { soft: 'successSoft', ink: 'success' },
  warning: { soft: 'warningSoft', ink: 'warning' },
  danger: { soft: 'dangerSoft', ink: 'danger' },
  info: { soft: 'infoSoft', ink: 'info' },
  neutral: { soft: 'surface2', ink: 'inkDim' },
}

const Badge = ({ label, tone = 'neutral', size = 'md', style }: Props) => {
  const c = toneColors[tone]
  return (
    <View style={[styles.base, size === 'sm' ? styles.sm : styles.md, { backgroundColor: colors[c.soft] }, tone === 'neutral' && styles.neutral, style]}>
      <AppText weight="black" size="xs" color={c.ink}>{label}</AppText>
    </View>
  )
}

const styles = StyleSheet.create({
  base: { alignSelf: 'flex-start', borderRadius: radius.full },
  sm: { paddingVertical: 2, paddingHorizontal: spacing.sm },
  md: { paddingVertical: spacing.xs, paddingHorizontal: spacing.md },
  neutral: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder },
})

export default Badge
