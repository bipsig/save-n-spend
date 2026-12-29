import { Fragment, useEffect, useRef } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import TimelineEntry, { MonthLabel, RAIL_CENTRE, RAIL_GUTTER } from '@/components/whatsNew/TimelineEntry'
import { APP_VERSION } from '@/lib/api/base'
import { compareVersions, monthGroups, nextTap, shippedFor, sinceLine } from '@/lib/whatsNew'
import { useSettings } from '@/store/settings'
import { toast } from '@/store/toast'
import { useWhatsNew } from '@/store/whatsNew'
import { colors, spacing } from '@/theme'

const SHIPPED = shippedFor(APP_VERSION)

// More > What's new: every version this build knows, newest first, under month headers.
export default function WhatsNew() {
  const groups = monthGroups(SHIPPED)
  const since = sinceLine(SHIPPED)

  useEffect(() => {
    useWhatsNew.getState().markSeen(APP_VERSION)
  }, [])

  // The hidden developer switch: seven quick taps on "You're on". From the fourth a toast counts
  // down, so the gesture is found once started.
  const taps = useRef({ count: 0, last: 0 })
  const tapVersion = () => {
    const now = Date.now()
    const t = nextTap(taps.current.count, taps.current.last, now)
    taps.current = { count: t.count, last: now }
    if (t.toggle) {
      const on = !useSettings.getState().diagnostics
      useSettings.getState().setDiagnostics(on)
      toast.info(on ? "Diagnostics on. It's at the bottom of More" : 'Diagnostics off')
    }
    else if (t.left <= 3) toast.info(`${t.left} more ${t.left === 1 ? 'tap' : 'taps'}`)
  }

  return (
    <ScreenScaffold title="What's new" back peek={false}>
      <View style={styles.you}>
        <Pressable onPress={tapVersion} accessibilityRole="text" accessibilityLabel={`You're on ${APP_VERSION}`}>
          <AppText size="sm" weight="bold" color="inkSecondary">{`You're on ${APP_VERSION}`}</AppText>
        </Pressable>
        {since && <AppText size="xs" color="inkDim">{since}</AppText>}
      </View>

      <View style={styles.timeline}>
        <LinearGradient colors={[colors.primary, `${colors.primary}59`, colors.line]} locations={[0, 0.15, 0.4]} style={styles.rail} pointerEvents="none" />
        {groups.map((group) => (
          <Fragment key={group.key}>
            <MonthLabel label={group.label} />
            {group.releases.map((release) => (
              <TimelineEntry
                key={release.version}
                release={release}
                top={release === SHIPPED[0]}
                current={compareVersions(release.version, APP_VERSION) === 0}
                onPress={() => router.push(`/whats-new/${release.version}`)}
              />
            ))}
          </Fragment>
        ))}
      </View>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  you: { gap: 3, paddingHorizontal: 2 },
  timeline: { gap: spacing.lg, paddingLeft: RAIL_GUTTER },
  rail: { position: 'absolute', left: RAIL_CENTRE - 1, top: 30, bottom: 30, width: 2, borderRadius: 1 },
})
