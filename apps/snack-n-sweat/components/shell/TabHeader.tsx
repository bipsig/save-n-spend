import { Pressable, StyleSheet, View } from 'react-native'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import { usePrivacyMask } from '@/lib/format/health'
import { useSettings } from '@/store/settings'
import { spacing, useColors } from '@/theme'

type Props = { title: string; overline?: string; right?: React.ReactNode }

// A tab's header: an overline (the date on Today), the title, and the privacy eye.
export default function TabHeader({ title, overline, right }: Props) {
  const c = useColors()
  const masked = usePrivacyMask()
  const privacyMode = useSettings((s) => s.privacyMode)
  return (
    <View style={styles.row}>
      <View style={styles.text}>
        {overline && <AppText size="xs" weight="bold" color="inkDim">{overline}</AppText>}
        <AppText size="xl" weight="black" accessibilityRole="header">{title}</AppText>
      </View>
      {right}
      <Pressable
        onPress={() => useSettings.getState().setPrivacyMode(!privacyMode)}
        hitSlop={8}
        accessibilityRole="switch"
        accessibilityLabel="Privacy mode"
        accessibilityState={{ checked: privacyMode }}
        style={[styles.eye, { backgroundColor: c.surface2, borderColor: c.line }]}
      >
        <Icon name={masked ? 'eyeOff' : 'eye'} size={20} />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  text: { flex: 1 },
  eye: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
})
