import { Text } from 'react-native'
import type { TextProps } from 'react-native'
import { fontSize as sizes, fontWeight as weights, useColors } from '@/theme'
import type { ColorToken, FontSizeToken, FontWeightToken } from '@/theme'

type Props = TextProps & {
  weight?: FontWeightToken
  size?: FontSizeToken
  color?: ColorToken
}

export const AppText = ({ weight = 'regular', size = 'md', color = 'ink', style, children, ...rest }: Props) => {
  const c = useColors()
  const fontSize = sizes[size]
  return (
    <Text
      style={[
        {
          fontSize,
          fontWeight: weights[weight],
          color: c[color],
          // 800-weight display text is tracked tight (−.02em), as in Save n Spend.
          ...(weight === 'black' ? { letterSpacing: -0.02 * fontSize } : null),
        },
        style,
      ]}
      {...rest}
    >
      {children}
    </Text>
  )
}

export default AppText
