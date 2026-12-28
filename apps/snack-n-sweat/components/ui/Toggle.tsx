import { Switch } from 'react-native'
import { haptics } from '@/lib/haptics'
import { colors } from '@/theme'

type Props = {
  value: boolean
  onValueChange: (next: boolean) => void
  disabled?: boolean
  /** What the switch controls ("Privacy mode"); the row text beside it isn't attached to it. */
  label?: string
}

// The platform switch in Snack n Sweat's colours, so drag and VoiceOver behave as the OS does.
// Every toggle buzzes from here, so a switch whose handler then fails still acknowledged the flip.
const Toggle = ({ value, onValueChange, disabled = false, label }: Props) => (
  <Switch
    value={value}
    onValueChange={(next) => {
      haptics.toggle()
      onValueChange(next)
    }}
    disabled={disabled}
    accessibilityLabel={label}
    // Both set on iOS: the default grey off-track reads as a light-mode leftover on this ground.
    trackColor={{ false: colors.glassBorder, true: colors.accent }}
    thumbColor={colors.surface}
    ios_backgroundColor={colors.glassBorder}
  />
)

export default Toggle
