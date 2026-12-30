import { StyleSheet, View, useWindowDimensions } from 'react-native'
import Card from '@/components/data/Card'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import type { ShownHighlight } from '@/lib/highlights'
import { FAB_GUTTER } from '@/lib/today'
import { colors, spacing, touchTarget } from '@/theme'

/** Text is held at twice its size, as on the weekly card; past this the icons drop out and the
 *  × moves under the text, so no word is cut. */
const MAX_SCALE = 2
const BIG_TEXT = 1.6

type Props = {
  items: ShownHighlight[]
  /** The mealId whose usual meal is being saved. */
  saving: string | null
  /** Each undefined while paused: nothing can be opened, saved or dismissed then. */
  onOpen?: (h: ShownHighlight) => void
  onPeek?: () => void
  onAction?: (h: ShownHighlight) => void
  onDismiss?: (h: ShownHighlight) => void
}

// Today's highlights (SNW-68, mockup highlights.html option A): one card, up to two rows, in the
// highlights place of the note stack.
export default function Highlights({ items, saving, onOpen, onPeek, onAction, onDismiss }: Props) {
  const big = useWindowDimensions().fontScale > BIG_TEXT
  return (
    <Card style={styles.card}>
      <Caps header maxFontSizeMultiplier={MAX_SCALE}>Highlights</Caps>
      {items.map((h, i) => {
        // A masked figure: the text peeks first, as Today's hero does.
        const press = h.hidesFigure ? onPeek : h.link && onOpen ? () => onOpen(h) : undefined
        const dismiss = onDismiss && (
          <PressableScale onPress={() => onDismiss(h)} scaleTo={0.95} style={[styles.hide, big && styles.hideBig]} accessibilityRole="button" accessibilityLabel="Dismiss this highlight">
            <Icon name="close" size={18} color="inkDim" />
          </PressableScale>
        )
        return (
          <View key={h.key} style={[styles.row, i > 0 && styles.rule, big && styles.rowBig]}>
            <View style={styles.flex}>
              <PressableScale
                onPress={press}
                disabled={!press}
                scaleTo={0.98}
                style={styles.main}
                accessibilityRole={press ? 'button' : 'text'}
                accessibilityLabel={h.label}
                accessibilityHint={h.hidesFigure ? 'Shows the figures for a moment' : undefined}
              >
                {!big && <Icon name={h.icon} size={16} containerSize={32} containerRadius={10} container="square" gradient={h.tint} />}
                <View style={styles.flex}>
                  <AppText size={big ? 'md' : 'sm'} weight="bold" maxFontSizeMultiplier={MAX_SCALE}>{h.title}</AppText>
                  {!!h.body && <AppText size="xs" color="inkDim" maxFontSizeMultiplier={MAX_SCALE}>{h.body}</AppText>}
                </View>
              </PressableScale>
              {h.action && onAction && (
                <View style={[styles.action, !big && styles.actionIndent]}>
                  <Button
                    label={h.action.label}
                    icon="add"
                    variant="ghost"
                    size="sm"
                    loading={saving === h.action.mealId}
                    disabled={saving !== null}
                    onPress={() => onAction(h)}
                    accessibilityLabel={`Save ${h.action.name} as a usual meal`}
                  />
                </View>
              )}
            </View>
            {dismiss}
          </View>
        )
      })}
    </Card>
  )
}

const styles = StyleSheet.create({
  card: { gap: spacing.xs },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: spacing.xs },
  rowBig: { flexDirection: 'column', alignItems: 'stretch' },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, paddingTop: spacing.md },
  main: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: touchTarget },
  action: { alignSelf: 'flex-start', marginTop: spacing.xs },
  // Under the text, past the icon.
  actionIndent: { marginLeft: 32 + spacing.md },
  hide: { minWidth: touchTarget, minHeight: touchTarget, marginRight: FAB_GUTTER, alignItems: 'flex-end', justifyContent: 'center' },
  hideBig: { alignSelf: 'flex-end' },
})
