import { useCallback, useEffect, useRef } from 'react'
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native'
import type { BottomSheetModal } from '@gorhom/bottom-sheet'
import { router, type Href } from 'expo-router'
import AppSheet from '@/components/sheets/AppSheet'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import type { Release } from '@/data/releaseNotes'
import { APP_VERSION } from '@/lib/api/base'
import { alsoNewLine, highlightsOf } from '@/lib/whatsNew'
import { useWhatsNew } from '@/store/whatsNew'
import { spacing } from '@/theme'
import NoteRow from './NoteRow'

type Props = {
  release: Release
  /** Skipped versions, newest first. */
  alsoNew: Release[]
  lastSeen: string | null
  /** After the sheet has left, whatever closed it. */
  onDismiss: () => void
}

const TIMELINE = '/whats-new'

// The once-per-version sheet after an update. It presents itself on mount, so mounting it is
// the decision to show it (WhatsNewHost). Every way out counts as seen.
export default function WhatsNewSheet({ release, alsoNew, lastSeen, onDismiss }: Props) {
  const ref = useRef<BottomSheetModal>(null)
  const seenRef = useRef(false)
  const title = `What's new in ${APP_VERSION}`

  useEffect(() => {
    ref.current?.present()
    AccessibilityInfo.announceForAccessibility(title)
  }, [title])

  const seen = useCallback(() => {
    if (seenRef.current) return
    seenRef.current = true
    useWhatsNew.getState().markSeen(APP_VERSION)
  }, [])

  // Seen before the close starts: a programmatic dismiss can skip its completion callback.
  const close = () => {
    seen()
    ref.current?.dismiss()
  }
  const open = (href: string) => {
    close()
    router.push(href as Href)
  }
  const handleDismiss = useCallback(() => {
    seen()
    onDismiss()
  }, [seen, onDismiss])

  const highlights = highlightsOf(release)
  const skipped = lastSeen && alsoNew.length > 0 ? alsoNewLine(lastSeen, alsoNew) : null

  return (
    <AppSheet
      ref={ref}
      onDismiss={handleDismiss}
      footer={(
        <>
          <Button label="Done" onPress={close} />
          <Button label="See everything" variant="ghost" onPress={() => open(TIMELINE)} />
        </>
      )}
    >
      <View style={styles.identity}>
        <Icon name="sparkles" size={22} container="square" containerSize={46} containerRadius={14} gradient="pink" />
        <View style={styles.flex}>
          <Caps>Updated</Caps>
          <AppText size="lg" weight="black" accessibilityRole="header">{title}</AppText>
        </View>
      </View>
      <View style={styles.highlights}>
        {highlights.map((note) => <NoteRow key={note.title} note={note} variant="sheet" />)}
      </View>
      {skipped && (
        <Pressable onPress={() => open(TIMELINE)} accessibilityRole="link" accessibilityLabel={`${skipped} Opens every version.`}>
          <AppText size="xs" color="inkDim">{skipped}</AppText>
        </Pressable>
      )}
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1, gap: 2 },
  highlights: { gap: 14 },
})
