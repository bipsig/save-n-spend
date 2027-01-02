import { useCallback, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import Card from '@/components/data/Card'
import SettingsRow from '@/components/rows/SettingsRow'
import { withoutCover } from '@/components/shell/AppLockGate'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import ExportSheet from '@/components/sheets/ExportSheet'
import LockAfterSheet from '@/components/sheets/LockAfterSheet'
import RestoreSheet from '@/components/sheets/RestoreSheet'
import SignOutSheet from '@/components/sheets/SignOutSheet'
import { pickRestoreFile, type PickedFile } from '@/lib/restore'
import { AppText } from '@/components/ui/AppText'
import Avatar from '@/components/ui/Avatar'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import { signOut } from '@/lib/account'
import { appleMealModel } from '@/lib/food/appleReader'
import { HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { fieldFor, goalText } from '@/lib/goals'
import { initialsOf } from '@/lib/initials'
import { authenticate, lockCapability, type LockCapability } from '@/lib/lock'
import { readPermission, type Permission } from '@/lib/reminderSchedule'
import { remindersValue } from '@/lib/reminders'
import { useTriageList } from '@/lib/triageApi'
import { APP_VERSION } from '@/lib/api/base'
import { useMyReports, useRepliesLabel } from '@/lib/feedbackApi'
import { mailUs } from '@/lib/mail'
import { ANSWER_DAYS, DATA_REQUEST_EMAIL } from '@/lib/notice'
import { useOutbox } from '@/store/outbox'
import { useSession } from '@/store/session'
import { useReminders } from '@/store/reminders'
import { autoLockLabel, useSettings } from '@/store/settings'
import { toast } from '@/store/toast'
import { useWhatsNewState } from '@/store/whatsNew'
import { colors, spacing } from '@/theme'

const KCAL = fieldFor('kcalTarget')

// Turning the lock on proves the phone can do it and that it's the owner, as Save n Spend's
// Settings does: a switch that turns on with no Face ID set up would lock nothing.
const toggleAppLock = async (on: boolean) => {
  if (!on) {
    useSettings.getState().setAppLock(false)
    toast.info('App lock is off')
    return
  }
  const capability = await lockCapability()
  if (!capability.available) {
    toast.error(capability.label)
    return
  }
  if (!(await withoutCover(() => authenticate("Confirm it's you to turn on App lock")))) {
    toast.error("Couldn't confirm it was you, so App lock stayed off.")
    return
  }
  useSettings.getState().setAppLock(true)
  toast.success('App lock is on')
}

// More is Snack n Sweat's settings page (m3-design Q1, mockup more.html): the profile card
// (opens Account), Goals, then This phone (privacy mode, App lock, Lock after, Reminders, and where
// the on-device model runs, Read meals with Apple Intelligence), Your
// data and App, then Sign out alone. Privacy mode is switched only here; the header eye only peeks. Diagnostics shows once seven taps in
// What's new switch it on.
export default function More() {
  const masked = usePrivacyMask()
  const user = useSession((s) => s.user)
  const privacyMode = useSettings((s) => s.privacyMode)
  const diagnostics = useSettings((s) => s.diagnostics)
  const appLock = useSettings((s) => s.appLock)
  const autoLockSeconds = useSettings((s) => s.autoLockSeconds)
  const readMeals = useSettings((s) => s.readMeals)
  // Apple Intelligence can be turned on in iOS Settings while the app waits, so it is read on focus.
  const [modelHere, setModelHere] = useState(false)
  const reminders = useReminders((s) => s.prefs)
  const [capability, setCapability] = useState<LockCapability | null>(null)
  const [lockAfterOpen, setLockAfterOpen] = useState(false)
  const [notifications, setNotifications] = useState<Permission | null>(null)
  // Report a problem's "1 reply" and Triage's "3 open" come from the same reads My reports and
  // Triage make (no push, m3-design 4), refreshed each time More comes into view.
  const canTriage = useSession((s) => s.canTriage)
  const replies = useRepliesLabel()
  const { refetch: refetchReports } = useMyReports()
  const triage = useTriageList('open', canTriage)
  const { refetch: refetchTriage } = triage
  // Read on focus: Face ID can be set up in iOS Settings while the app waits in the background.
  useFocusEffect(useCallback(() => {
    void lockCapability().then(setCapability)
    void readPermission().then(setNotifications)
    void appleMealModel.available().then(setModelHere)
    void refetchReports()
    if (canTriage) void refetchTriage()
  }, [refetchReports, refetchTriage, canTriage]))
  const openCount = triage.data?.open
  const { showNewTag } = useWhatsNewState()
  const [exporting, setExporting] = useState(false)
  const [restoring, setRestoring] = useState<PickedFile | null>(null)
  // A file that can't be restored is refused here, before the sheet (mockup restore.html).
  const pickRestore = async () => {
    try {
      const picked = await withoutCover(pickRestoreFile)
      if (!picked) return
      if (picked.ok) setRestoring(picked)
      else toast.error(picked.message)
    }
    catch {
      toast.error("Couldn't read that file. Try again")
    }
  }
  const unsynced = useOutbox((s) => s.items.length)
  const [signingOut, setSigningOut] = useState(false)
  const kcalTarget = user?.goals.kcalTarget ?? null
  const shownName = user?.name ?? user?.email ?? ''
  return (
    <ScreenScaffold title="More">
      <PressableScale onPress={() => router.push('/account')} scaleTo={0.98} accessibilityLabel={`${shownName}. Opens Account.`}>
        <Card style={styles.profileCard}>
          <Avatar initials={initialsOf(shownName)} size="lg" gradient />
          <View style={styles.profileInfo}>
            <AppText size="md" weight="black" numberOfLines={1}>{shownName}</AppText>
            {!!user?.name && <AppText size="xs" color="inkDim" numberOfLines={1}>{user.email}</AppText>}
          </View>
          <Icon name="chevronRight" size={18} color="inkDim" />
        </Card>
      </PressableScale>

      <Card padded={false} style={styles.group}>
        <SettingsRow
          kind="value"
          first
          icon="goals"
          tint="orange"
          label="Goals"
          value={kcalTarget === null ? '' : goalText(KCAL, kcalTarget, masked)}
          accessibilityLabel={kcalTarget === null ? 'Goals' : `Goals, ${masked ? HIDDEN_LABEL : goalText(KCAL, kcalTarget, false)}`}
          onPress={() => router.push('/goals')}
        />
        <SettingsRow kind="nav" icon="layers" tint="violet" label="Your routines" sub="Saved lists of exercises to start a workout from" onPress={() => router.push('/routines')} />
      </Card>

      <Caps header style={styles.groupLabel}>This phone</Caps>
      <Card padded={false} style={styles.group}>
        <SettingsRow
          kind="toggle"
          first
          icon="privacy"
          tint="violet"
          label="Privacy mode"
          sub="Hides every figure on this phone. Tap a hidden figure to peek."
          on={privacyMode}
          onToggle={(on) => useSettings.getState().setPrivacyMode(on)}
        />
        <SettingsRow
          kind="toggle"
          icon="faceId"
          tint="blue"
          label="App lock"
          sub={capability?.label}
          on={appLock}
          onToggle={(on) => void toggleAppLock(on)}
        />
        <SettingsRow
          kind="value"
          icon="clock"
          tint="indigo"
          label="Lock after"
          value={autoLockLabel(autoLockSeconds)}
          dimmed={!appLock}
          onPress={() => setLockAfterOpen(true)}
        />
        <SettingsRow kind="value" icon="bell" tint="amber" label="Reminders" value={notifications === 'granted' ? remindersValue(reminders) : 'Off'} onPress={() => router.push('/reminders')} />
        {modelHere && (
          <SettingsRow
            kind="toggle"
            icon="sparkles"
            tint="pink"
            label="Read meals with Apple Intelligence"
            sub="Read on this iPhone, never sent anywhere. Off reads meals with the built-in rules."
            on={readMeals}
            onToggle={(on) => useSettings.getState().setReadMeals(on)}
          />
        )}
      </Card>

      <Caps header style={styles.groupLabel}>Your data</Caps>
      <Card padded={false} style={styles.group}>
        <SettingsRow kind="nav" first icon="export" tint="teal" label="Export my data" sub="JSON, CSV or a PDF report, to your share sheet" onPress={() => setExporting(true)} />
        <SettingsRow kind="nav" icon="upload" tint="green" label="Restore from a file" sub="Adds entries from a JSON export" onPress={() => void pickRestore()} />
        <SettingsRow kind="nav" icon="info" tint="amber" label="About the figures" sub="USDA FoodData Central, our recipes, 2024 Adult Compendium" onPress={() => router.push('/about')} />
        <SettingsRow kind="nav" icon="mail" tint="blue" label="Data requests" sub={`${DATA_REQUEST_EMAIL} · answered within ${ANSWER_DAYS} days`} onPress={() => void mailUs('Snack n Sweat data request')} />
      </Card>

      <Caps header style={styles.groupLabel}>App</Caps>
      <Card padded={false} style={styles.group}>
        <SettingsRow
          kind="value"
          first
          icon="sparkles"
          tint="pink"
          label="What's new"
          value={APP_VERSION}
          tag={showNewTag ? <View style={styles.newTag}><AppText size="xs" weight="black" color="onBrand">NEW</AppText></View> : undefined}
          accessibilityLabel={`What's new, ${APP_VERSION}${showNewTag ? ', new notes' : ''}`}
          onPress={() => router.push('/whats-new')}
        />
        <SettingsRow kind="nav" icon="help" tint="teal" label="Help" sub="How the figures and the streak work" onPress={() => router.push('/help')} />
        <SettingsRow kind="nav" icon="bug" tint="red" label="Report a problem" sub={replies ?? undefined} onPress={() => router.push({ pathname: '/feedback', params: { from: '/more' } })} />
        <SettingsRow kind="nav" icon="privacy" tint="violet" label="Privacy policy" onPress={() => router.push('/privacy-policy')} />
        {canTriage && <SettingsRow kind="value" icon="list" tint="indigo" label="Triage" value={openCount === undefined ? '' : `${openCount} open`} onPress={() => router.push('/triage')} />}
        {diagnostics && <SettingsRow kind="nav" icon="tools" tint="lime" label="Diagnostics" onPress={() => router.push('/diagnostics')} />}
      </Card>

      <Card padded={false} style={styles.group}>
        <SettingsRow kind="danger" first icon="signOut" label="Sign out" onPress={() => (unsynced > 0 ? setSigningOut(true) : void signOut())} />
      </Card>
      <RestoreSheet picked={restoring} onClose={() => setRestoring(null)} />
      <SignOutSheet visible={signingOut} unsynced={unsynced} onClose={() => setSigningOut(false)} onSignOut={() => { setSigningOut(false); void signOut() }} />
      <ExportSheet visible={exporting} onClose={() => setExporting(false)} />
      <LockAfterSheet visible={lockAfterOpen} onClose={() => setLockAfterOpen(false)} />
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  profileInfo: { flex: 1, gap: 3 },
  groupLabel: { paddingHorizontal: 2, marginTop: spacing.xs },
  group: { paddingVertical: 2 },
  newTag: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: colors.primary },
})
