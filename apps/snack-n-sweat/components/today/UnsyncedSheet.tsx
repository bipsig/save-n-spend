import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Card from '@/components/data/Card'
import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import { usePrivacyMask } from '@/lib/format/health'
import { entryLines } from '@/lib/pendingDay'
import { useOutbox } from '@/store/outbox'
import { useSession } from '@/store/session'
import { spacing } from '@/theme'

type Props = { visible: boolean; onClose: () => void }

// What didn't sync (SNW-55, mockup offline.html): only entries the server refused, each with its
// reason, Try again and Remove. No answer, or a waking or paused server, keeps retrying instead.
export default function UnsyncedSheet({ visible, onClose }: Props) {
  const sheet = usePresented(visible)
  const masked = usePrivacyMask()
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const items = useOutbox((s) => s.items)
  // An entry sent again stays in the list while it's on its way, so the sheet doesn't jump or
  // close under the finger; it goes once it lands, or shows its reason again.
  const [retried, setRetried] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (visible) setRetried(new Set())
  }, [visible])
  const shown = items.filter((i) => i.status === 'failed' || retried.has(i.id))
  return (
    <AppSheet
      ref={sheet}
      onDismiss={onClose}
      scrollable
      footer={<SheetFooter><Button label="Done" onPress={onClose} /></SheetFooter>}
    >
      <AppText size="lg" weight="black" accessibilityRole="header">Didn't sync</AppText>
      {shown.map((item) => {
        const { title, line } = entryLines(item, timeZone, masked)
        const sending = item.status === 'queued'
        return (
          <Card key={item.id} style={styles.card}>
            <AppText size="sm" weight="bold">{title}</AppText>
            <AppText size="xs" color="inkDim" numberOfLines={2}>{line}</AppText>
            {sending
              ? <AppText size="xs" weight="bold" color="info">Sending it again…</AppText>
              : !!item.error && <AppText size="xs" weight="bold" color="danger">{item.error}</AppText>}
            {!sending && (
              <View style={styles.actions}>
                <Button label="Try again" variant="secondary" pill onPress={() => { setRetried((r) => new Set(r).add(item.id)); useOutbox.getState().retry(item.id) }} />
                <Button label="Remove" variant="dangerGhost" pill onPress={() => useOutbox.getState().remove(item.id)} />
              </View>
            )}
          </Card>
        )
      })}
      <AppText size="xs" color="inkDim">
        {shown.length === 0 ? 'Nothing is waiting. Everything synced.' : "Entries that couldn't be saved stay here until you try again or remove them. Everything else synced."}
      </AppText>
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  card: { gap: 3 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
})
