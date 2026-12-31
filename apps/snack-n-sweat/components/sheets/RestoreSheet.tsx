import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Card from '@/components/data/Card'
import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import type { RestoreReply } from '@/lib/api/contract'
import { messageOf } from '@/lib/api/error'
import { haptics } from '@/lib/haptics'
import { restoreFile, type PickedFile } from '@/lib/restore'
import { clashLine, exportedLine, fileSummary, resultRows } from '@/lib/restoreFile'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { colors, spacing } from '@/theme'

type Props = { picked: PickedFile | null; onClose: () => void }

// Restore from a file (SNW-56, mockup restore.html): what the picked export holds, the promise
// that nothing already here changes (ruling Q11), then what was added. Needs a connection.
export default function RestoreSheet({ picked, onClose }: Props) {
  const sheet = usePresented(picked !== null)
  const offline = useConnectivity((s) => s.offline || s.paused)
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<RestoreReply | null>(null)
  useEffect(() => {
    if (!picked) return
    setDone(null)
    setError(null)
    setBusy(false)
  }, [picked])

  const run = async () => {
    if (!picked) return
    setError(null)
    setBusy(true)
    try {
      setDone(await restoreFile(picked))
      haptics.success()
    }
    catch (err) {
      haptics.error()
      setError(messageOf(err))
    }
    finally {
      setBusy(false)
    }
  }

  return (
    <AppSheet
      ref={sheet}
      onDismiss={onClose}
      scrollResetKey={done ? 'done' : 'confirm'}
      footer={
        done ? (
          <SheetFooter><Button label="Done" onPress={onClose} /></SheetFooter>
        ) : (
          <SheetFooter error={error}>
            <Button label={offline ? 'Needs a connection' : 'Add missing entries'} onPress={() => void run()} disabled={offline} loading={busy} />
            <Button label="Cancel" variant="ghost" size="sm" onPress={onClose} disabled={busy} />
          </SheetFooter>
        )
      }
    >
      {picked && !done && (
        <>
          <View style={styles.head}>
            <Icon name="upload" size={22} containerSize={44} containerRadius={14} container="square" gradient="green" />
            <View style={styles.flex}>
              <AppText size="lg" weight="black" accessibilityRole="header">Restore from a file</AppText>
              <AppText size="xs" color="inkDim" numberOfLines={1}>{picked.name}</AppText>
            </View>
          </View>
          <Card style={styles.card}>
            <Caps>{exportedLine(picked.exportedAt, timeZone)}</Caps>
            <AppText size="md" weight="medium">{fileSummary(picked.counts)}</AppText>
          </Card>
          <AppText size="md">
            <AppText size="md" weight="bold">Entries you already have stay as they are.</AppText> Only what's missing is added.
          </AppText>
          <AppText size="xs" color="inkDim">Your email, name, time zone and the consent record aren't changed by a restore.</AppText>
        </>
      )}
      {done && (
        <>
          <View style={styles.head}>
            <Icon name="check" size={24} containerSize={44} container="circle" gradient="green" />
            <AppText size="lg" weight="black" accessibilityRole="header" style={styles.flex}>Restore done</AppText>
          </View>
          <Card padded={false}>
            {resultRows(done).map((row, i) => (
              <View key={row.label} style={[styles.row, i > 0 && styles.divider]} accessible accessibilityLabel={`${row.label}, ${row.added}${row.here ? `, ${row.here}` : ''}`}>
                <AppText size="sm" weight="bold" style={styles.flex}>{row.label}</AppText>
                <View style={styles.right}>
                  <AppText size="sm" weight="black" color="success">{row.added}</AppText>
                  {row.here && <AppText size="xs" color="inkDim">{row.here}</AppText>}
                </View>
              </View>
            ))}
          </Card>
          {!!clashLine(done) && <AppText size="sm">{clashLine(done)}</AppText>}
          <AppText size="xs" color="inkDim">Running it again with the same file adds nothing.</AppText>
        </>
      )}
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  card: { gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm, paddingHorizontal: 16, minHeight: 48 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  right: { alignItems: 'flex-end' },
})
