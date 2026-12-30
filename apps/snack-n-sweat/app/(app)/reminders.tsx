import { useCallback, useEffect, useState } from 'react'
import { AppState, Linking, StyleSheet, View } from 'react-native'
import Card from '@/components/data/Card'
import SettingsRow from '@/components/rows/SettingsRow'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Icon from '@/components/ui/Icon'
import { askPermission, readPermission, type Permission } from '@/lib/reminderSchedule'
import { hasWaterGoal, REMINDER_KEYS, REMINDER_LABEL, REMINDER_WHEN, WEIGH_IN_SKIP_DAYS, type ReminderKey } from '@/lib/reminders'
import { useReminders } from '@/store/reminders'
import { useSession } from '@/store/session'
import { spacing } from '@/theme'

// More > This phone > Reminders (SNW-54, mockup reminders.html). Local reminders only, kept on
// this phone; iOS is asked for permission only when the first switch goes on. The screen names
// the period, never the hour (ruling Q12).
export default function Reminders() {
  const prefs = useReminders((s) => s.prefs)
  const waterGoal = useSession((s) => s.user?.goals.waterGlasses ?? null)
  const [permission, setPermission] = useState<Permission | null>(null)

  const refresh = useCallback(() => void readPermission().then((answer) => {
    setPermission(answer)
    // Deleting the app resets iOS's answer but not the keychain, so after a SideStore update the
    // saved switches would read on with nothing scheduled: they start again from off.
    if (answer === 'undetermined') useReminders.getState().clear()
  }), [])
  useEffect(() => {
    refresh()
    // Back from iOS Settings: the answer may have changed there.
    const sub = AppState.addEventListener('change', (state) => state === 'active' && refresh())
    return () => sub.remove()
  }, [refresh])

  const denied = permission === 'denied'

  const toggle = async (key: ReminderKey, on: boolean) => {
    if (on && permission !== 'granted') {
      const answer = await askPermission()
      setPermission(answer)
      if (answer !== 'granted') return
    }
    useReminders.getState().set(key, on)
  }

  return (
    <ScreenScaffold title="Reminders" back peek={false}>
      {denied && (
        <Card style={styles.denied}>
          <View style={styles.deniedHead}>
            <Icon name="warning" size={17} container="square" containerSize={34} containerRadius={11} gradient="amber" />
            <View style={styles.deniedText}>
              <AppText size="sm" weight="bold">Notifications are off for Snack n Sweat</AppText>
              <AppText size="xs" color="inkDim">Turn them on in iOS Settings to get reminders.</AppText>
            </View>
          </View>
          <Button label="Open Settings" variant="secondary" size="sm" onPress={() => void Linking.openSettings()} />
        </Card>
      )}

      <Card padded={false} style={styles.group}>
        {REMINDER_KEYS.map((key, i) => (
          <SettingsRow
            key={key}
            kind="toggle"
            first={i === 0}
            icon={key === 'water' ? 'water' : 'bell'}
            tint={key === 'water' ? 'blue' : 'amber'}
            label={REMINDER_LABEL[key]}
            sub={REMINDER_WHEN[key]}
            on={permission === 'granted' && prefs[key]}
            locked={denied || permission === null}
            onToggle={(on) => void toggle(key, on)}
          />
        ))}
      </Card>

      {permission === 'undetermined' && (
        <AppText size="xs" color="inkDim" style={styles.note}>
          Snack n Sweat will ask to send notifications. You can turn each reminder off here.
        </AppText>
      )}
      <AppText size="xs" color="inkDim" style={styles.note}>
        {`A reminder is skipped on a day you've already logged that meal, the weigh-in when you added a weight in the last ${WEIGH_IN_SKIP_DAYS} days, and water for the rest of the day once you reach your water goal.`}
      </AppText>
      {!hasWaterGoal(waterGoal) && (
        <AppText size="xs" color="inkDim" style={styles.note}>Set a water goal in Goals to skip them once you reach it.</AppText>
      )}
      <AppText size="xs" color="inkDim" style={styles.note}>
        Reminders say only which meal, or water. They never show what you ate or any figure, even with privacy mode off. They pause if you don&apos;t open the app for a week.
      </AppText>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  group: { paddingVertical: 2 },
  denied: { gap: spacing.md },
  deniedHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  deniedText: { flex: 1, gap: 4 },
  note: { paddingHorizontal: 2, lineHeight: 18 },
})
