import { Pressable, StyleSheet, View } from 'react-native'
import { AppText } from './AppText'
import Icon from './Icon'
import { haptics } from '@/lib/haptics'
import { spacing } from '@/theme'

type Props = { label: string; checked: boolean; onChange: (next: boolean) => void }

// A tick with its sentence; the whole row is the target, and VoiceOver reads it as a checkbox.
const Checkbox = ({ label, checked, onChange }: Props) => (
  <Pressable
    onPress={() => {
      haptics.select()
      onChange(!checked)
    }}
    accessibilityRole="checkbox"
    accessibilityLabel={label}
    accessibilityState={{ checked }}
    style={styles.row}
  >
    <Icon name={checked ? 'boxOn' : 'boxOff'} size={24} color={checked ? 'brandDeep' : 'gray500'} />
    <View style={styles.text}>
      <AppText size="sm" weight="bold">{label}</AppText>
    </View>
  </Pressable>
)

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, minHeight: 44, paddingVertical: spacing.xs },
  text: { flex: 1, paddingTop: 2 },
})

export default Checkbox
