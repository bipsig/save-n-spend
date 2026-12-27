import { MaterialIcons } from '@expo/vector-icons'
import { iconMap } from '@/lib/icons'
import type { IconName } from '@/lib/icons'
import { useColors } from '@/theme'
import type { ColorToken } from '@/theme'

type Props = {
  name: IconName
  size?: number
  color?: ColorToken
}

// Decorative by default: the control or text beside it carries the label.
const Icon = ({ name, size = 24, color = 'ink' }: Props) => {
  const c = useColors()
  return (
    <MaterialIcons
      name={iconMap[name]}
      size={size}
      color={c[color]}
      accessibilityElementsHidden
      importantForAccessibility="no"
    />
  )
}

export default Icon
