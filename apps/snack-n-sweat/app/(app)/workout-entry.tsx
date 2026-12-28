import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Chip from '@/components/ui/Chip'
import Icon from '@/components/ui/Icon'
import SegmentedControl from '@/components/ui/SegmentedControl'
import { request } from '@/lib/api/client'
import { messageOf } from '@/lib/api/error'
import type { DayReply, Effort, Sport, WorkoutBody, WorkoutKind, WorkoutPatchBody, WorkoutReply } from '@snack-n-sweat/types'
import { deleteWorkout } from '@/lib/deletes'
import { takeEditingWorkout } from '@/lib/workout/editing'
import { todayIn } from '@/lib/days'
import { usePrivacyMask } from '@/lib/format/health'
import { haptics } from '@/lib/haptics'
import type { IconName } from '@/lib/icons'
import { makeIdempotencyKey, sendKeyed } from '@/lib/idempotency'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { useActivityTable } from '@/lib/tables'
import { burnedPreview, effortDoesNotChange, KINDS, MINUTE_CHIPS, SPORTS } from '@/lib/workout/burned'
import { useSession } from '@/store/session'
import { caps, radius, spacing, useColors } from '@/theme'

const KIND_ICON: Record<WorkoutKind, IconName> = {
  walk: 'walk', run: 'run', cycle: 'cycle', gym: 'workout', yoga: 'yoga', swim: 'swim', sport: 'sport', other: 'more',
}

// Add a workout (design 2.6, mockup 05). The burned estimate is shown beside the food figure,
// never taken off it (D7); with no weight there is no estimate, and the workout saves anyway.
export default function WorkoutEntry() {
  const c = useColors()
  const masked = usePrivacyMask()
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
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
      else await sendKeyed(`workout:new:${clientId}`, 'POST', '/workouts', body, (idempotencyKey) => request<WorkoutReply>('POST', '/workouts', body, { idempotencyKey }))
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
    <SafeAreaView style={[styles.flex, { backgroundColor: c.bg }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close" style={[styles.round, { backgroundColor: c.surface2 }]}>
          <Icon name="close" size={22} />
        </Pressable>
        <AppText size="lg" weight="black" accessibilityRole="header">{editing ? 'Edit workout' : 'Add a workout'}</AppText>
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.kinds}>
          {KINDS.map((k) => {
            const on = k.kind === kind
            return (
              <Pressable
                key={k.kind}
                onPress={() => { haptics.select(); setKind(k.kind) }}
                accessibilityRole="button"
                accessibilityLabel={k.label}
                accessibilityState={{ selected: on }}
                style={[styles.kind, { backgroundColor: on ? c.primarySoft : c.card, borderColor: on ? c.primary : c.line }]}
              >
                <Icon name={KIND_ICON[k.kind]} size={22} color={on ? 'primary' : 'inkSecondary'} />
                <AppText size="xs" weight="bold" color={on ? 'primary' : 'ink'}>{k.label}</AppText>
              </Pressable>
            )
          })}
        </View>
        {kind === 'sport' && (
          <View style={styles.chips}>
            {SPORTS.map((s) => <Chip key={s.sport} label={s.label} size="sm" selected={sport === s.sport} onPress={() => setSport(s.sport)} />)}
          </View>
        )}

        <AppText weight="bold" color="inkDim" style={[caps.md, styles.caps]}>Minutes</AppText>
        <View style={styles.chips}>
          {MINUTE_CHIPS.map((m) => <Chip key={m} label={String(m)} size="sm" selected={!custom && minutes === m} onPress={() => { setCustom(false); setMinutes(m) }} />)}
          <Chip label="Other..." size="sm" selected={custom} onPress={() => setCustom(true)} />
        </View>
        {custom && (
          <TextInput
            value={String(minutes)}
            onChangeText={(v) => setMinutes(Math.min(600, Number(v.replace(/\D/g, '')) || 0))}
            keyboardType="number-pad"
            accessibilityLabel="Minutes"
            style={[styles.input, { color: c.ink, borderColor: c.fieldBorder, backgroundColor: c.card }]}
          />
        )}

        <AppText weight="bold" color="inkDim" style={[caps.md, styles.caps]}>Effort</AppText>
        <SegmentedControl
          segments={[{ key: 'easy', label: 'Easy' }, { key: 'moderate', label: 'Moderate' }, { key: 'hard', label: 'Hard' }]}
          value={effort}
          onChange={setEffort}
          accessibilityLabel="Effort"
        />
        {sameForEveryEffort && sport && <AppText size="xs" color="gray700">Effort doesn't change the estimate for {SPORTS.find((s) => s.sport === sport)?.label.toLowerCase()}.</AppText>}

        {preview && (
          <View style={[styles.estimate, { backgroundColor: c.card, borderColor: preview.kind === 'estimate' ? c.primary : c.line }]} accessible={preview.kind !== 'needs-weight'} accessibilityLabel={preview.kind === 'estimate' ? preview.spoken : preview.line}>
            <Icon name={preview.kind === 'needs-weight' ? 'weight' : 'burned'} size={22} color="primary" />
            <View style={styles.flex}>
              <AppText size="sm" weight="black">
                {preview.line}
                {preview.kind === 'estimate' && <AppText size="xs" weight="bold" color="inkDim"> · estimate</AppText>}
              </AppText>
              {preview.kind === 'estimate' && <AppText size="xs" color="gray700">{preview.under}</AppText>}
              {preview.kind === 'needs-weight' && <AppText size="xs" color="gray700">The workout saves without it.</AppText>}
            </View>
            {preview.kind === 'needs-weight' && (
              <Pressable onPress={() => router.push('/add-weight')} accessibilityRole="link" accessibilityLabel="Add weight" hitSlop={8}>
                <AppText size="sm" weight="bold" color="primary">Add weight</AppText>
              </Pressable>
            )}
          </View>
        )}
        {error && <AppText size="sm" weight="bold" color="danger" accessibilityLiveRegion="polite">{error}</AppText>}
      </ScrollView>
      <View style={styles.footer}>
        <Button label={`Save workout · ${minutes} min`} onPress={() => void save()} disabled={!valid} loading={busy} />
        {editing && (
          <Button
            label="Delete workout"
            variant="secondary"
            disabled={busy}
            onPress={() => {
              deleteWorkout(editing)
              router.back()
            }}
          />
        )}
        {day?.workouts.goal && !editing ? (
          <AppText size="xs" color="inkDim" style={styles.center}>{masked ? 'Workouts this week hidden' : `${day.workouts.week} of ${day.workouts.goal} this week before this one`}</AppText>
        ) : null}
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, minHeight: 52 },
  round: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  body: { padding: spacing.xl, paddingTop: spacing.sm, gap: spacing.md },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  kind: { width: '23%', flexGrow: 1, alignItems: 'center', gap: 2, borderWidth: 1, borderRadius: radius.md, paddingVertical: spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  caps: { textTransform: 'uppercase', marginTop: spacing.xs },
  input: { borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 18, fontWeight: '700' },
  estimate: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderWidth: 1.5, borderRadius: radius.md, padding: spacing.md },
  footer: { paddingHorizontal: spacing.xl, paddingBottom: spacing.md, gap: spacing.sm },
  center: { textAlign: 'center' },
})
