import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import Card from '@/components/data/Card'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Chip from '@/components/ui/Chip'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import OptionTile from '@/components/ui/OptionTile'
import PressableScale from '@/components/ui/PressableScale'
import SegmentedControl from '@/components/ui/SegmentedControl'
import { request } from '@/lib/api/client'
import { messageOf } from '@/lib/api/error'
import type { DayReply, Effort, Sport, WorkoutBody, WorkoutKind, WorkoutPatchBody, WorkoutReply } from '@snack-n-sweat/types'
import { deleteWorkout } from '@/lib/deletes'
import { takeEditingWorkout } from '@/lib/workout/editing'
import { todayIn } from '@/lib/days'
import { usePrivacyMask } from '@/lib/format/health'
import { haptics } from '@/lib/haptics'
import { makeIdempotencyKey, sendKeyed } from '@/lib/idempotency'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { useActivityTable } from '@/lib/tables'
import { burnedPreview, effortDoesNotChange, KINDS, MINUTE_CHIPS, SPORTS } from '@/lib/workout/burned'
import { KIND_LOOK } from '@/lib/workout/kindLook'
import { useConnectivity } from '@/store/connectivity'
import { QUEUED_MESSAGE, writeOrQueue } from '@/store/outbox'
import { useSession } from '@/store/session'
import { toast } from '@/store/toast'
import { spacing } from '@/theme'

// Add a workout (design 2.6, mockup 05). The burned estimate is shown beside the food figure,
// never taken off it (D7); with no weight there is no estimate, and the workout saves anyway.
export default function WorkoutEntry() {
  const masked = usePrivacyMask()
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const offline = useConnectivity((s) => s.offline)
  const { value: table, load } = useActivityTable()
  const { data: day } = useApiQuery<DayReply>('/day')
  // Editing a logged workout (from Today) or adding one (SNW-27).
  const [editing] = useState(takeEditingWorkout)
  const [kind, setKind] = useState<WorkoutKind>(editing?.kind ?? 'walk')
  const [sport, setSport] = useState<Sport | null>(editing?.sport ?? null)
  const [minutes, setMinutes] = useState(editing?.minutes ?? 30)
  const [custom, setCustom] = useState(!!editing && !MINUTE_CHIPS.includes(editing.minutes))
  const [effort, setEffort] = useState<Effort>(editing?.effort ?? 'moderate')
  const [clientId] = useState(makeIdempotencyKey)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void load()
  }, [])

  const preview = table
    ? burnedPreview({ table, kind, sport: kind === 'sport' ? sport : null, effort, minutes, weightG: day?.weight.latestG ?? null, weightDay: day?.weight.day ?? null, today: todayIn(timeZone), masked })
    : null
  const sameForEveryEffort = table && kind !== 'other' && (kind !== 'sport' || sport) ? effortDoesNotChange(table, kind, kind === 'sport' ? sport : null) : false
  const valid = minutes >= 1 && minutes <= 600 && (kind !== 'sport' || !!sport)

  const save = async () => {
    setError(null)
    setBusy(true)
    const body: WorkoutBody = { clientId, at: new Date().toISOString(), kind, sport: kind === 'sport' ? sport : null, minutes, effort }
    try {
      if (editing) {
        // The time stays as logged; the server works the estimate out again.
        const patch: WorkoutPatchBody = { kind, sport: body.sport, minutes, effort }
        const path = `/workouts/${editing._id}`
        await sendKeyed(`workout:${editing._id}:edit`, 'PATCH', path, patch, (idempotencyKey) => request<WorkoutReply>('PATCH', path, patch, { idempotencyKey }))
      }
      else if ((await writeOrQueue(`workout:new:${clientId}`, { kind: 'workout', body })) === 'queued') {
        toast.success(QUEUED_MESSAGE)
        router.back()
        return
      }
      haptics.success()
      router.back()
    }
    catch (err) {
      haptics.error()
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <ScreenScaffold
      title={editing ? 'Edit workout' : 'Add a workout'}
      back="close"
      footer={
        <>
          {/* A new workout saves offline into the queue; an edit or a delete needs the server. */}
          <Button
            label={offline && editing ? 'Needs a connection' : `Save workout · ${minutes} min`}
            onPress={() => void save()}
            disabled={!valid || (offline && !!editing)}
            loading={busy}
          />
          {editing && (
            <Button
              label="Delete workout"
              variant="dangerGhost"
              size="sm"
              disabled={busy || offline}
              onPress={() => {
                deleteWorkout(editing)
                router.back()
              }}
            />
          )}
          {day?.workouts.goal && !editing ? (
            <AppText size="xs" color="inkDim" style={styles.center}>{masked ? 'Workouts this week hidden' : `${day.workouts.week} of ${day.workouts.goal} this week before this one`}</AppText>
          ) : null}
        </>
      }
    >
      <View style={styles.kinds}>
        {KINDS.map((k) => (
          <OptionTile
            key={k.kind}
            label={k.label}
            icon={KIND_LOOK[k.kind].icon}
            tint={KIND_LOOK[k.kind].tint}
            selected={k.kind === kind}
            onPress={() => { haptics.select(); setKind(k.kind) }}
          />
        ))}
      </View>
      {kind === 'sport' && (
        <View style={styles.chips}>
          {SPORTS.map((s) => <Chip key={s.sport} label={s.label} size="sm" selected={sport === s.sport} onPress={() => setSport(s.sport)} />)}
        </View>
      )}

      <View style={styles.section}>
        <Caps header>Minutes</Caps>
        <View style={styles.chips}>
          {MINUTE_CHIPS.map((m) => <Chip key={m} label={String(m)} size="sm" selected={!custom && minutes === m} onPress={() => { setCustom(false); setMinutes(m) }} />)}
          <Chip label="Other..." size="sm" selected={custom} onPress={() => setCustom(true)} />
        </View>
        {custom && (
          <Input
            value={String(minutes)}
            onChangeText={(v) => setMinutes(Math.min(600, Number(v.replace(/\D/g, '')) || 0))}
            keyboardType="number-pad"
            accessibilityLabel="Minutes"
            rightSlot={<AppText size="sm" color="inkDim">min</AppText>}
          />
        )}
      </View>

      <View style={styles.section}>
        <Caps header>Effort</Caps>
        <SegmentedControl
          segments={[{ key: 'easy', label: 'Easy' }, { key: 'moderate', label: 'Moderate' }, { key: 'hard', label: 'Hard' }]}
          value={effort}
          onChange={setEffort}
          accessibilityLabel="Effort"
        />
        {sameForEveryEffort && sport && <AppText size="xs" color="inkDim">Effort doesn't change the estimate for {SPORTS.find((s) => s.sport === sport)?.label.toLowerCase()}.</AppText>}
      </View>

      {preview && (
        <Card style={styles.estimate} accessible={preview.kind !== 'needs-weight'} accessibilityLabel={preview.kind === 'estimate' ? preview.spoken : preview.line}>
          <Icon name={preview.kind === 'needs-weight' ? 'weight' : 'burned'} size={18} containerSize={38} containerRadius={12} container="square" gradient="amber" />
          <View style={styles.flex}>
            <AppText size="sm" weight="black">
              {preview.line}
              {preview.kind === 'estimate' && <AppText size="xs" weight="bold" color="inkDim"> · estimate</AppText>}
            </AppText>
            {preview.kind === 'estimate' && <AppText size="xs" color="inkDim">{preview.under}</AppText>}
            {preview.kind === 'needs-weight' && <AppText size="xs" color="inkDim">The workout saves without it.</AppText>}
          </View>
          {preview.kind === 'needs-weight' && (
            <PressableScale onPress={() => router.push('/add-weight')} scaleTo={0.9} accessibilityRole="link" accessibilityLabel="Add weight" hitSlop={8}>
              <AppText size="sm" weight="bold" color="primary">Add weight</AppText>
            </PressableScale>
          )}
        </Card>
      )}
      {error && <AppText size="sm" weight="bold" color="danger" accessibilityLiveRegion="polite">{error}</AppText>}
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  section: { gap: spacing.sm },
  estimate: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  center: { textAlign: 'center' },
})
