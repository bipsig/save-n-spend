import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import SegmentedControl from '@/components/ui/SegmentedControl'
import type { ExportFormat } from '@snack-n-sweat/types'
import { todayIn } from '@/lib/days'
import { EXPORT_FORMATS, exportData } from '@/lib/exportData'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { toast } from '@/store/toast'
import { spacing } from '@/theme'

type Props = { visible: boolean; onClose: () => void }

// Export my data (design 2.8), shaped like Save n Spend's export sheet: pick a format, one CTA
// that says what it builds, refused offline because an export is never served from the cache.
// It stays open while a newer notice waits (SNW-31).
export default function ExportSheet({ visible, onClose }: Props) {
  const [format, setFormat] = useState<ExportFormat>('json')
  const [busy, setBusy] = useState(false)
  const offline = useConnectivity((s) => s.offline)
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  useEffect(() => {
    if (visible) setFormat('json')
  }, [visible])
  const sheet = usePresented(visible)
  const chosen = EXPORT_FORMATS.find((f) => f.key === format) ?? EXPORT_FORMATS[0]

  const run = async () => {
    setBusy(true)
    try {
      await exportData(format, todayIn(timeZone))
      toast.success(`Your data exported as ${chosen.label}`)
      onClose()
    }
    catch (err) {
      toast.fromError(err, "Couldn't export your data. Try again")
    }
    finally {
      setBusy(false)
    }
  }

  return (
    <AppSheet
      ref={sheet}
      onDismiss={onClose}
      footer={
        <SheetFooter>
          <Button label={`Export ${chosen.label}`} onPress={() => void run()} disabled={offline} loading={busy} />
        </SheetFooter>
      }
    >
      <AppText size="lg" weight="black" accessibilityRole="header">Export my data</AppText>
      <AppText size="sm" color="inkDim">A copy of everything this account keeps, as a file for your share sheet.</AppText>
      <View style={styles.section}>
        <Caps>Format</Caps>
        <SegmentedControl segments={EXPORT_FORMATS.map((f) => ({ key: f.key, label: f.label }))} value={format} onChange={setFormat} accessibilityLabel="Format" />
        <AppText size="xs" color="inkDim">{chosen.blurb}</AppText>
      </View>
      {offline && <AppText size="sm" weight="bold" color="warning">You're offline. An export needs the server, so connect and try again.</AppText>}
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
})
