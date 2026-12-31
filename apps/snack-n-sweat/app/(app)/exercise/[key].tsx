import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import type { ExerciseHistory, ExerciseMeasure, ExerciseSession, ExerciseStat, ListReply, Page, Workout } from '@snack-n-sweat/types'
import Card from '@/components/data/Card'
import ExerciseChart, { type ExerciseChartHandle } from '@/components/progress/ExerciseChart'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import StatusStrip from '@/components/shell/StatusStrip'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import SectionHeader from '@/components/ui/SectionHeader'
import SegmentedControl from '@/components/ui/SegmentedControl'
import StatTile from '@/components/ui/StatTile'
import { get } from '@/lib/api/client'
import { messageOf } from '@/lib/api/error'
import { groupDigits, usePrivacyMask } from '@/lib/format/health'
import { stacks } from '@/lib/nutrients/view'
import {
  bestSetText, bestSub, bestTileSpoken, chartPoints, dayWithYear, EXERCISE_RANGES, exerciseSummary, historyPath, historyRange, METRICS, noSessionsText, openSession,
  sessionParts, sessionSpoken, sessionsSub, sessionVolumeText, type ExerciseMetric, type ExerciseRange,
} from '@/lib/progress/exercises'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { useTodayReply } from '@/lib/query/useTodayReply'
import { useExerciseTable } from '@/lib/tables'
import { openWorkoutForEdit } from '@/lib/workout/editing'
import { lookOf, measureLine } from '@/lib/workout/exercises'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { toast } from '@/store/toast'
import { colors, spacing } from '@/theme'

const NO_SESSIONS: ExerciseSession[] = []
const RANGE_SEGMENTS = EXERCISE_RANGES.map((x) => ({ key: x.key, label: x.label, accessibilityLabel: x.accessibilityLabel }))

// An exercise's page (SNW-120 10.2, mockup history-options.html, option B, chart first): a range,
// Best set or Volume, the best set over all time and the sessions in the range, a point or bar a
// session, then the sessions, newest first; a tap opens that workout. The figures are the
// server's. One tooltip, owned by the chart: a tap outside it, a new range or metric closes it.
export default function ExercisePage() {
  const params = useLocalSearchParams<{ key?: string }>()
  const key = typeof params.key === 'string' && params.key ? params.key : null
  const masked = usePrivacyMask()
  const paused = useConnectivity((s) => s.paused)
  const stacked = stacks(useWindowDimensions().fontScale)
  const timeZone = useSession((s) => s.user?.timeZone) ?? 'Asia/Kolkata'
  const { today } = useTodayReply(timeZone)
  const [range, setRange] = useState<ExerciseRange>('3m')
  const [metric, setMetric] = useState<ExerciseMetric>('best')
  const [opening, setOpening] = useState<string | null>(null)
  const openingRef = useRef(false)
  const chart = useRef<ExerciseChartHandle>(null)
  const { value: library, load: loadLibrary } = useExerciseTable()
  useEffect(() => void loadLibrary(), [loadLibrary])
  // Shared with Progress's list, so it is usually there already: the name and the first day.
  const stats = useApiQuery<ListReply<ExerciseStat>>('/exercises/stats')
  const stat = stats.data?.items.find((s) => s.key === key)
  const r = historyRange(range, today, stat?.firstDay ?? null)
  const { data, loading, error, refetch, fromCache } = useApiQuery<ExerciseHistory>(key ? historyPath(key, r) : null)
  const measure = data?.measure ?? stat?.measure
  const sessions = data?.sessions ?? NO_SESSIONS
  const points = useMemo(() => (measure ? chartPoints(sessions, measure, metric) : []), [sessions, measure, metric])
  const peek = () => masked && useSettings.getState().peek()
  const close = () => chart.current?.close()

  // Stable, so the sessions list skips a page redraw (a metric tap) that changes nothing in it.
  const open = useCallback(async (s: ExerciseSession) => {
    if (openingRef.current) return
    openingRef.current = true
    setOpening(s.workoutId)
    try {
      const problem = await openSession(s, { get: (p) => get<Page<Workout>>(p), open: openWorkoutForEdit, push: (p) => router.push(p) })
      if (problem) toast.error(problem)
    }
    catch (err) {
      toast.error(messageOf(err))
    }
    finally {
      openingRef.current = false
      setOpening(null)
    }
  }, [])

  if (!key) {
    return (
      <ScreenScaffold title="Exercise" back>
        <AppText size="sm" color="inkDim">This exercise can't be opened.</AppText>
      </ScreenScaffold>
    )
  }
  const name = data?.name ?? stat?.name ?? 'Exercise'
  const look = measure ? lookOf(key, { name, measure, bodyweight: stat?.bodyweight ?? false }, { library, mine: [] }) : null
  const best = data?.best ?? null
  const bestDay = data?.bestDay ?? null
  // All time, for the Best set tile's reason: the range's sessions can be none while older ones exist.
  const everSessions = stat?.sessions ?? sessions.length

  return (
    <ScreenScaffold
      title={name}
      subtitle={look ? measureLine(look) : undefined}
      back
      strip={<StatusStrip fromCache={fromCache} />}
      onRefresh={() => Promise.all([refetch(), stats.refetch()]).then(() => undefined)}
    >
      <Pressable onPress={close} accessible={false} style={styles.gap}>
        <SegmentedControl
          segments={RANGE_SEGMENTS}
          value={range}
          onChange={setRange}
          size="sm"
          accessibilityLabel="Range"
          maxFontSizeMultiplier={2}
        />
        {error && !data && (
          <>
            <AppText size="sm" weight="bold" color="danger">{error}</AppText>
            <Button label="Try again" variant="secondary" size="sm" onPress={() => void refetch()} />
          </>
        )}
        {loading && !data && <AppText size="sm" color="inkDim">Loading sessions...</AppText>}
        {data && measure && (
          <>
            <View style={[styles.tiles, stacked && styles.tilesStacked]}>
              <StatTile
                label="Best set"
                value={bestSetText(measure, best, masked)}
                sub={bestSub(bestDay, everSessions, today)}
                onPress={masked ? peek : undefined}
                accessibilityLabel={bestTileSpoken(measure, best, bestDay, everSessions, masked, today)}
              />
              <StatTile
                label="Sessions"
                value={groupDigits(sessions.length)}
                sub={sessionsSub(range, r.from, today, data.truncated ? sessions[sessions.length - 1]?.day ?? null : null)}
              />
            </View>
            <Card style={styles.card}>
              <SegmentedControl
                segments={METRICS}
                value={metric}
                onChange={setMetric}
                size="sm"
                accessibilityLabel="Chart"
                maxFontSizeMultiplier={2}
              />
              {sessions.length === 0
                ? <AppText size="sm" color="inkDim">{noSessionsText(range)}</AppText>
                : points.length === 0
                  ? <AppText size="sm" color="inkDim">Every set in this range had added weight, so there's no best set to draw.</AppText>
                  : (
                      <ExerciseChart
                        ref={chart}
                        points={points}
                        measure={measure}
                        metric={metric}
                        masked={masked}
                        summary={exerciseSummary(data, range, metric, today, masked)}
                        today={today}
                      />
                    )}
            </Card>
            {data.truncated && <AppText size="xs" color="inkDim">Showing the newest 2,000 sessions.</AppText>}

            {sessions.length > 0 && (
              <SessionsList sessions={sessions} measure={measure} masked={masked} paused={paused} opening={opening} today={today} stacked={stacked} onOpen={open} />
            )}
          </>
        )}
      </Pressable>
    </ScreenScaffold>
  )
}

type SessionsProps = {
  sessions: ExerciseSession[]
  measure: ExerciseMeasure
  masked: boolean
  paused: boolean
  opening: string | null
  today: string
  stacked: boolean
  onOpen: (s: ExerciseSession) => void
}

// Up to 2,000 rows: memoised, so a metric tap or a tooltip redraws none of them (SNW-156).
const SessionsList = memo(function SessionsList({ sessions, measure, masked, paused, opening, today, stacked, onOpen }: SessionsProps) {
  return (
    <View style={styles.section}>
      <SectionHeader label="Sessions" detail={paused ? undefined : 'Tap one to open it'} />
      <Card padded={false}>
        {sessions.map((s, i) => (
          <Pressable
            key={s.workoutId}
            onPress={paused ? undefined : () => void onOpen(s)}
            disabled={paused || opening !== null}
            style={({ pressed }) => [styles.row, i > 0 && styles.divider, pressed && styles.pressed]}
            accessibilityRole={paused ? undefined : 'button'}
            accessibilityLabel={sessionSpoken(measure, s, masked, today)}
            accessibilityHint={paused ? undefined : 'Opens this workout'}
            accessibilityState={{ busy: opening === s.workoutId }}
          >
            <View style={[styles.rowHead, stacked && styles.rowStacked]}>
              <AppText size="sm" weight="bold" style={!stacked && styles.flex}>{dayWithYear(s.day, today)}</AppText>
              <AppText size="xs" color="inkDim">{sessionVolumeText(measure, s.volume, s.best, masked)}</AppText>
            </View>
            <AppText size="xs" color="inkDim">
              {sessionParts(measure, s, masked).map((p, j) => (
                <AppText key={j} size="xs" color={p.best ? 'ink' : 'inkDim'} weight={p.best ? 'black' : undefined}>
                  {j > 0 ? ' · ' : ''}{p.text}
                </AppText>
              ))}
            </AppText>
          </Pressable>
        ))}
      </Card>
    </View>
  )
})

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: spacing.lg },
  card: { gap: spacing.md },
  section: { gap: spacing.sm },
  tiles: { flexDirection: 'row', gap: spacing.sm },
  tilesStacked: { flexDirection: 'column' },
  row: { minHeight: 56, paddingHorizontal: 16, paddingVertical: 10, gap: 2 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 2 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  pressed: { opacity: 0.7 },
})
