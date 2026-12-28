import { Fragment } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { FullWindowOverlay } from 'react-native-screens'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { FadeOutUp, SlideInUp } from 'react-native-reanimated'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import type { IconName } from '@/lib/icons'
import { useToast, type ToastTone } from '@/store/toast'
import { radius, spacing, useColors } from '@/theme'
import type { ColorToken } from '@/theme'

// iOS draws modal screens (food entry, the pickers) over the root tree, so the banner goes in
// an overlay above them, as Save n Spend's app lock does; otherwise an Undo there is hidden.
const Layer: React.ElementType<{ children: React.ReactNode }> = Platform.OS === 'ios' ? FullWindowOverlay : Fragment

const LOOK: Record<ToastTone, { icon: IconName; color: ColorToken }> = {
  success: { icon: 'check', color: 'success' },
  error: { icon: 'alert', color: 'danger' },
  info: { icon: 'info', color: 'primary' },
}

// The banner for store/toast.ts, mounted once at the root so it outlives the screen that
// fired it. It comes from the top: the bottom belongs to the tab bar, the FAB and the CTAs.
export default function Toast() {
  const c = useColors()
  const current = useToast((s) => s.current)
  const dismiss = useToast((s) => s.dismiss)
  const { top } = useSafeAreaInsets()
  if (!current) return null
  const look = LOOK[current.tone]
  return (
    <Layer>
      <View pointerEvents="box-none" style={[styles.wrap, { top: top + spacing.sm }]}>
        <Animated.View key={current.id} entering={SlideInUp.duration(220)} exiting={FadeOutUp.duration(160)} style={[styles.toast, { backgroundColor: c.sheet, borderColor: c[look.color] }]}>
          <Icon name={look.icon} size={20} color={look.color} />
          <AppText size="sm" weight="bold" style={styles.text}>{current.message}</AppText>
          {current.action && (
            <Pressable
              onPress={() => {
                current.action?.onPress()
                dismiss()
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={current.action.label}
              style={[styles.action, { backgroundColor: c.primarySoft }]}
            >
              <AppText size="sm" weight="black" color="primary">{current.action.label}</AppText>
            </Pressable>
          )}
        </Animated.View>
      </View>
    </Layer>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: spacing.lg, right: spacing.lg, zIndex: 100 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderWidth: 1, borderRadius: radius.md, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, shadowColor: '#3C1E0A', shadowOpacity: 0.15, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  text: { flex: 1 },
  action: { borderRadius: radius.full, paddingVertical: 6, paddingHorizontal: spacing.md },
})
