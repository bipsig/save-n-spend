import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import { signOutLine } from '@/lib/pendingDay'

type Props = { visible: boolean; unsynced: number; onSignOut: () => void; onClose: () => void }

// Sign out while entries wait to sync (SNW-55): they stay in this account's file on the phone and
// go when the same account signs in again; another account on the phone never sends them.
export default function SignOutSheet({ visible, unsynced, onSignOut, onClose }: Props) {
  const sheet = usePresented(visible)
  return (
    <AppSheet
      ref={sheet}
      onDismiss={onClose}
      footer={
        <SheetFooter>
          <Button label="Sign out anyway" variant="danger" onPress={onSignOut} />
          <Button label="Cancel" variant="ghost" size="sm" onPress={onClose} />
        </SheetFooter>
      }
    >
      <AppText size="lg" weight="black" accessibilityRole="header">Sign out?</AppText>
      <AppText size="sm" color="inkDim">{signOutLine(unsynced)}</AppText>
    </AppSheet>
  )
}
