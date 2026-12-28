import { Pressable, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Animated, { FadeIn } from 'react-native-reanimated'
import { AppText } from './AppText'
import { haptics } from '@/lib/haptics'
import { gradients, touchTarget, useColors } from '@/theme'

type Segment<T extends string> = {
  key: T
  label: string
  /** What VoiceOver says when the label is short ("1M" → "1 month"). */
  accessibilityLabel?: string
}

type Props<T extends string> = {
  segments: Segment<T>[]
  value: T
  onChange: (key: T) => void
  size?: 'md' | 'sm'
  accessibilityLabel?: string
}

// Heights before the slop: md 36, sm 28. The slop makes each 44.
const SIZE = {
  md: { padV: 9, text: 'sm' as const, slop: (touchTarget - 36) / 2 },
  sm: { padV: 6, text: 'xs' as const, slop: (touchTarget - 28) / 2 },
}

// Pick one of up to four; longer sets are Chips.
const SegmentedControl = <T extends string>({ segments, value, onChange, size = 'md', accessibilityLabel }: Props<T>) => {
  const c = useColors()
  const s = SIZE[size]
  return (
    <View
      style={[styles.track, { backgroundColor: c.surface2, borderColor: c.line }]}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
    >
      {segments.map((segment) => {
        const selected = segment.key === value
        return (
          <Pressable
            key={segment.key}
            onPress={() => {
              if (selected) return
              haptics.select()
              onChange(segment.key)
            }}
            hitSlop={{ top: s.slop, bottom: s.slop }}
            accessibilityRole="tab"
            accessibilityLabel={segment.accessibilityLabel ?? segment.label}
            accessibilityState={{ selected }}
            style={[styles.segment, { paddingVertical: s.padV }, selected && { ...styles.on, shadowColor: c.glow }]}
          >
            {selected && (
              <Animated.View entering={FadeIn.duration(160)} style={styles.fill}>
                <LinearGradient colors={[...gradients.brand]} start={{ x: 0, y: 0 }} end={{ x: 0.9, y: 1 }} style={styles.fill} />
              </Animated.View>
            )}
            <AppText size={s.text} weight={selected ? 'bold' : 'semibold'} color={selected ? 'onBrand' : 'inkDim'} numberOfLines={1}>
              {segment.label}
            </AppText>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', padding: 4, borderRadius: 999, borderWidth: 1, gap: 4 },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  on: { shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 6 },
  fill: { ...StyleSheet.absoluteFillObject, borderRadius: 999 },
})

export default SegmentedControl
