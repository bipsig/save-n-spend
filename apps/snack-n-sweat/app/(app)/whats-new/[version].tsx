import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { router, useLocalSearchParams, type Href } from 'expo-router'
import Card from '@/components/data/Card'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Caps from '@/components/ui/Caps'
import NoteRow from '@/components/whatsNew/NoteRow'
import { KIND_LOOK } from '@/components/whatsNew/kinds'
import type { NoteKind, ReleaseNote } from '@/data/releaseNotes'
import { APP_VERSION } from '@/lib/api/base'
import { foldNotes, formatReleaseDate, releaseFor, sectionsOf, shippedFor } from '@/lib/whatsNew'
import { spacing } from '@/theme'

const Section = ({ kind, notes }: { kind: NoteKind; notes: ReleaseNote[] }) => {
  const [expanded, setExpanded] = useState(false)
  const { shown, hidden } = foldNotes(notes, expanded)
  return (
    <View style={styles.section}>
      <Caps header>{KIND_LOOK[kind].label}</Caps>
      <Card padded={false} style={styles.card}>
        {shown.map((note, i) => <NoteRow key={note.title} note={note} first={i === 0} onOpen={(href) => router.push(href as Href)} />)}
        {hidden > 0 && (
          <Pressable onPress={() => setExpanded(true)} style={styles.more} accessibilityRole="button">
            <AppText size="xs" weight="black" color="primary">{`Show ${hidden} more`}</AppText>
          </Pressable>
        )}
      </Card>
    </View>
  )
}

// One version's notes: New, Improved, Fixed.
export default function VersionNotes() {
  const { version = '' } = useLocalSearchParams<{ version: string }>()
  // Only versions this build has shipped: a link to notes written ahead shows nothing.
  const release = releaseFor(version, shippedFor(APP_VERSION))
  if (!release) {
    return (
      <ScreenScaffold title="What's new" back peek={false}>
        <Card style={styles.card}>
          <AppText size="sm" weight="bold">No notes for this version</AppText>
          <AppText size="xs" color="inkDim">Every version&apos;s notes are in What&apos;s new.</AppText>
        </Card>
      </ScreenScaffold>
    )
  }
  return (
    <ScreenScaffold title={release.version} subtitle={`${formatReleaseDate(release.date)} · ${release.headline}`} back peek={false}>
      {sectionsOf(release).map((s) => <Section key={`${release.version}-${s.kind}`} kind={s.kind} notes={s.notes} />)}
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  card: { paddingVertical: 2, gap: spacing.xs },
  more: { paddingVertical: 12, paddingHorizontal: 16 },
})
