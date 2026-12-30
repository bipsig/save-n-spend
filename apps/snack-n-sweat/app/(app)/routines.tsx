import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { BottomSheetTextInput } from '@gorhom/bottom-sheet'
import Card from '@/components/data/Card'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import EmptyState from '@/components/ui/EmptyState'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import PressableScale from '@/components/ui/PressableScale'
import { patch } from '@/lib/api/client'
import { messageOf } from '@/lib/api/error'
import type { LatestWorkoutReply, ListReply, Routine, RoutinePatchBody, RoutineReply } from '@snack-n-sweat/types'
import { deleteRoutine, routineKey } from '@/lib/deletes'
import { haptics } from '@/lib/haptics'
import { sendKeyed } from '@/lib/idempotency'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { EXERCISE_CAPS, shortDay } from '@/lib/workout/exercises'
import { routineLine, shownRoutines } from '@/lib/workout/routines'
import { useConnectivity } from '@/store/connectivity'
import { usePendingDeletes } from '@/store/pendingDeletes'
import { toast } from '@/store/toast'
import { colors, spacing } from '@/theme'

// Your routines (SNW-120 7.3, mockup picker-routines): up to 20 saved lists of exercises. Rename,
// replace from your last workout of its kind, or delete with Undo. Starting a workout from one is
// on Add a workout, under Start from. Every change here needs a connection.
export default function Routines() {
  const offline = useConnectivity((s) => s.offline)
  const { data, loading, error, refetch } = useApiQuery<ListReply<Routine>>('/routines')
  const hidden = usePendingDeletes((p) => p.keys)
  const routines = shownRoutines(data?.items ?? [], (id) => hidden.has(routineKey(id)))
  const [openId, setOpenId] = useState<string | null>(null)
  const open = routines.find((r) => r._id === openId) ?? null
  const sheet = usePresented(open !== null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<'name' | 'update' | null>(null)
  const [sheetError, setSheetError] = useState<string | null>(null)
  const { data: latestReply } = useApiQuery<LatestWorkoutReply>(open ? `/workouts/latest?kind=${open.kind}` : null)
  const latest = latestReply?.workout ?? null

  useEffect(() => {
    if (!open) return
    setName(open.name)
    setSheetError(null)
  }, [openId])

  const change = async (what: 'name' | 'update', body: RoutinePatchBody, done: string) => {
    if (!open) return
    setSheetError(null)
    setBusy(what)
    const path = `/routines/${open._id}`
    try {
      await sendKeyed(`routine:${open._id}:${what}`, 'PATCH', path, body, (idempotencyKey) => patch<RoutineReply>(path, body, { idempotencyKey }))
      haptics.success()
      toast.success(done)
      setOpenId(null)
    }
    catch (err) {
      haptics.error()
      setSheetError(messageOf(err))
    }
    finally {
      setBusy(null)
    }
  }

  return (
    <ScreenScaffold title="Your routines" subtitle="Start a workout from one under Start from" back onRefresh={refetch} peek={false}>
      {routines.length === 0 ? (
        loading ? null : (
          <EmptyState
            icon="layers"
            title={error ?? 'No routines yet'}
            subtitle={error ? undefined : 'Save a workout with exercises and turn on Also save as a routine. Up to 20.'}
          />
        )
      ) : (
        <Card padded={false}>
          {routines.map((r, i) => (
            <PressableScale
              key={r._id}
              onPress={() => setOpenId(r._id)}
              scaleTo={0.985}
              accessibilityRole="button"
              accessibilityLabel={`${r.name}, ${routineLine(r)}`}
              accessibilityHint="Rename, update or delete it"
              style={[styles.row, i > 0 && styles.divider]}
            >
              <View style={styles.flex}>
                <AppText size="sm" weight="bold">{r.name}</AppText>
                <AppText size="xs" color="inkDim">{routineLine(r)}</AppText>
              </View>
              <Icon name="chevronRight" size={18} color="inkDim" />
            </PressableScale>
          ))}
        </Card>
      )}
      {routines.length > 0 && (
        <AppText size="xs" color="inkDim">Using a routine fills each exercise with last time's sets when you've done it before, so it never holds you at an old weight.</AppText>
      )}

      <AppSheet
        ref={sheet}
        onDismiss={() => setOpenId(null)}
        scrollable
        footer={open ? (
          <SheetFooter error={sheetError}>
            <Button
              label={offline ? 'Needs a connection' : 'Save name'}
              onPress={() => void change('name', { name: name.trim() }, `Renamed ${name.trim()}`)}
              disabled={offline || !name.trim() || name.trim() === open.name}
              loading={busy === 'name'}
            />
            <Button
              label={latest ? `Update from ${shortDay(latest.day)}'s workout` : 'No recent workout to update from'}
              variant="secondary"
              size="sm"
              onPress={() => latest && void change('update', { fromWorkoutId: latest._id }, `${open.name} now has ${shortDay(latest.day)}'s exercises`)}
              disabled={offline || !latest}
              loading={busy === 'update'}
            />
            <Button
              label="Delete routine"
              variant="dangerGhost"
              size="sm"
              disabled={offline}
              onPress={() => {
                deleteRoutine(open)
                setOpenId(null)
              }}
            />
          </SheetFooter>
        ) : null}
      >
        {open && (
          <>
            <AppText size="lg" weight="black" accessibilityRole="header">{open.name}</AppText>
            <AppText size="sm" color="inkDim">{open.exercises.map((e) => e.name).join(', ')}</AppText>
            <Input label="Name" value={name} onChangeText={(t) => setName(t.slice(0, EXERCISE_CAPS.routineName))} maxLength={EXERCISE_CAPS.routineName} InputComponent={BottomSheetTextInput} />
            {latest && <AppText size="xs" color="inkDim">Update takes the kind, minutes, effort and exercises of your last {routineLine(open).split(' · ')[0].toLowerCase()} workout with exercises, on {shortDay(latest.day)}.</AppText>}
          </>
        )}
      </AppSheet>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 12, paddingHorizontal: 16, minHeight: 60 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
})
