import { Pressable, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Animated, { FadeIn } from 'react-native-reanimated'
import { AppText } from './AppText'
import { haptics } from '@/lib/haptics'
import { colors, gradients, touchTarget } from '@/theme'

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
  /** `sm` for a range or a pair of tabs inside a screen. */
  size?: 'md' | 'sm'
  /** Names the whole control for VoiceOver, e.g. "Effort". */
  accessibilityLabel?: string
  /** Holds the labels at this many times their size, so a long one isn't cut at the largest text. */
  maxFontSizeMultiplier?: number
}

// Heights before the slop: md 36, sm 28. The slop makes each 44.
const SIZE = {
  md: { padV: 9, text: 'sm' as const, slop: (touchTarget - 36) / 2 },
  sm: { padV: 6, text: 'xs' as const, slop: (touchTarget - 28) / 2 },
}

// One glass track; the selected segment carries the brand gradient and glow. Pick one of up to
// four; longer or scrolling sets are Chips.
const SegmentedControl = <T extends string>({ segments, value, onChange, size = 'md', accessibilityLabel, maxFontSizeMultiplier }: Props<T>) => {
  const s = SIZE[size]
  return (
    <View style={styles.track} accessibilityRole="tablist" accessibilityLabel={accessibilityLabel}>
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
            style={[styles.segment, { paddingVertical: s.padV }, selected && styles.segmentOn]}
          >
            {selected && (
              // Fades in on the segment it moved to; a slider would need measured positions.
              <Animated.View entering={FadeIn.duration(160)} style={styles.fill}>
                <LinearGradient colors={[...gradients.brand]} start={{ x: 0, y: 0 }} end={{ x: 0.9, y: 1 }} style={styles.fill} />
              </Animated.View>
            )}
            <AppText
              size={s.text}
              weight={selected || size === 'sm' ? 'bold' : 'semibold'}
              color={selected ? 'surface' : 'inkDim'}
              numberOfLines={1}
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              // Shrinks only a label that would be cut: three segments at twice the size on an SE.
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {segment.label}
            </AppText>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,220,200,0.05)',
    borderWidth: 1,
    borderColor: colors.line,
    gap: 4,
  },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  segmentOn: {
    shadowColor: colors.glow,
    shadowOpacity: 0.45,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  fill: { ...StyleSheet.absoluteFillObject, borderRadius: 999 },
})

export default SegmentedControl
