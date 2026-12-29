import { StyleSheet, View } from 'react-native'
import AppSheet from '@/components/sheets/AppSheet'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import { haptics } from '@/lib/haptics'
import { AUTO_LOCK_DELAYS, autoLockLabel, useSettings } from '@/store/settings'
import { colors, spacing } from '@/theme'

type Props = { visible: boolean; onClose: () => void }

// More > Lock after: how long away from the app before App lock asks again (Save n Spend's
// Auto-lock option sheet). Picking one saves it and closes.
export default function LockAfterSheet({ visible, onClose }: Props) {
  const sheet = usePresented(visible)
  const current = useSettings((s) => s.autoLockSeconds)
  return (
    <AppSheet ref={sheet} onDismiss={onClose}>
      <AppText size="lg" weight="black" accessibilityRole="header">Lock after</AppText>
      <AppText size="sm" color="inkDim">How long you can be away before Snack n Sweat asks for Face ID again.</AppText>
      <View style={styles.list}>
        {AUTO_LOCK_DELAYS.map((seconds, i) => {
          const selected = seconds === current
          return (
            <PressableScale
              key={seconds}
              scaleTo={0.98}
              accessibilityRole="button"
              accessibilityLabel={autoLockLabel(seconds)}
              accessibilityState={{ selected }}
              onPress={() => {
                haptics.select()
                useSettings.getState().setAutoLockSeconds(seconds)
                onClose()
              }}
              style={[styles.row, i > 0 && styles.divider]}
            >
              <AppText size="md" weight={selected ? 'bold' : 'medium'} color={selected ? 'primary' : 'ink'}>{autoLockLabel(seconds)}</AppText>
              {selected && <Icon name="check" size={18} color="primary" />}
            </PressableScale>
          )
        })}
      </View>
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  list: { marginTop: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
})
