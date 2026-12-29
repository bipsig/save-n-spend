import { StyleSheet } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { AppText } from './AppText'
import Icon from './Icon'
import PressableScale from './PressableScale'
import type { IconName } from '@/lib/icons'
import type { ChipTint } from '@/theme'
import { colors, radius, spacing } from '@/theme'

type Props = {
  label: string
  icon: IconName
  tint: ChipTint
  selected: boolean
  onPress: () => void
}

// One choice in a grid of tiles (a workout's kind): a glass tile with a gradient chip and a
// label. Selected takes Chip's `active` trail: a primary hairline over a faint brand wash.
export default function OptionTile({ label, icon, tint, selected, onPress }: Props) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={[styles.tile, selected && styles.selected]}
    >
      <LinearGradient
        colors={selected ? [colors.primarySoft, 'rgba(240,96,60,0.06)'] : [colors.line, 'rgba(255,220,200,0.035)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.6, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <Icon name={icon} size={17} containerSize={34} containerRadius={11} container="square" gradient={tint} />
      <AppText size="xs" weight="bold" color={selected ? 'primary' : 'ink'} numberOfLines={1}>{label}</AppText>
    </PressableScale>
  )
}

const styles = StyleSheet.create({
  tile: {
    width: '22%',
    flexGrow: 1,
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    overflow: 'hidden',
  },
  selected: { borderColor: colors.primary },
})
