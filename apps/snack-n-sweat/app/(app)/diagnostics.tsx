import { useCallback, useEffect, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import Card from '@/components/data/Card'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Chip from '@/components/ui/Chip'
import SegmentedControl from '@/components/ui/SegmentedControl'
import StatTile from '@/components/ui/StatTile'
import { get } from '@/lib/api/client'
import type { ServerLogRow } from '@/lib/api/contract'
import { messageOf } from '@/lib/api/error'
import {
  applyFilter, badgeOf, detailOf, formatMs, fromPhone, fromServer, isFailure, kindOf, labelOf, summarise, timeOf,
  type DiagFilter, type DiagRow,
} from '@/lib/diagnostics'
import { goBackOrHome } from '@/lib/navigation'
import { LOG_RETENTION_DAYS } from '@/lib/notice'
import { scheduledCount } from '@/lib/reminderSchedule'
import { REQUEST_LOG_MAX, useRequestLog } from '@/store/requestLog'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { toast } from '@/store/toast'
import { colors, spacing, withAlpha } from '@/theme'

type View_ = 'phone' | 'server'

const Row = ({ row, zone, first }: { row: DiagRow; zone: string; first: boolean }) => {
  const kind = kindOf(row)
  const badge = badgeOf(row)
  const detail = isFailure(row) ? detailOf(row) : null
  const tone = kind === 'rejected' || kind === 'noReply' ? colors.warning : colors.danger
  const when = [timeOf(row.at, zone), row.durationMs !== null ? formatMs(row.durationMs) : null].filter(Boolean).join(' · ')
  const ref = row.requestId ? `Ref ${row.requestId}` : null
  return (
    <View style={[styles.row, !first && styles.divider]} accessible accessibilityLabel={[labelOf(row), detail, badge, ref, when].filter(Boolean).join(', ')}>
      <View style={styles.rowText}>
        <AppText size="sm" weight="bold">{labelOf(row)}</AppText>
        {detail && <AppText size="xs" color="inkDim" numberOfLines={3}>{detail}</AppText>}
        <AppText size="xs" color="inkDim" selectable>
          {ref && <AppText size="xs" weight="black" color="ink">{ref}</AppText>}
          {ref ? ` · ${when}` : when}
        </AppText>
      </View>
      {badge && (
        <View style={[styles.badge, { backgroundColor: withAlpha(tone, 0.16) }]}>
          <AppText size="xs" weight="black" style={{ color: tone }}>{badge}</AppText>
        </View>
      )}
    </View>
  )
}

// Diagnostics, switched on by seven taps on "You're on" in What's new; then a row at the bottom
// of More. "This phone" is kept on the device, so it has the calls that never reached the server;
// "Server" is the server's own log for this account, with the errors the app reported.
export default function Diagnostics() {
  const zone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const local = useRequestLog((s) => s.entries)
  const [view, setView] = useState<View_>('phone')
  const [filter, setFilter] = useState<DiagFilter>('all')
  // What iOS holds for this phone's reminders (SNW-54): read back, not worked out.
  const [queued, setQueued] = useState<number | null>(null)
  useEffect(() => {
    void scheduledCount().then(setQueued)
  }, [])
  const [server, setServer] = useState<{ rows: ServerLogRow[] | null; error: string | null; loading: boolean }>({ rows: null, error: null, loading: false })

  // Never from the offline cache: an old copy of the log would read as the current one.
  const loadServer = useCallback(async () => {
    setServer((s) => ({ ...s, loading: true, error: null }))
    try {
      setServer({ rows: await get<ServerLogRow[]>('/diagnostics/requests', { cache: false }), error: null, loading: false })
    }
    catch (err) {
      setServer({ rows: null, error: messageOf(err), loading: false })
    }
  }, [])
  useEffect(() => {
    if (view === 'server') void loadServer()
  }, [view, loadServer])

  const rows = useMemo(() => (view === 'phone' ? local.map(fromPhone) : (server.rows ?? []).map(fromServer)), [view, local, server.rows])
  const summary = summarise(rows, zone)
  const shown = applyFilter(rows, filter)
  const failedCount = applyFilter(rows, 'failed').length
  const filters: { key: DiagFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'failed', label: failedCount ? `Failed · ${failedCount}` : 'Failed' },
    { key: 'slow', label: 'Slow' },
    // App errors are only in the server's log.
    ...(view === 'server' ? [{ key: 'app' as const, label: 'App errors' }] : []),
  ]
  const waiting = view === 'server' && server.rows === null

  return (
    <ScreenScaffold title="Diagnostics" back peek={false} onRefresh={view === 'server' ? loadServer : undefined}>
      <SegmentedControl
        segments={[{ key: 'phone', label: 'This phone' }, { key: 'server', label: 'Server' }]}
        value={view}
        onChange={(v) => {
          setView(v)
          setFilter('all')
        }}
        accessibilityLabel="Which log"
      />

      {waiting ? (
        <Card style={styles.state}>
          <AppText size="sm" color="inkDim">{server.error ?? 'Loading the server log…'}</AppText>
          {server.error && <Button label="Try again" variant="secondary" size="sm" onPress={() => void loadServer()} />}
        </Card>
      ) : (
        <>
          <View style={styles.block}>
            <Caps header>{view === 'phone' ? 'Today on this phone' : 'Today on the server'}</Caps>
            <View style={styles.tiles}>
              <StatTile label="Calls" text={String(summary.calls)} />
              <StatTile label="Failed" text={String(summary.failed)} tone={summary.failed ? 'danger' : 'ink'} />
              <StatTile label="Typical" text={summary.typical !== null ? formatMs(summary.typical) : '—'} />
            </View>
            {summary.slowest && (
              <AppText size="xs" color="inkDim">
                Slowest: <AppText size="xs" weight="bold" color="ink">{labelOf(summary.slowest).replace(/^Loaded /, '')} · {formatMs(summary.slowest.durationMs ?? 0)}</AppText>
                {summary.waking ? ' (the server was waking)' : ''}
              </AppText>
            )}
            {view === 'phone' && queued !== null && (
              <AppText size="xs" color="inkDim">
                Reminders queued: <AppText size="xs" weight="bold" color="ink">{String(queued)}</AppText>
              </AppText>
            )}
          </View>

          <View style={styles.chips}>
            {filters.map((f) => <Chip key={f.key} label={f.label} size="sm" selected={filter === f.key} onPress={() => setFilter(f.key)} />)}
          </View>

          {shown.length === 0 ? (
            <Card style={styles.state}>
              <AppText size="sm" weight="bold">{filter === 'all' ? 'Nothing yet' : 'Nothing here'}</AppText>
              <AppText size="xs" color="inkDim">
                {filter !== 'all' ? 'No calls match this filter.' : view === 'phone' ? 'Calls show up here as you use the app.' : `Nothing logged for your account in the last ${LOG_RETENTION_DAYS} days.`}
              </AppText>
            </Card>
          ) : (
            <Card padded={false} style={styles.list}>
              {shown.map((row, i) => <Row key={`${row.requestId ?? 'x'}-${row.at}-${i}`} row={row} zone={zone} first={i === 0} />)}
            </Card>
          )}
        </>
      )}

      <View style={styles.actions}>
        {/* Opens a screen that throws while rendering, to check the crash screen and that its
            report reaches the Server log. */}
        <Button label="Test the crash screen" variant="secondary" icon="info" onPress={() => router.push('/crash-test')} />
        {view === 'phone' && local.length > 0 && (
          <Button label="Clear this list" variant="ghost" onPress={() => useRequestLog.getState().clear()} />
        )}
        <Button
          label="Turn off Diagnostics"
          variant="ghost"
          onPress={() => {
            useSettings.getState().setDiagnostics(false)
            toast.info('Diagnostics off')
            goBackOrHome()
          }}
        />
        <AppText size="xs" color="inkDim" style={styles.note}>
          {`This phone keeps its last ${REQUEST_LOG_MAX} calls, including ones that never reached the server. Server shows your account's last ${REQUEST_LOG_MAX} from the past ${LOG_RETENTION_DAYS} days. Only route, result and time: never what you typed.`}
        </AppText>
      </View>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  tiles: { flexDirection: 'row', gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  list: { paddingVertical: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 12, paddingHorizontal: 16 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  rowText: { flex: 1, gap: 3 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  state: { gap: spacing.sm },
  actions: { gap: spacing.sm },
  note: { paddingHorizontal: 2 },
})
