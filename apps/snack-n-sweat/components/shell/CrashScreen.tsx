import { useEffect, useState } from 'react'
import { Pressable, Share, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import GlowBackground from '@/components/shell/GlowBackground'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Icon from '@/components/ui/Icon'
import { makeRequestId } from '@/lib/api/requestId'
import { APP_VERSION_LABEL, currentScreen, reportError, scrubMessage } from '@/lib/errorReporting'
import { colors, spacing } from '@/theme'

type Props = {
  error: Error
  /** Render the screen again. */
  onRetry: () => void
  /** Leave for Today (or Welcome when signed out). */
  onHome: () => void
  homeLabel: string
  /** The screen that threw, when the caller knows it; otherwise the last one the root saw. */
  screen?: string
  /** Signed in only: opens Report a problem as a Bug with this screen and the Ref (SNW-49). */
  onReport?: (ref: string, screen: string) => void
}

// What a screen that throws while rendering shows instead of the app closing. Reported once, on
// first mount, and the Ref it was filed under is on screen, so "it broke" can come with "Ref
// 7K2QXB", which finds the error under Diagnostics > Server.
//
// Shown per screen (ScreenErrorBoundary) so the tabs and back still work, and as the root
// layout's fallback. Built from plain parts and no safe-area or sheet hooks, because the
// fallback renders outside every provider. Report this shows only when signed in (not on the
// root fallback), and opens the form on top rather than resetting first, as in Save n Spend:
// a reset would draw the broken screen again and file a second error under a new Ref.
export default function CrashScreen({ error, onRetry, onHome, homeLabel, screen: thrownOn, onReport }: Props) {
  const [screen] = useState(() => thrownOn ?? currentScreen())
  const [ref] = useState(makeRequestId)
  const [open, setOpen] = useState(false)
  // Sent from an effect: React may render this and throw that render away, which would report twice.
  useEffect(() => {
    reportError(error, { screen, requestId: ref })
  }, [error, screen, ref])

  const share = () => {
    void Share.share({ message: `Snack n Sweat error · Ref ${ref} · on ${screen} · v${APP_VERSION_LABEL}` })
  }

  return (
    <LinearGradient colors={[colors.bgDeep, colors.bg]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.fill}>
      <GlowBackground />
      <View style={styles.wrap}>
        <Icon name="warning" size={22} container="circle" containerSize={46} gradient="red" />
        <AppText size="lg" weight="black" style={styles.center} accessibilityRole="header">Something went wrong</AppText>
        <AppText size="sm" color="inkDim" style={styles.center}>This screen hit an error. Your entries are safe on the server.</AppText>

        <View style={styles.refCard}>
          <AppText size="md" weight="black" selectable style={styles.ref}>Ref {ref}</AppText>
          <Pressable onPress={share} hitSlop={10} style={styles.share} accessibilityRole="button" accessibilityLabel="Share the error reference">
            <Icon name="export" size={15} color="primary" />
            <AppText size="xs" weight="black" color="primary">Share</AppText>
          </Pressable>
        </View>

        <View style={styles.detailsWrap}>
          <Pressable onPress={() => setOpen((o) => !o)} hitSlop={8} accessibilityRole="button" accessibilityState={{ expanded: open }}>
            <AppText size="xs" weight="bold" color="inkDim">{open ? '▾ Details' : '▸ Details'}</AppText>
          </Pressable>
          {open && (
            <View style={styles.details}>
              <AppText size="xs" color="inkSecondary" selectable style={styles.mono}>{scrubMessage(error.message || error.name)}</AppText>
              <AppText size="xs" color="inkDim" style={styles.mono}>on {screen} · v{APP_VERSION_LABEL}</AppText>
            </View>
          )}
        </View>

        <View style={styles.buttons}>
          <Button label="Try again" onPress={onRetry} />
          <Button label={homeLabel} variant="secondary" onPress={onHome} />
          {onReport && <Button label="Report this" variant="ghost" icon="bug" onPress={() => onReport(ref, screen)} />}
        </View>
      </View>
    </LinearGradient>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  wrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: spacing.md, paddingHorizontal: 20 },
  center: { textAlign: 'center' },
  refCard: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  ref: { letterSpacing: 2 },
  share: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  detailsWrap: { alignSelf: 'stretch', gap: spacing.sm },
  details: { gap: 4, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.glassBorder, backgroundColor: colors.surface2 },
  mono: { fontFamily: 'Menlo', lineHeight: 17 },
  buttons: { alignSelf: 'stretch', gap: spacing.md, marginTop: spacing.xs },
})
