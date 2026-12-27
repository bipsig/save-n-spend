import { StyleSheet, View } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg'
import { AppText } from '@/components/ui/AppText'
import { useColors } from '@/theme'

type Props = {
  /** 0 to 1, or null for no target. Masked screens pass null: a share hints at the figure. */
  share: number | null
  big: string
  small: string
  size?: number
}

const STROKE = 12

// The eaten-vs-target ring on Today (mockup 02). Decorative: the card's text says the same.
export default function KcalRing({ share, big, small, size = 116 }: Props) {
  const c = useColors()
  const r = (size - STROKE) / 2
  const length = 2 * Math.PI * r
  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Svg width={size} height={size}>
        <Defs>
          <LinearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={c.brandLight} />
            <Stop offset="1" stopColor={c.brandDeep} />
          </LinearGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.track} strokeWidth={STROKE} fill="none" />
        {share !== null && share > 0 && (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke="url(#ring)"
            strokeWidth={STROKE}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${length * share} ${length}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </Svg>
      <View style={StyleSheet.absoluteFill}>
        <View style={styles.center}>
          <AppText size="lg" weight="black">{big}</AppText>
          <AppText size="xs" color="inkDim">{small}</AppText>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})
