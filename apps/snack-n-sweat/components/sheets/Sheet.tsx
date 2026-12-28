import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { radius, spacing, useColors, withAlpha } from '@/theme'

type Props = { visible: boolean; onClose: () => void; children: React.ReactNode; label: string }

// A bottom sheet over a dimmed screen; a tap on the dim closes it.
export default function Sheet({ visible, onClose, children, label }: Props) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <Pressable style={[styles.flex, { backgroundColor: withAlpha(c.scrim, 0.55) }]} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.sheet, { backgroundColor: c.sheet, paddingBottom: insets.bottom + spacing.lg }]} accessibilityViewIsModal accessibilityLabel={label}>
          <View style={[styles.grip, { backgroundColor: c.track }]} />
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheet: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: spacing.xl, paddingTop: spacing.sm, gap: spacing.lg },
  grip: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: spacing.xs },
})
