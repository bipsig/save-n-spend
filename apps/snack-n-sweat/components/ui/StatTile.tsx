import { StyleSheet, View } from 'react-native'
import type { StyleProp, ViewStyle } from 'react-native'
import Card from '@/components/data/Card'
import { AppText } from './AppText'
import Caps from './Caps'
import PressableScale from './PressableScale'
import type { CapsSize, ColorToken, FontSizeToken } from '@/theme'

type Size = 'sm' | 'md' | 'lg'
type Surface = 'card' | 'plain' | 'gradient'

export type StatTileProps = {
  /** Sentence case; shown as a caption above the figure. */
  label: string
  /** The figure, already formatted (and masked) by the caller: "1,420 kcal", "3 of 4". */
  text?: string
  /** Figure colour. */
  tone?: ColorToken
  /** The line under the figure ("−0.8 kg in 30 days"). */
  change?: { text: string; tone?: ColorToken } | null
  size?: Size
  surface?: Surface
  /** Defaults to `flex: 1`, so tiles in a row share it equally. */
  style?: StyleProp<ViewStyle>
  /** Read in place of the caption, figure and line, e.g. when the figure is masked. */
  accessibilityLabel?: string
  /** Under the figure, above the line (Today's water glasses). */
  children?: React.ReactNode
  /** Opens what the tile is about (Add a workout, Add weight). */
  onPress?: () => void
  onLongPress?: () => void
  accessibilityHint?: string
  /** A counter tile (water): VoiceOver swipes up and down to change it. */
  adjust?: { increment: () => void; decrement: () => void }
  /** Snack n Sweat's older names for `text` and `change.text`. */
  value?: string
  sub?: string
}

const SIZE: Record<Size, { font: FontSizeToken; caps: CapsSize; padV: number; padH: number }> = {
  sm: { font: 'sm', caps: 'sm', padV: 10, padH: 10 },
  md: { font: 'md', caps: 'md', padV: 12, padH: 14 },
  lg: { font: 'lg', caps: 'md', padV: 14, padH: 16 },
}

// The figure shrinks to fit rather than being cut.
const FLOOR_SCALE = 0.7

/**
 * Save n Spend's tile: the caption above the figure, an optional line under it, on a glass card.
 * Snack n Sweat's figures aren't money, so the caller passes the text; the money formatting and
 * StatRow's reflow stay in Save n Spend.
 */
export default function StatTile(p: StatTileProps) {
  const { label, tone, size = 'md', surface = 'card', style = styles.cell, children, onPress, onLongPress, accessibilityHint, adjust } = p
  const s = SIZE[size]
  const onGradient = surface === 'gradient'
  const figure = p.text ?? p.value ?? ''
  const change = p.change ?? (p.sub ? { text: p.sub } : null)
  const a11yLabel = p.accessibilityLabel ?? [label, figure, change?.text].filter(Boolean).join(', ')

  const body = (
    <>
      {/* One line, shrunk to fit: three tiles across leave "Workouts" no room at full size.
          Save n Spend's StatRow measures one size for the whole row instead. */}
      <Caps size={s.caps} color={onGradient ? 'onGradientDim' : 'inkDim'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
        {label}
      </Caps>
      <AppText
        size={s.font}
        weight="black"
        color={tone ?? (onGradient ? 'surface' : 'ink')}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={FLOOR_SCALE}
      >
        {figure}
      </AppText>
      {children}
      {change && (
        <AppText size="xs" weight="semibold" color={change.tone ?? (onGradient ? 'onGradientDim' : 'inkDim')} numberOfLines={2}>
          {change.text}
        </AppText>
      )}
    </>
  )

  const boxStyle = [styles.box, surface === 'card' && { paddingVertical: s.padV, paddingHorizontal: s.padH }]
  const a11yAdjust = adjust
    ? {
        accessibilityRole: 'adjustable' as const,
        accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }],
        onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) =>
          e.nativeEvent.actionName === 'increment' ? adjust.increment() : adjust.decrement(),
      }
    : {}
  const content = onPress ? (
    <PressableScale onPress={onPress} onLongPress={onLongPress} style={boxStyle} accessibilityLabel={a11yLabel} accessibilityHint={accessibilityHint} {...a11yAdjust}>
      {body}
    </PressableScale>
  ) : (
    <View style={boxStyle} accessible accessibilityLabel={a11yLabel} accessibilityHint={accessibilityHint} {...a11yAdjust}>
      {body}
    </View>
  )

  return surface === 'card' ? (
    <Card padded={false} style={style}>
      {content}
    </Card>
  ) : (
    <View style={style}>{content}</View>
  )
}

const styles = StyleSheet.create({
  box: { gap: 2, flexGrow: 1 },
  cell: { flex: 1, minWidth: 0 },
})
