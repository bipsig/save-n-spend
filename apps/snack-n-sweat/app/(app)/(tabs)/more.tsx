import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import Card from '@/components/data/Card'
import SettingsRow from '@/components/rows/SettingsRow'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import ExportSheet from '@/components/sheets/ExportSheet'
import { AppText } from '@/components/ui/AppText'
import Avatar from '@/components/ui/Avatar'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import { signOut } from '@/lib/account'
import { HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { fieldFor, goalText } from '@/lib/goals'
import { initialsOf } from '@/lib/initials'
import { APP_VERSION } from '@/lib/api/base'
import { mailUs } from '@/lib/mail'
import { ANSWER_DAYS, DATA_REQUEST_EMAIL } from '@/lib/notice'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { useWhatsNewState } from '@/store/whatsNew'
import { colors, spacing } from '@/theme'

const KCAL = fieldFor('kcalTarget')

// More is Snack n Sweat's settings page (m3-design Q1, mockup more.html): the profile card
// (opens Account), Goals, then This phone, Your data and App, then Sign out alone. Privacy mode
// is switched only here; the header eye only peeks. Diagnostics shows once seven taps in
// What's new switch it on.
export default function More() {
  const masked = usePrivacyMask()
  const user = useSession((s) => s.user)
  const privacyMode = useSettings((s) => s.privacyMode)
  const diagnostics = useSettings((s) => s.diagnostics)
  const { showNewTag } = useWhatsNewState()
  const [exporting, setExporting] = useState(false)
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
      </Card>

      <Caps header style={styles.groupLabel}>Your data</Caps>
      <Card padded={false} style={styles.group}>
        <SettingsRow kind="nav" first icon="export" tint="teal" label="Export my data" sub="JSON or CSV, to your share sheet" onPress={() => setExporting(true)} />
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
        <SettingsRow kind="nav" icon="privacy" tint="violet" label="Privacy policy" onPress={() => router.push('/privacy-policy')} />
        {diagnostics && <SettingsRow kind="nav" icon="tools" tint="lime" label="Diagnostics" onPress={() => router.push('/diagnostics')} />}
      </Card>

      <Card padded={false} style={styles.group}>
        <SettingsRow kind="danger" first icon="signOut" label="Sign out" onPress={() => void signOut()} />
      </Card>
      <ExportSheet visible={exporting} onClose={() => setExporting(false)} />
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
