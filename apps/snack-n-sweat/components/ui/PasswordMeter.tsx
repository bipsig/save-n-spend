import { StyleSheet, View } from 'react-native'
import { AppText } from './AppText'
import { STRENGTH, strengthOf } from '@/lib/password'
import { spacing, useColors } from '@/theme'

// The 0–4 bar under a new password, as on Save n Spend's register. Nothing for an empty field.
const PasswordMeter = ({ password }: { password: string }) => {
  const c = useColors()
  if (!password) return null
  const score = strengthOf(password)
  const meter = STRENGTH[score]
  return (
    <View style={styles.meter}>
      <View style={[styles.track, { backgroundColor: c.track }]}>
        <View style={[styles.fill, { width: `${(score / 4) * 100}%`, backgroundColor: c[meter.color] }]} />
      </View>
      <AppText size="xs" weight="semibold" color={meter.color}>{meter.tip}</AppText>
    </View>
  )
}

const styles = StyleSheet.create({
  meter: { gap: spacing.xs },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 2 },
})

export default PasswordMeter
