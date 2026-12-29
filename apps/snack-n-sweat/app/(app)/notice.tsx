import { useState } from 'react'
import { StyleSheet } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import NoticeList from '@/components/account/NoticeList'
import Card from '@/components/data/Card'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import FormError from '@/components/ui/FormError'
import { agreeToNotice } from '@/lib/account'
import { messageOf } from '@/lib/api/error'
import { NOTICE_CHANGES, NOTICE_VERSION, afterNotice } from '@/lib/notice'
import { useSession } from '@/store/session'
import { spacing } from '@/theme'

// A newer notice (mockup 08, New notice version). Until the user agrees, data routes answer
// 403 consent_update_required; declining is the same delete as in Settings.
export default function Notice() {
  const { back } = useLocalSearchParams<{ back?: string }>()
  const user = useSession((s) => s.user)
  // In the account's zone, like every date the app prints.
  const agreedOn = user && new Date(user.consent.givenAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: user.timeZone })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const agree = async () => {
    setError(null)
    setBusy(true)
    try {
      await agreeToNotice()
      router.replace(afterNotice(back))
    }
    catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <ScreenScaffold
      title="We've updated the notice"
      peek={false}
      footer={
        <>
          <FormError message={error} />
          <Button label="Agree and continue" onPress={() => void agree()} loading={busy} />
          <Button label="Delete account instead" variant="secondary" onPress={() => router.push('/delete-account')} />
        </>
      }
    >
      <AppText size="sm" color="inkDim">Version {NOTICE_VERSION}. Read it before you carry on.</AppText>
      {NOTICE_CHANGES.map((change) => (
        <Card key={change.title} style={styles.card}>
          <AppText size="sm" weight="bold">New: {change.title}</AppText>
          <AppText size="xs" color="inkDim">{change.body}</AppText>
        </Card>
      ))}
      <NoticeList />
      {agreedOn && <AppText size="xs" color="inkDim">You last agreed on {agreedOn}.</AppText>}
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  card: { gap: spacing.xs },
})
