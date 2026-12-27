import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Chip from '@/components/ui/Chip'
import Input from '@/components/ui/Input'
import SegmentedControl from '@/components/ui/SegmentedControl'
import Toggle from '@/components/ui/Toggle'
import { radius, spacing, useColors } from '@/theme'

// The scaffold's only screen: the primitives on the app's own palette. Replaced by the
// wake gate and Welcome in the next steps.
export default function Scaffold() {
  const c = useColors()
  const [slot, setSlot] = useState('lunch')
  const [effort, setEffort] = useState<'easy' | 'moderate' | 'hard'>('moderate')
  const [on, setOn] = useState(true)
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <AppText size="xl" weight="black">Snack n Sweat</AppText>
        <AppText size="sm" color="inkDim">Track food, workouts, weight and water for yourself.</AppText>
        <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
          <Input label="Email" placeholder="you@example.com" autoCapitalize="none" keyboardType="email-address" />
          <View style={styles.row}>
            {['breakfast', 'lunch', 'dinner', 'snack'].map((s) => (
              <Chip key={s} label={s[0].toUpperCase() + s.slice(1)} selected={slot === s} onPress={() => setSlot(s)} />
            ))}
          </View>
          <SegmentedControl
            segments={[{ key: 'easy', label: 'Easy' }, { key: 'moderate', label: 'Moderate' }, { key: 'hard', label: 'Hard' }]}
            value={effort}
            onChange={setEffort}
            accessibilityLabel="Effort"
          />
          <View style={styles.between}>
            <AppText size="sm" weight="semibold">Privacy mode</AppText>
            <Toggle value={on} onValueChange={setOn} label="Privacy mode" />
          </View>
        </View>
        <Button label="Create account" />
        <Button label="I have an account" variant="secondary" />
        <Button label="Add weight" variant="ghost" size="sm" />
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  scroll: { padding: spacing.xl, gap: spacing.lg },
  card: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.lg, gap: spacing.lg },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
})
