import { Switch } from 'react-native'
import { haptics } from '@/lib/haptics'
import { useColors } from '@/theme'

type Props = {
  value: boolean
  onValueChange: (next: boolean) => void
  disabled?: boolean
  /** What the switch controls ("Privacy mode"); the row text beside it isn't attached to it. */
  label?: string
}

// The platform switch in Snack n Sweat's colours, so drag and VoiceOver behave as the OS does.
const Toggle = ({ value, onValueChange, disabled = false, label }: Props) => {
  const c = useColors()
  return (
    <Switch
      value={value}
      onValueChange={(next) => {
        haptics.toggle()
        onValueChange(next)
      }}
      disabled={disabled}
      accessibilityLabel={label}
      trackColor={{ false: c.track, true: c.brandDeep }}
      thumbColor={c.surface}
      ios_backgroundColor={c.track}
    />
  )
}

export default Toggle
