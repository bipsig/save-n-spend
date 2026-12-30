import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { BottomSheetModalProvider, BottomSheetTextInput } from '@gorhom/bottom-sheet'
import Card from '@/components/data/Card'
import ItemEditSheet from '@/components/food/ItemEditSheet'
import ItemRow from '@/components/food/ItemRow'
import MealNutrients from '@/components/food/MealNutrients'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Chip from '@/components/ui/Chip'
import Input from '@/components/ui/Input'
import { post, put } from '@/lib/api/client'
import { messageOf } from '@/lib/api/error'
import type { ListReply, MyFood, MyFoodReply, UsualMeal, UsualMealBody, UsualMealReply } from '@snack-n-sweat/types'
import { draftFromMeal, draftProblem, newDraft, type MealDraft } from '@/lib/food/draft'
import { takeEditing } from '@/lib/food/editing'
import { deleteMeal, deleteUsualMeal, usualKey } from '@/lib/deletes'
import { applyPick, usePick } from '@/lib/food/pick'
import { itemsFromParsed, toMealItem, totalKcal, type DraftItem } from '@/lib/food/items'
import { MAX_TEXT, parseMeal } from '@/lib/food/ruleParser'
import { saveMeal } from '@/lib/food/save'
import { slotFor } from '@/lib/food/slot'
import { draftWithUsual, MAX_USUAL_NAME, ownFigureBody, ownFigureKey, usualChipLabel, usualNameFor, withOwnFigure } from '@/lib/food/usual'
import { sendKeyed } from '@/lib/idempotency'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { useFoodTable } from '@/lib/tables'
import { formatHealth, usePrivacyMask } from '@/lib/format/health'
import { haptics } from '@/lib/haptics'
import { SLOT_LABEL, SLOTS, timeIn } from '@/lib/today'
import { useConnectivity } from '@/store/connectivity'
import { QUEUED_MESSAGE } from '@/store/outbox'
import { usePendingDeletes } from '@/store/pendingDeletes'
import { toast } from '@/store/toast'
import { useSession } from '@/store/session'
import { spacing } from '@/theme'

// Add or edit a meal (design 2.4, mockup 03): type it, read it with the rule parser, check and
// fix the items, save. Nothing is read until "Read meal", nothing saved until the CTA.
export default function FoodEntry() {
  const masked = usePrivacyMask()
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const offline = useConnectivity((s) => s.offline)
  const { value: index, loading: tableLoading, error: tableError, load } = useFoodTable()
  // A reminder tap opens on its own slot (SNW-54); otherwise the slot follows the time of day.
  const { slot: asked } = useLocalSearchParams<{ slot?: string }>()
  // The saved meal as it was opened: its server figures apply while its items are unchanged.
  const [opened] = useState(takeEditing)
  const [draft, setDraft] = useState<MealDraft>(() => {
    if (opened) return draftFromMeal(opened)
    return newDraft(SLOTS.find((s) => s === asked) ?? slotFor(new Date(), timeZone))
  })
  const [read, setRead] = useState(draft.items.length > 0)
  const [editing, setEditing] = useState<DraftItem | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { data: usualReply } = useApiQuery<ListReply<UsualMeal>>('/usual-meals')
  const { data: mineReply } = useApiQuery<ListReply<MyFood>>('/my-foods')
  const pending = usePendingDeletes((p) => p.keys)
  const usuals = (usualReply?.items ?? []).filter((u) => !pending.has(usualKey(u._id)))
  const [naming, setNaming] = useState<string | null>(null)
  const [namingBusy, setNamingBusy] = useState(false)
  const [namingError, setNamingError] = useState<string | null>(null)

  useEffect(() => {
    void load()
  }, [])

  const readMeal = async () => {
    setError(null)
    const table = index ?? (await load())
    if (!table) {
      setError(tableError ?? 'The food list needs one download first. Connect and try again.')
      return
    }
    haptics.press()
    setDraft({ ...draft, parser: 'rules', usualMealId: undefined, items: itemsFromParsed(parseMeal(draft.text), table, mineReply?.items ?? []) })
    setRead(true)
  }

  const save = async () => {
    setError(null)
    setBusy(true)
    try {
      const result = await saveMeal(draft)
      // Queued: the sheet closes as usual and the toast says where it went (mockup offline.html).
      if (result.saved) haptics.success()
      else toast.success(QUEUED_MESSAGE)
      router.back()
      return
    }
    catch (err) {
      haptics.error()
      setError(messageOf(err))
    }
    setBusy(false)
  }

  const replaceItem = (item: DraftItem) => setDraft((d) => ({ ...d, items: d.items.map((i) => (i.key === item.key ? item : i)) }))

  const pickUsual = (usual: UsualMeal) => {
    haptics.press()
    setError(null)
    setDraft(draftWithUsual(draft, usual))
    setRead(true)
  }

  // "Use this for poha next time": the row takes the typed kcal now; it is tagged "Your figure"
  // only once the figure is saved, on its own, so a failure here never stops the meal being saved.
  const doneItem = (item: DraftItem, remember: boolean) => {
    setEditing(null)
    replaceItem(item)
    const key = remember ? ownFigureKey(item.name) : null
    if (!key) return
    const body = ownFigureBody(item)
    const path = `/my-foods/${encodeURIComponent(key)}`
    sendKeyed(`myfood:${key}`, 'PUT', path, body, (idempotencyKey) => put<MyFoodReply>(path, body, { idempotencyKey }))
      .then(() => {
        setDraft((d) => ({ ...d, items: withOwnFigure(d.items, item, key) }))
        toast.success(`Your figure for ${item.name} is saved`)
      })
      .catch((err) => toast.fromError(err, `Couldn't save your figure for ${item.name}`))
  }

  const saveUsual = async () => {
    if (naming === null) return
    setNamingError(null)
    setNamingBusy(true)
    const body: UsualMealBody = { name: naming.trim(), items: draft.items.map(toMealItem) }
    try {
      await sendKeyed(`usual:new:${draft.clientId}`, 'POST', '/usual-meals', body, (idempotencyKey) => post<UsualMealReply>('/usual-meals', body, { idempotencyKey }))
      toast.success(`${body.name} saved as a usual meal`)
      setNaming(null)
    }
    catch (err) {
      setNamingError(messageOf(err))
    }
    finally {
      setNamingBusy(false)
    }
  }
  // The dish picker's choice: replaces the row it was opened for, or is added.
  const picked = usePick((p) => p.picked)
  useEffect(() => {
    const { forKey } = usePick.getState()
    if (!picked || !forKey) return
    setDraft((d) => ({ ...d, parser: d.text.trim() ? d.parser : 'picker', items: applyPick(d.items, forKey, picked) }))
    setRead(true)
    usePick.getState().clear()
  }, [picked])
  const pickDish = (forKey: string) => {
    setEditing(null)
    usePick.getState().open(forKey)
    router.push('/dish-picker')
  }

  const removeItem = (key: string) => {
    setDraft({ ...draft, items: draft.items.filter((i) => i.key !== key) })
    setEditing(null)
  }

  const total = totalKcal(draft.items)
  const problem = draftProblem(draft)
  const title = read ? SLOT_LABEL[draft.slot] : draft.mealId ? 'Edit meal' : 'Add a meal'

  const backToText = read && !draft.mealId
  const naming$ = usePresented(naming !== null)

  return (
    // Its own sheet host: iOS draws this modal over the root, where the app's sheets would sit under it.
    <BottomSheetModalProvider>
      <ScreenScaffold
        title={title}
        back={backToText ? 'back' : 'close'}
        onBack={backToText ? () => setRead(false) : undefined}
        actions={read ? [{ kind: 'new', label: 'Add item', onPress: () => pickDish('new') }] : []}
        footer={
          <>
            {!read ? (
              <>
                <Button label="Read meal" icon="search" onPress={() => void readMeal()} disabled={!draft.text.trim()} loading={tableLoading && !index} />
                <Button label="or pick dishes yourself" variant="ghost" size="sm" onPress={() => pickDish('new')} />
              </>
            ) : (
              <>
                {problem && draft.items.length > 0 && <AppText size="xs" color="inkDim" style={styles.center}>{problem}</AppText>}
                {/* A new meal saves offline into the queue; an edit or a delete needs the server (m3-design 10). */}
                <Button
                  label={offline && draft.mealId ? 'Needs a connection' : `Save ${SLOT_LABEL[draft.slot].toLowerCase()} · ${formatHealth(total, 'kcal')}`}
                  onPress={() => void save()}
                  disabled={!!problem || (offline && !!draft.mealId)}
                  loading={busy}
                />
                {draft.mealId && (
                  <Button
                    label="Delete meal"
                    variant="dangerGhost"
                    size="sm"
                    disabled={busy || offline}
                    onPress={() => {
                      // Hidden at once with Undo on the toast; sent after 5 seconds (SNW-27).
                      deleteMeal({ _id: draft.mealId as string, slot: draft.slot })
                      router.back()
                    }}
                  />
                )}
              </>
            )}
          </>
        }
      >
        <View style={styles.top}>
          <View style={styles.chips}>
            {SLOTS.map((s) => <Chip key={s} label={SLOT_LABEL[s]} size="sm" selected={draft.slot === s} onPress={() => setDraft({ ...draft, slot: s })} />)}
          </View>
          <AppText size="xs" color="inkDim">
            Today, {timeIn(draft.eatenAt, timeZone)}
            {read && draft.text && draft.parser !== 'usual' ? ` · “${draft.text}”` : ''}
          </AppText>
        </View>

        {!read ? (
          <Input
            label="What did you eat?"
            value={draft.text}
            onChangeText={(text) => setDraft({ ...draft, text: text.slice(0, MAX_TEXT) })}
            placeholder="2 rotis with dal makhani and half plate rice"
            multiline
            autoFocus
            maxLength={MAX_TEXT}
            style={styles.text}
          />
        ) : (
          <>
            <Card padded={false}>
              {draft.items.length === 0 && <AppText size="sm" color="inkDim" style={styles.pad}>No food found in that text. Go back and name the dishes.</AppText>}
              {draft.items.map((item, i) => <ItemRow key={item.key} item={item} first={i === 0} onPress={() => setEditing(item)} />)}
            </Card>
            <View style={styles.total}>
              <AppText size="sm" weight="bold">Total</AppText>
              <View style={styles.right}>
                <AppText size="lg" weight="black">{formatHealth(total, 'kcal')}</AppText>
                <AppText size="xs" color="inkDim">Estimate</AppText>
              </View>
            </View>
            {!draft.items.some((i) => i.unmatched) && (
              <MealNutrients items={draft.items.map(toMealItem)} opened={opened} index={index} slot={SLOT_LABEL[draft.slot]} masked={masked} />
            )}
          </>
        )}
        {!read && !draft.mealId && usuals.length > 0 && (
          <View style={styles.usual}>
            <Caps header>Usual meals</Caps>
            <View style={styles.chips}>
              {usuals.map((u) => (
                <Chip
                  key={u._id}
                  label={usualChipLabel(u, masked)}
                  size="sm"
                  onPress={() => pickUsual(u)}
                  onLongPress={() => deleteUsualMeal(u)}
                  accessibilityLabel={masked ? `${u.name}, usual meal` : `${u.name}, usual meal, about ${u.kcal} kilocalories`}
                  accessibilityHint="Adds its items. Long press removes it from usual meals"
                />
              ))}
            </View>
            <AppText size="xs" color="inkDim">Tap to add it. Long press to remove one.</AppText>
          </View>
        )}
        {read && draft.items.length > 0 && !draftProblem(draft) && draft.parser !== 'usual' && (
          <Button label="Save as a usual meal" variant="ghost" size="sm" icon="add" onPress={() => { setNamingError(null); setNaming(usualNameFor(draft.items)) }} />
        )}
        {error && <AppText size="sm" weight="bold" color="danger" accessibilityLiveRegion="polite">{error}</AppText>}
      </ScreenScaffold>
      <ItemEditSheet item={editing} index={index} offerOwnFigure onClose={() => setEditing(null)} onRemove={removeItem} onPickDish={pickDish} onDone={doneItem} />
      <AppSheet
        ref={naming$}
        onDismiss={() => setNaming(null)}
        footer={
          <SheetFooter error={namingError}>
            <Button label="Save usual meal" onPress={() => void saveUsual()} disabled={!naming?.trim()} loading={namingBusy} />
          </SheetFooter>
        }
      >
        <AppText size="lg" weight="black" accessibilityRole="header">Save as a usual meal</AppText>
        <Input label="Name" value={naming ?? ''} onChangeText={(t) => setNaming(t.slice(0, MAX_USUAL_NAME))} maxLength={MAX_USUAL_NAME} autoFocus placeholder="Office lunch" InputComponent={BottomSheetTextInput} />
        <AppText size="xs" color="inkDim">It shows as a chip when you add a meal: one tap adds these {draft.items.length} items.</AppText>
      </AppSheet>
    </BottomSheetModalProvider>
  )
}

const styles = StyleSheet.create({
  top: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  text: { minHeight: 104, textAlignVertical: 'top', fontSize: 18, lineHeight: 24 },
  pad: { paddingVertical: spacing.md, paddingHorizontal: 16 },
  total: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', paddingHorizontal: spacing.xs },
  right: { alignItems: 'flex-end' },
  center: { textAlign: 'center' },
  usual: { gap: spacing.sm },
})
