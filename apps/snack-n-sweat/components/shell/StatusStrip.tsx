import { StyleSheet, View } from 'react-native'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import { useConnectivity } from '@/store/connectivity'
import { radius, spacing, useColors } from '@/theme'

// Paused (503 from the server, design 2.1) or offline: says so above a screen showing its saved copy.
export default function StatusStrip({ fromCache }: { fromCache: boolean }) {
  const c = useColors()
  const paused = useConnectivity((s) => s.paused)
  const offline = useConnectivity((s) => s.offline)
  if (!paused && !(offline && fromCache)) return null
  return (
    <View style={[styles.strip, { backgroundColor: c.warningSoft, borderColor: c.warning }]} accessibilityLiveRegion="polite">
      <Icon name={paused ? 'info' : 'offline'} size={18} color="warning" />
      <AppText size="xs" color="ink" style={styles.text}>
        {paused ? (
          <><AppText size="xs" weight="bold">Snack n Sweat is paused.</AppText> Your entries are safe and will be back soon. You can still look at the saved copy.</>
        ) : (
          <><AppText size="xs" weight="bold">Offline.</AppText> Showing the saved copy.</>
        )}
      </AppText>
    </View>
  )
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', borderWidth: 1, borderRadius: radius.sm, padding: spacing.md },
  text: { flex: 1 },
})
