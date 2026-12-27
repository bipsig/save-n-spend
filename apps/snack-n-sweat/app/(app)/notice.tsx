import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import NoticeList from '@/components/account/NoticeList'
import Screen from '@/components/shell/Screen'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import { agreeToNotice } from '@/lib/account'
import { messageOf } from '@/lib/api/error'
import { NOTICE_CHANGES, NOTICE_VERSION } from '@/lib/notice'
import { useSession } from '@/store/session'
import { radius, spacing, useColors } from '@/theme'

// A newer notice (mockup 08, New notice version). Until the user agrees, data routes answer
// 403 consent_update_required; declining is the same delete as in Settings.
export default function Notice() {
  const c = useColors()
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
      router.replace('/')
    }
    catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <Screen
      title="We've updated the notice"
      footer={
        <>
          {error && <AppText size="sm" weight="bold" color="danger">{error}</AppText>}
          <Button label="Agree and continue" onPress={() => void agree()} loading={busy} />
          <Button label="Delete account instead" variant="secondary" onPress={() => router.push('/delete-account')} />
        </>
      }
    >
      <AppText size="sm" color="gray700">Version {NOTICE_VERSION}. Read it before you carry on.</AppText>
      {NOTICE_CHANGES.map((change) => (
        <View key={change.title} style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
          <AppText size="sm" weight="bold">New: {change.title}</AppText>
          <AppText size="xs" color="gray700">{change.body}</AppText>
        </View>
      ))}
      <NoticeList />
      {agreedOn && <AppText size="xs" color="inkDim">You last agreed on {agreedOn}.</AppText>}
    </Screen>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.lg, gap: spacing.xs },
})
