import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import ItemEditSheet from '@/components/food/ItemEditSheet'
import ItemRow from '@/components/food/ItemRow'
import Sheet from '@/components/sheets/Sheet'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Chip from '@/components/ui/Chip'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import { post, put } from '@/lib/api/client'
import { messageOf } from '@/lib/api/error'
import type { ListReply, MyFood, MyFoodReply, UsualMeal, UsualMealBody, UsualMealReply } from '@snack-n-sweat/types'
import { draftFromMeal, draftProblem, newDraft, readDraft, type MealDraft } from '@/lib/food/draft'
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
import { usePendingDeletes } from '@/store/pendingDeletes'
import { toast } from '@/store/toast'
import { useSession } from '@/store/session'
import { caps, radius, spacing, useColors } from '@/theme'

// Add or edit a meal (design 2.4, mockup 03): type it, read it with the rule parser, check and
// fix the items, save. Nothing is read until "Read meal", nothing saved until the CTA.
export default function FoodEntry() {
  const c = useColors()
  const masked = usePrivacyMask()
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const offline = useConnectivity((s) => s.offline)
  const { value: index, loading: tableLoading, error: tableError, load } = useFoodTable()
  const [draft, setDraft] = useState<MealDraft>(() => {
    const meal = takeEditing()
    return meal ? draftFromMeal(meal) : newDraft(slotFor(new Date(), timeZone))
  })
  const [read, setRead] = useState(draft.items.length > 0)
  const [editing, setEditing] = useState<DraftItem | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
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
    if (draft.mealId) return
    // A meal kept on the phone while offline opens again, ready to save.
    void readDraft().then((saved) => {
      if (!saved) return
      setDraft(saved)
      setRead(true)
      setNote("Saved as a draft. It'll be added when you tap Save back online.")
    })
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
      if (result.saved) {
        haptics.success()
        router.back()
        return
      }
      haptics.warning()
      setNote("Saved as a draft. It'll be added when you tap Save back online.")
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

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: c.bg }]}>
      <View style={styles.header}>
        <Pressable onPress={() => (read && !draft.mealId ? setRead(false) : router.back())} hitSlop={10} accessibilityRole="button" accessibilityLabel={read && !draft.mealId ? 'Back to the text' : 'Close'} style={[styles.round, { backgroundColor: c.surface2 }]}>
          <Icon name={read && !draft.mealId ? 'back' : 'close'} size={22} />
        </Pressable>
        <AppText size="lg" weight="black" accessibilityRole="header" style={styles.flex}>{title}</AppText>
        {read && (
          <Pressable onPress={() => pickDish('new')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Add item" style={[styles.round, { backgroundColor: c.surface2 }]}>
            <Icon name="add" size={22} />
          </Pressable>
        )}
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.chips}>
          {SLOTS.map((s) => <Chip key={s} label={SLOT_LABEL[s]} size="sm" selected={draft.slot === s} onPress={() => setDraft({ ...draft, slot: s })} />)}
        </View>
        <AppText size="xs" color="gray700">Today, {timeIn(draft.eatenAt, timeZone)}</AppText>

        {!read ? (
          <View style={[styles.box, { backgroundColor: c.card, borderColor: c.primary }]}>
            <AppText weight="bold" color="inkDim" style={[caps.sm, styles.caps]}>What did you eat?</AppText>
            <TextInput
              value={draft.text}
              onChangeText={(text) => setDraft({ ...draft, text: text.slice(0, MAX_TEXT) })}
              placeholder="2 rotis with dal makhani and half plate rice"
              placeholderTextColor={c.gray500}
              multiline
              autoFocus
              maxLength={MAX_TEXT}
              accessibilityLabel="What did you eat?"
              style={[styles.text, { color: c.ink }]}
            />
          </View>
        ) : (
          <>
            {draft.text && draft.parser !== 'usual' ? <AppText size="xs" color="gray700">“{draft.text}”</AppText> : null}
            <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
              {draft.items.length === 0 && <AppText size="sm" color="gray700" style={styles.pad}>No food found in that text. Go back and name the dishes.</AppText>}
              {draft.items.map((item) => <ItemRow key={item.key} item={item} onPress={() => setEditing(item)} />)}
            </View>
            <View style={styles.total}>
              <AppText size="sm" weight="bold">Total</AppText>
              <View style={styles.right}>
                <AppText size="lg" weight="black">{formatHealth(total, 'kcal')}</AppText>
                <AppText size="xs" color="inkDim">Estimate</AppText>
              </View>
            </View>
          </>
        )}
        {!read && !draft.mealId && usuals.length > 0 && (
          <View style={styles.usual}>
            <AppText weight="bold" color="inkDim" style={[caps.sm, styles.caps]} accessibilityRole="header">Usual meals</AppText>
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
        {note && <AppText size="sm" weight="bold" color="warning" accessibilityLiveRegion="polite">{note}</AppText>}
        {error && <AppText size="sm" weight="bold" color="danger" accessibilityLiveRegion="polite">{error}</AppText>}
      </ScrollView>
      <View style={styles.footer}>
        {!read ? (
          <>
            <Button label="Read meal" icon="search" onPress={() => void readMeal()} disabled={!draft.text.trim()} loading={tableLoading && !index} />
            <Button label="or pick dishes yourself" variant="ghost" size="sm" onPress={() => pickDish('new')} />
          </>
        ) : (
          <>
            {problem && draft.items.length > 0 && <AppText size="xs" color="gray700" style={styles.center}>{problem}</AppText>}
            <Button
              label={offline && !draft.mealId ? 'Keep as a draft' : `Save ${SLOT_LABEL[draft.slot].toLowerCase()} · ${formatHealth(total, 'kcal')}`}
              onPress={() => void save()}
              disabled={!!problem}
              loading={busy}
            />
            {draft.mealId && (
              <Button
                label="Delete meal"
                variant="secondary"
                disabled={busy}
                onPress={() => {
                  // Hidden at once with Undo on the toast; sent after 5 seconds (SNW-27).
                  deleteMeal({ _id: draft.mealId as string, slot: draft.slot })
                  router.back()
                }}
              />
            )}
          </>
        )}
      </View>
      <ItemEditSheet item={editing} index={index} offerOwnFigure onClose={() => setEditing(null)} onRemove={removeItem} onPickDish={pickDish} onDone={doneItem} />
      <Sheet visible={naming !== null} onClose={() => setNaming(null)} label="Save as a usual meal">
        <AppText size="md" weight="black">Save as a usual meal</AppText>
        <Input label="Name" value={naming ?? ''} onChangeText={(t) => setNaming(t.slice(0, MAX_USUAL_NAME))} maxLength={MAX_USUAL_NAME} autoFocus placeholder="Office lunch" />
        <AppText size="xs" color="gray700">It shows as a chip when you add a meal: one tap adds these {draft.items.length} items.</AppText>
        {namingError && <AppText size="sm" weight="bold" color="danger">{namingError}</AppText>}
        <Button label="Save usual meal" onPress={() => void saveUsual()} disabled={!naming?.trim()} loading={namingBusy} />
      </Sheet>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, minHeight: 52 },
  round: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  body: { padding: spacing.xl, paddingTop: spacing.sm, gap: spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  box: { borderWidth: 1.5, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  caps: { textTransform: 'uppercase' },
  text: { fontSize: 18, fontWeight: '600', minHeight: 96, textAlignVertical: 'top' },
  card: { borderRadius: radius.lg, borderWidth: 1, paddingHorizontal: spacing.lg },
  pad: { paddingVertical: spacing.md },
  total: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', paddingHorizontal: spacing.xs },
  right: { alignItems: 'flex-end' },
  footer: { paddingHorizontal: spacing.xl, paddingBottom: spacing.md, gap: spacing.sm },
  center: { textAlign: 'center' },
  usual: { gap: spacing.sm },
})
