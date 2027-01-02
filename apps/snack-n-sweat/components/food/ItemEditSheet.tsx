import { useEffect, useState } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { BottomSheetTextInput } from '@gorhom/bottom-sheet'
import Card from '@/components/data/Card'
import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Chip from '@/components/ui/Chip'
import Input from '@/components/ui/Input'
import Stepper from '@/components/ui/Stepper'
import Toggle from '@/components/ui/Toggle'
import type { FoodIndex } from '@/lib/api/data/findFood'
import { formatHealth, usePrivacyMask } from '@/lib/format/health'
import { APP_UNITS, isMeasured, qtyUnit, sourceLine, SOURCE_TAG, typedFigure, withGrams, withQty, withUnit, type DraftItem } from '@/lib/food/items'
import { offersOwnFigure, ownFigureLine } from '@/lib/food/usual'
import { NUTRIENT } from '@/lib/nutrients/list'
import { OWN_KEYS, ownFieldsProblem, ownNutrientsPerUnit, type OwnFields } from '@/lib/nutrients/targets'
import { stacks } from '@/lib/nutrients/view'
import type { OwnNutrients } from '@snack-n-sweat/types'
import { spacing } from '@/theme'

const QTY_STEP = 0.5
const MEASURED_STEP = 10

type Props = {
  item: DraftItem | null
  index: FoodIndex | null
  /** `remember`: the person turned on "Use this for … next time"; `nutrients`: what they typed
   *  under "Add nutrients (optional)", per unit, or null. */
  onDone: (item: DraftItem, remember: boolean, nutrients: OwnNutrients | null) => void
  onRemove: (key: string) => void
  onClose: () => void
  /** Opens the dish picker for this row. */
  onPickDish?: (key: string) => void
  /** The dish picker adds rather than edits: "Add · 520 kcal" and Cancel. */
  adding?: boolean
  /** Offers "Use this for … next time" once kcal is typed by hand (design 2.4). */
  offerOwnFigure?: boolean
}

const digits = (v: string, max: number) => Math.min(max, Number(v.replace(/\D/g, '')) || 0)

// Fix one item (mockup 03, state 3) in an AppSheet: quantity, unit, grams and kcal; kcal follows
// the food's figure until it is typed by hand. Done and Remove are pinned in the footer.
export default function ItemEditSheet({ item, index, onDone, onRemove, onClose, onPickDish, adding = false, offerOwnFigure = false }: Props) {
  const masked = usePrivacyMask()
  const [draft, setDraft] = useState<DraftItem | null>(item)
  // kcal typed by hand, which a change of quantity, unit or grams replaces with the food's figure.
  const [handKcal, setHandKcal] = useState(false)
  // Grams typed by hand: a guessed own figure can then keep them.
  const [handGrams, setHandGrams] = useState(false)
  const [remember, setRemember] = useState(false)
  // "Add nutrients (optional)": the eight label fields, each blank until typed (design 7.1).
  const [nutrientsOpen, setNutrientsOpen] = useState(false)
  const [fields, setFields] = useState<OwnFields>({})
  const stacked = stacks(useWindowDimensions().fontScale)
  // The last item stays drawn while the sheet slides away.
  useEffect(() => {
    if (!item) return
    setDraft(item)
    setHandKcal(false)
    setHandGrams(false)
    // A dish the list lacks, or grams for a guessed own figure, are kept unless switched off.
    setRemember(!!item.unmatched || (item.source === 'mine' && !!item.portionGuessed))
    setNutrientsOpen(false)
    setFields({})
  }, [item])
  const sheet = usePresented(!!item)

  const units = draft ? [...new Set([draft.unit, ...APP_UNITS])] : []
  // 150 g steps by 10 g, not by half a gram.
  const step = draft && isMeasured(draft.unit) ? MEASURED_STEP : QTY_STEP
  const follow = (next: DraftItem) => {
    setHandKcal(false)
    setDraft(next)
  }
  // Any row can become Your figure once its kcal is typed: a table food, a Rough guess, or a dish
  // the list doesn't have yet; an own figure with guessed grams once its grams are typed.
  const canRemember = !!draft && !!item && offerOwnFigure && offersOwnFigure(item, draft, { kcal: handKcal, grams: handGrams })
  const keep = canRemember && remember
  const typing = keep && nutrientsOpen
  const fieldProblem = typing ? ownFieldsProblem(fields) : null
  // A weight is saved as one serving of it (ownFigureBody), so its nutrients aren't split.
  const nutrients = typing && draft ? ownNutrientsPerUnit(fields, isMeasured(draft.unit) ? 1 : draft.qty) : null
  const tag = draft ? SOURCE_TAG[draft.source] : null
  // A saved meal's items carry no food name; the table has it.
  const usda = draft?.source === 'usda' ? sourceLine({ source: 'usda', foodName: draft.foodName ?? (draft.foodId ? index?.byId.get(draft.foodId)?.name : undefined) }) : null

  return (
    <AppSheet
      ref={sheet}
      onDismiss={onClose}
      // The eight nutrient boxes outgrow a small phone, more so at large text or with the keyboard up.
      scrollable
      footer={
        draft && (
          <SheetFooter>
            {(!draft.unmatched || draft.kcal > 0) && (
              <Button label={`${adding ? 'Add' : 'Done'} · ${formatHealth(draft.kcal, 'kcal')}`} disabled={!!fieldProblem} onPress={() => onDone(typedFigure(draft, index?.table.portions ?? {}), keep, nutrients)} />
            )}
            {adding ? (
              <Button label="Cancel" variant="secondary" size="sm" onPress={onClose} />
            ) : (
              <Button label="Remove item" variant="dangerGhost" size="sm" onPress={() => onRemove(draft.key)} />
            )}
          </SheetFooter>
        )
      }
    >
      {draft && (
        <>
          <View style={styles.between}>
            <AppText size="lg" weight="black" accessibilityRole="header" style={styles.flex}>{draft.name[0].toUpperCase() + draft.name.slice(1)}</AppText>
            {tag && !draft.unmatched && <Caps color="primary">{tag}</Caps>}
            {usda && !draft.unmatched && <AppText size="xs" weight="bold" color="inkDim" numberOfLines={1} style={styles.caption}>{usda}</AppText>}
          </View>
          {draft.unmatched && (
            <AppText size="sm" color="inkDim">This dish isn't in the food list yet. Pick a dish from the list, or type its calories below.</AppText>
          )}
            <>
              {/* At large text a 3 to 4 digit weight leaves the chips no room beside it, so they go under. */}
              <View style={[styles.qtyRow, stacked && styles.qtyRowStacked]}>
                <Stepper
                  label="Quantity"
                  value={String(draft.qty)}
                  canDecrease={draft.qty > step}
                  onStep={(dir) => follow(withQty(draft, Math.max(step, draft.qty + dir * step), draft.unit, index))}
                />
                <View style={[styles.units, stacked && styles.unitsStacked]}>
                  {units.map((u) => (
                    <Chip key={u} label={u} size="sm" selected={u === draft.unit} onPress={() => follow(withUnit(draft, u, index))} />
                  ))}
                </View>
              </View>
              <View style={styles.fields}>
                <View style={styles.flex}>
                  <Input
                    label="Grams"
                    value={String(draft.grams)}
                    onChangeText={(v) => {
                      follow(withGrams(draft, digits(v, 10000), index))
                      setHandGrams(true)
                    }}
                    keyboardType="number-pad"
                    selectTextOnFocus
                    InputComponent={BottomSheetTextInput}
                  />
                </View>
                <View style={styles.flex}>
                  <Input
                    label="Kcal"
                    value={String(draft.kcal)}
                    onChangeText={(v) => {
                      setHandKcal(true)
                      setDraft({ ...draft, kcal: digits(v, 5000) })
                    }}
                    keyboardType="number-pad"
                    selectTextOnFocus
                    InputComponent={BottomSheetTextInput}
                  />
                </View>
              </View>
              {canRemember && (
                <Card style={styles.remember}>
                  <View style={styles.flex}>
                    <AppText size="sm" weight="bold">Use this for {draft.name} next time</AppText>
                    <AppText size="xs" color="inkDim">{ownFigureLine(draft, masked)}</AppText>
                  </View>
                  <Toggle value={remember} onValueChange={setRemember} label={`Use this for ${draft.name} next time`} />
                </Card>
              )}
              {keep && !nutrientsOpen && (
                <Button label="Add nutrients (optional)" variant="secondary" size="sm" icon="add" onPress={() => setNutrientsOpen(true)} />
              )}
              {typing && (
                <View style={styles.nutrients}>
                  <AppText size="xs" color="inkDim">
                    For {qtyUnit(draft)}, the same amount as the calories. Leave a box blank if the label doesn't say.
                  </AppText>
                  <View style={[styles.grid, stacked && styles.gridStacked]}>
                    {OWN_KEYS.map((k) => (
                      <View key={k} style={stacked ? styles.cellStacked : styles.cell}>
                        <Input
                          label={`${NUTRIENT[k].name} (${NUTRIENT[k].unit})`}
                          value={fields[k] ?? ''}
                          onChangeText={(v) => setFields((f) => ({ ...f, [k]: v }))}
                          keyboardType="decimal-pad"
                          placeholder="Blank"
                          error={fieldProblem?.key === k ? fieldProblem.problem : undefined}
                          accessibilityLabel={`${NUTRIENT[k].name} in ${NUTRIENT[k].unit === 'g' ? 'grams' : 'milligrams'}, optional`}
                          InputComponent={BottomSheetTextInput}
                        />
                      </View>
                    ))}
                  </View>
                </View>
              )}
            </>
          {onPickDish && (
            <Button label={draft.unmatched ? 'Pick a dish' : 'Pick a different dish'} variant="secondary" size="sm" icon="search" onPress={() => onPickDish(draft.key)} />
          )}
        </>
      )}
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  caption: { flexShrink: 1, maxWidth: '62%' },
  qtyRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  qtyRowStacked: { flexDirection: 'column', alignItems: 'stretch' },
  units: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  unitsStacked: { flex: 0 },
  fields: { flexDirection: 'row', gap: spacing.md },
  remember: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
  nutrients: { gap: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  gridStacked: { flexDirection: 'column' },
  cell: { width: '48%' },
  cellStacked: { width: '100%' },
})
