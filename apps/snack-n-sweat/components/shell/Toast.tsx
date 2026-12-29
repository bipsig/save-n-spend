import { Fragment } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { FullWindowOverlay } from 'react-native-screens'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { LinearGradient } from 'expo-linear-gradient'
import Animated, { FadeOutUp, SlideInUp } from 'react-native-reanimated'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import type { IconName } from '@/lib/icons'
import { useToast, type ToastTone } from '@/store/toast'
import type { ChipTint } from '@/theme'
import { colors, radius, spacing, withAlpha } from '@/theme'

// iOS draws modal screens (food entry, the pickers) over the root tree, so the banner goes in
// an overlay above them, as Save n Spend's app lock does; otherwise an Undo there is hidden.
const Layer: React.ElementType<{ children: React.ReactNode }> = Platform.OS === 'ios' ? FullWindowOverlay : Fragment

// Per tone: the glyph, the chip tint and the border that tints the glass. Save n Spend's info
// toast is violet, its brand; here it is orange, this app's. Save n Spend also has `warning`,
// which store/toast doesn't have yet.
const LOOK: Record<ToastTone, { icon: IconName; tint: ChipTint; border: string }> = {
  success: { icon: 'check', tint: 'green', border: withAlpha(colors.success, 0.42) },
  error: { icon: 'warning', tint: 'red', border: withAlpha(colors.danger, 0.45) },
  info: { icon: 'info', tint: 'orange', border: withAlpha(colors.primary, 0.4) },
}

// The banner for store/toast.ts, mounted once at the root so it outlives the screen that fired
// it. It comes from the top: the bottom belongs to the tab bar, the FAB and the CTAs.
export default function Toast() {
  const current = useToast((s) => s.current)
  const dismiss = useToast((s) => s.dismiss)
  const { top } = useSafeAreaInsets()
  if (!current) return null
  const look = LOOK[current.tone]

  return (
    <Layer>
    {/* box-none: the banner is tappable, the space beside it stays transparent to touch. */}
    <View style={[styles.position, { top: top + spacing.sm }]} pointerEvents="box-none">
      {/* Keyed by id, so a replacing toast re-runs the entrance. */}
      <Animated.View key={current.id} entering={SlideInUp.duration(260)} exiting={FadeOutUp.duration(180)}>
        <View style={[styles.card, { borderColor: look.border }]}>
          <LinearGradient
            colors={[withAlpha(colors.toastTop, 0.98), withAlpha(colors.toastBottom, 0.98)]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.6, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          {/* A sibling of the action, not its wrapper: Undo fires the action and dismisses on its own. */}
          <Pressable onPress={dismiss} style={styles.body} accessibilityRole="alert" accessibilityLabel={current.message}>
            <Icon name={look.icon} size={15} containerSize={28} containerRadius={9} container="square" gradient={look.tint} />
            <AppText size="xs" weight="semibold" style={styles.message}>
              {current.message}
            </AppText>
          </Pressable>
          {current.action && (
            <Pressable
              onPress={() => {
                current.action?.onPress()
                dismiss()
              }}
              hitSlop={8}
              style={styles.actionBtn}
              accessibilityRole="button"
              accessibilityLabel={current.action.label}
            >
              <AppText size="xs" weight="black" color="primary">
                {current.action.label}
              </AppText>
            </Pressable>
          )}
        </View>
      </Animated.View>
    </View>
    </Layer>
  )
}

const styles = StyleSheet.create({
  // Lines up with the scaffold's screen padding.
  position: { position: 'absolute', left: 20, right: 20, zIndex: 100 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 11,
    paddingHorizontal: 13,
    borderRadius: radius.md,
    borderWidth: 1,
    overflow: 'hidden',
    // Opaque, unlike a Card: it floats over arbitrary content. The shadow lifts it off.
    shadowColor: colors.scrim,
    shadowOpacity: 0.5,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  body: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  message: { flex: 1, lineHeight: 18 },
  actionBtn: { paddingVertical: 6, paddingHorizontal: 10 },
})
