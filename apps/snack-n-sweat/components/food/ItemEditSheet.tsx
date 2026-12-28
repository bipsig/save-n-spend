import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, TextInput, View } from 'react-native'
import Sheet from '@/components/sheets/Sheet'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Chip from '@/components/ui/Chip'
import Icon from '@/components/ui/Icon'
import Toggle from '@/components/ui/Toggle'
import type { FoodIndex } from '@/lib/api/data/findFood'
import { formatHealth, usePrivacyMask } from '@/lib/format/health'
import { APP_UNITS, SOURCE_TAG, withGrams, withQty, type DraftItem } from '@/lib/food/items'
import { ownFigureKey, ownFigureLine } from '@/lib/food/usual'
import { haptics } from '@/lib/haptics'
import { caps, radius, spacing, useColors } from '@/theme'

const QTY_STEP = 0.5

type Props = {
  item: DraftItem | null
  index: FoodIndex | null
  /** `remember`: the person turned on "Use this for … next time". */
  onDone: (item: DraftItem, remember: boolean) => void
  onRemove: (key: string) => void
  onClose: () => void
  /** Opens the dish picker for this row; the picker comes in SNW-18. */
  onPickDish?: (key: string) => void
  /** The dish picker adds rather than edits: "Add · 520 kcal" and Cancel. */
  adding?: boolean
  /** Offers "Use this for … next time" once kcal is typed by hand (design 2.4). */
  offerOwnFigure?: boolean
}

const Field = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => {
  const c = useColors()
  return (
    <View style={[styles.field, { backgroundColor: c.surface2, borderColor: c.fieldBorder }]}>
      <AppText weight="bold" color="inkDim" style={[caps.sm, styles.caps]}>{label}</AppText>
      <TextInput value={value} onChangeText={onChange} keyboardType="number-pad" accessibilityLabel={label} style={[styles.input, { color: c.ink }]} selectTextOnFocus />
    </View>
  )
}

// Fix one item (mockup 03, state 3): quantity, unit, grams and kcal; kcal follows the food's
// figure until it is typed by hand.
export default function ItemEditSheet({ item, index, onDone, onRemove, onClose, onPickDish, adding = false, offerOwnFigure = false }: Props) {
  const c = useColors()
  const masked = usePrivacyMask()
  const [draft, setDraft] = useState<DraftItem | null>(item)
  // kcal typed by hand, which a change of quantity, unit or grams replaces with the food's figure.
  const [handKcal, setHandKcal] = useState(false)
  const [remember, setRemember] = useState(false)
  useEffect(() => {
    setDraft(item)
    setHandKcal(false)
    setRemember(false)
  }, [item])
  if (!draft) return <Sheet visible={false} onClose={onClose} label="Edit item">{null}</Sheet>

  const units = [...new Set([draft.unit, ...APP_UNITS])]
  const follow = (next: DraftItem) => {
    setHandKcal(false)
    setDraft(next)
  }
  const setQty = (qty: number) => follow(withQty(draft, Math.max(QTY_STEP, qty), draft.unit, index))
  const canRemember = offerOwnFigure && handKcal && !draft.unmatched && draft.kcal > 0 && draft.kcal !== item?.kcal && ownFigureKey(draft.name) !== null
  const tag = SOURCE_TAG[draft.source]

  return (
    <Sheet visible={!!item} onClose={onClose} label={`Edit ${draft.name}`}>
      <View style={styles.between}>
        <AppText size="md" weight="black">{draft.name[0].toUpperCase() + draft.name.slice(1)}</AppText>
        {tag && !draft.unmatched && <AppText size="xs" weight="bold" color="primary" style={styles.caps}>{tag}</AppText>}
      </View>
      {draft.unmatched ? (
        <AppText size="sm" color="gray700">This dish isn't in the food list yet. Pick a dish from the list, or remove the row.</AppText>
      ) : (
        <>
          <View style={styles.qtyRow}>
            <View style={[styles.stepper, { backgroundColor: c.surface2, borderColor: c.fieldBorder }]}>
              <Pressable onPress={() => { haptics.select(); setQty(draft.qty - QTY_STEP) }} hitSlop={8} accessibilityRole="button" accessibilityLabel="Less" style={styles.step}>
                <AppText size="lg" weight="bold">−</AppText>
              </Pressable>
              <AppText size="md" weight="black" accessibilityLabel={`Quantity ${draft.qty}`}>{draft.qty}</AppText>
              <Pressable onPress={() => { haptics.select(); setQty(draft.qty + QTY_STEP) }} hitSlop={8} accessibilityRole="button" accessibilityLabel="More" style={styles.step}>
                <AppText size="lg" weight="bold">+</AppText>
              </Pressable>
            </View>
            <View style={styles.units}>
              {units.map((u) => (
                <Chip key={u} label={u} size="sm" selected={u === draft.unit} onPress={() => follow(withQty(draft, draft.qty, u, index))} />
              ))}
            </View>
          </View>
          <View style={styles.fields}>
            <Field label="Grams" value={String(draft.grams)} onChange={(v) => follow(withGrams(draft, Math.min(10000, Number(v.replace(/\D/g, '')) || 0), index))} />
            <Field label="Kcal" value={String(draft.kcal)} onChange={(v) => {
              setHandKcal(true)
              setDraft({ ...draft, kcal: Math.min(5000, Number(v.replace(/\D/g, '')) || 0) })
            }} />
          </View>
          {canRemember && (
            <View style={[styles.remember, { borderColor: c.line, backgroundColor: c.surface2 }]}>
              <View style={styles.flex}>
                <AppText size="sm" weight="bold">Use this for {draft.name} next time</AppText>
                <AppText size="xs" color="gray700">{ownFigureLine(draft, masked)}</AppText>
              </View>
              <Toggle value={remember} onValueChange={setRemember} label={`Use this for ${draft.name} next time`} />
            </View>
          )}
        </>
      )}
      {onPickDish && (
        <Pressable onPress={() => onPickDish(draft.key)} accessibilityRole="button" style={[styles.pick, { borderColor: c.line, backgroundColor: c.surface2 }]}>
          <Icon name="search" size={18} />
          <AppText size="sm" weight="bold">{draft.unmatched ? 'Pick a dish' : 'Pick a different dish'}</AppText>
        </Pressable>
      )}
      <View style={styles.actions}>
        <View style={styles.flex}><Button label={adding ? 'Cancel' : 'Remove item'} variant="secondary" onPress={() => (adding ? onClose() : onRemove(draft.key))} /></View>
        {!draft.unmatched && (
          <View style={styles.wide}><Button label={`${adding ? 'Add' : 'Done'} · ${formatHealth(draft.kcal, 'kcal')}`} onPress={() => onDone(draft, canRemember && remember)} /></View>
        )}
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wide: { flex: 1.3 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  caps: { textTransform: 'uppercase' },
  qtyRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.sm, height: 48 },
  step: { width: 32, height: 44, alignItems: 'center', justifyContent: 'center' },
  units: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  fields: { flexDirection: 'row', gap: spacing.md },
  field: { flex: 1, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  input: { fontSize: 18, fontWeight: '700', paddingVertical: 2 },
  pick: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderWidth: 1, borderRadius: radius.md, minHeight: 48 },
  actions: { flexDirection: 'row', gap: spacing.md },
  remember: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderWidth: 1, borderRadius: radius.md, padding: spacing.md },
})
