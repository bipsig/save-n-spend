import { StyleSheet, View } from 'react-native'
import Card from '@/components/data/Card'
import { AppText } from '@/components/ui/AppText'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import type { Release } from '@/data/releaseNotes'
import { countsLine, formatReleaseDate, highlightsOf } from '@/lib/whatsNew'
import { colors, spacing, withAlpha } from '@/theme'

/** The rail's gutter and the dot's centre in it. */
export const RAIL_GUTTER = 22
export const RAIL_CENTRE = 6

export const MonthLabel = ({ label }: { label: string }) => <Caps header style={styles.month}>{label}</Caps>

type Props = { release: Release; top: boolean; current: boolean; onPress: () => void }

// One version on the timeline: its dot on the rail, then a card. The top entry shows its
// highlights; the others open their detail.
export default function TimelineEntry({ release, top, current, onPress }: Props) {
  const highlights = top ? highlightsOf(release) : []
  return (
    <View>
      <View style={[styles.dot, top ? styles.dotTop : styles.dotOld]} />
      <PressableScale onPress={onPress} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={`${release.version}, ${release.headline}, ${formatReleaseDate(release.date)}`}>
        <Card style={[styles.card, top && styles.cardTop]}>
          <View style={styles.head}>
            <AppText size="md" weight="black">{release.version}</AppText>
            {current ? (
              <View style={styles.badge}><AppText size="xs" weight="bold" color="success">You&apos;re on this</AppText></View>
            ) : (
              <Icon name="chevronRight" size={18} color="inkDim" />
            )}
          </View>
          <AppText size="sm" weight="bold">{release.headline}</AppText>
          <AppText size="xs" color="inkDim">{[formatReleaseDate(release.date), countsLine(release)].filter(Boolean).join(' · ')}</AppText>
          {highlights.length > 0 && (
            <View style={styles.highlights}>
              {highlights.map((n) => (
                <View key={n.title} style={styles.highlight}>
                  <Icon name="sparkles" size={13} color="primary" />
                  <AppText size="xs" weight="semibold" style={styles.flex}>{n.title}</AppText>
                </View>
              ))}
            </View>
          )}
        </Card>
      </PressableScale>
    </View>
  )
}

const styles = StyleSheet.create({
  month: { marginLeft: 0, marginBottom: -spacing.sm },
  dot: { position: 'absolute', left: RAIL_CENTRE - RAIL_GUTTER - 6, top: 26, width: 12, height: 12, borderRadius: 6 },
  dotTop: { backgroundColor: colors.primary, shadowColor: colors.primary, shadowOpacity: 0.7, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  dotOld: { backgroundColor: colors.bg, borderWidth: 2, borderColor: colors.gray500 },
  card: { gap: 4 },
  cardTop: { backgroundColor: withAlpha(colors.primary, 0.16), borderColor: withAlpha(colors.primary, 0.3) },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: colors.successSoft },
  highlights: { gap: 6, marginTop: spacing.sm },
  highlight: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  flex: { flex: 1 },
})
