import { useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { BottomSheetModalProvider, type BottomSheetModal } from '@gorhom/bottom-sheet'
import AppHeader from '@/components/shell/AppHeader'
import GradientCard from '@/components/shell/GradientCard'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import Card from '@/components/data/Card'
import SettingsRow from '@/components/rows/SettingsRow'
import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Chip from '@/components/ui/Chip'
import Fab from '@/components/ui/Fab'
import HoldButton from '@/components/ui/HoldButton'
import IconButton from '@/components/ui/IconButton'
import Input from '@/components/ui/Input'
import KeyboardDoneBar from '@/components/ui/KeyboardDoneBar'
import SectionHeader from '@/components/ui/SectionHeader'
import SegmentedControl from '@/components/ui/SegmentedControl'
import StatTile from '@/components/ui/StatTile'
import { toast } from '@/store/toast'
import { spacing } from '@/theme'

const noop = () => {}

// Every ported Save n Spend piece on one screen, for checking the look before the screens move
// onto it (SNW-35). Dev builds only; nothing links here.
export default function LookPreview() {
  const sheet = useRef<BottomSheetModal>(null)
  const [effort, setEffort] = useState<'easy' | 'moderate' | 'hard'>('moderate')
  const [slot, setSlot] = useState('Lunch')
  const [on, setOn] = useState(true)

  return (
    <BottomSheetModalProvider>
      <ScreenScaffold
        title="Look and feel"
        back
        actions={[{ kind: 'edit', label: 'Edit', onPress: noop }, { kind: 'new', label: 'New meal', onPress: noop }]}
        floating={<Fab label="Add a meal" onPress={() => toast.action('info', 'The FAB opens Add a meal', { label: 'Undo', onPress: noop })} />}
      >
        <AppHeader name="Sagnik" streakDays={4} />

        <GradientCard>
          <Caps>Eaten today</Caps>
          <AppText size="xl" weight="black">1,420 kcal</AppText>
          <AppText size="xs" weight="semibold" color="inkDim">580 kcal left · estimate</AppText>
        </GradientCard>

        <View style={styles.row}>
          <StatTile label="Workouts" text="3 of 4" change={{ text: 'this week' }} onPress={noop} />
          <StatTile label="Weight" text="71.4 kg" change={{ text: '−0.8 kg in 30 days', tone: 'success' }} />
          <StatTile label="Water" value="5 of 8" sub="glasses" />
        </View>

        <SectionHeader label="Meals today" onAction={noop} />
        <Card padded={false}>
          <SettingsRow kind="nav" first icon="meal" tint="amber" label="Breakfast" sub="Poha, chai" onPress={noop} />
          <SettingsRow kind="value" icon="workout" tint="violet" label="Run" value="30 min" onPress={noop} />
          <SettingsRow kind="toggle" icon="privacy" tint="green" label="Privacy mode" sub="Hides every figure" on={on} onToggle={setOn} />
          <SettingsRow kind="danger" icon="delete" label="Delete account" onPress={noop} />
        </Card>

        <Caps header>Buttons</Caps>
        <Button label="Save lunch · 531 kcal" onPress={() => toast.success('Lunch saved')} />
        <Button label="Agree and continue" variant="success" onPress={noop} />
        <View style={styles.row}>
          <View style={styles.flex}><Button label="Cancel" variant="secondary" onPress={noop} /></View>
          <View style={styles.flex}><Button label="Undo" variant="ghost" onPress={noop} /></View>
        </View>
        <Button label="Delete meal" variant="dangerGhost" onPress={() => toast.error("Couldn't delete. Try again")} />
        <View style={styles.row}>
          <Button label="Add weight" pill icon="add" onPress={noop} />
          <IconButton icon="edit" onPress={noop} accessibilityRole="button" accessibilityLabel="Edit" />
          <IconButton icon="add" tone="brand" onPress={noop} accessibilityRole="button" accessibilityLabel="New" />
          <IconButton icon="reorder" selected onPress={noop} accessibilityRole="button" accessibilityLabel="Reorder" />
        </View>

        <Caps header>Choices</Caps>
        <View style={styles.wrap}>
          {['Breakfast', 'Lunch', 'Dinner', 'Snack'].map((s) => (
            <Chip key={s} label={s} selected={slot === s} onPress={() => setSlot(s)} />
          ))}
          <Chip label="Sport" active />
          <Chip label="piece" size="sm" selected />
          <Chip label="katori" size="sm" />
        </View>
        <SegmentedControl
          segments={[{ key: 'easy', label: 'Easy' }, { key: 'moderate', label: 'Moderate' }, { key: 'hard', label: 'Hard' }]}
          value={effort}
          onChange={setEffort}
          accessibilityLabel="Effort"
        />

        <Input label="Weight in kg" placeholder="71.4" keyboardType="decimal-pad" />
        <Input label="Email" value="not-an-email" error="Enter a valid email" onChangeText={noop} />
        <Button label="Open a sheet" variant="secondary" icon="meal" onPress={() => sheet.current?.present()} />
        <HoldButton label="Hold to delete" accessibilityLabel="Delete account" onComplete={() => toast.success('Held')} />
      </ScreenScaffold>

      <AppSheet
        ref={sheet}
        footer={
          <SheetFooter>
            <Button label="Done · 239 kcal" onPress={() => sheet.current?.dismiss()} />
            <Button label="Remove item" variant="secondary" onPress={() => sheet.current?.dismiss()} />
          </SheetFooter>
        }
      >
        <AppText size="md" weight="black">Roti</AppText>
        <View style={styles.wrap}>
          {['piece', 'katori', 'bowl', 'plate', 'cup'].map((u) => (
            <Chip key={u} label={u} size="sm" selected={u === 'piece'} />
          ))}
        </View>
        <Input label="Grams" value="80" keyboardType="number-pad" onChangeText={noop} />
      </AppSheet>
      <KeyboardDoneBar />
    </BottomSheetModalProvider>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
})
