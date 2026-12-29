import { StyleSheet, View } from 'react-native'
import Card from '@/components/data/Card'
import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import { usePrivacyMask } from '@/lib/format/health'
import { entryLines, failedItems } from '@/lib/pendingDay'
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
  const failed = failedItems(useOutbox((s) => s.items))
  return (
    <AppSheet
      ref={sheet}
      onDismiss={onClose}
      scrollable
      footer={<SheetFooter><Button label="Done" onPress={onClose} /></SheetFooter>}
    >
      <AppText size="lg" weight="black" accessibilityRole="header">Didn't sync</AppText>
      {failed.map((item) => {
        const { title, line } = entryLines(item, timeZone, masked)
        return (
          <Card key={`${item.id}:${item.idempotencyKey}`} style={styles.card}>
            <AppText size="sm" weight="bold">{title}</AppText>
            <AppText size="xs" color="inkDim" numberOfLines={2}>{line}</AppText>
            {!!item.error && <AppText size="xs" weight="bold" color="danger">{item.error}</AppText>}
            <View style={styles.actions}>
              <Button label="Try again" variant="secondary" pill onPress={() => useOutbox.getState().retry(item.id)} />
              <Button label="Remove" variant="dangerGhost" pill onPress={() => useOutbox.getState().remove(item.id)} />
            </View>
          </Card>
        )
      })}
      <AppText size="xs" color="inkDim">Entries that couldn't be saved stay here until you try again or remove them. Everything else synced.</AppText>
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  card: { gap: 3 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
})
