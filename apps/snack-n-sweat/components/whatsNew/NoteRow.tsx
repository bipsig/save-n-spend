import { Pressable, StyleSheet, View } from 'react-native'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import type { ReleaseNote } from '@/data/releaseNotes'
import { spacing } from '@/theme'
import { ICON_TINT, KIND_LOOK } from './kinds'

type Props = {
  note: ReleaseNote
  /** `sheet` is the post-update sheet's tighter row. */
  variant?: 'page' | 'sheet'
  first?: boolean
  onOpen?: (href: string) => void
}

// One note: its chip, the title, the detail, and "See it" when it links to a screen.
export default function NoteRow({ note, variant = 'page', first = false, onOpen }: Props) {
  const icon = note.icon ?? KIND_LOOK[note.kind].icon
  const tint = note.icon ? ICON_TINT[note.icon] ?? KIND_LOOK[note.kind].tint : KIND_LOOK[note.kind].tint
  const sheet = variant === 'sheet'
  return (
    <View style={[styles.row, sheet ? styles.sheetRow : styles.pageRow, !first && !sheet && styles.divider]}>
      <Icon name={icon} size={sheet ? 14 : 16} container="square" containerSize={sheet ? 26 : 30} containerRadius={9} gradient={tint} />
      <View style={styles.text}>
        <AppText size="sm" weight="bold">{note.title}</AppText>
        {note.detail && <AppText size="xs" color="inkDim">{note.detail}</AppText>}
        {note.link && onOpen && (
          <Pressable onPress={() => onOpen(note.link!)} hitSlop={8} accessibilityRole="link" accessibilityLabel={`See it: ${note.title}`}>
            <AppText size="xs" weight="black" color="primary">See it ›</AppText>
          </Pressable>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  pageRow: { paddingVertical: 14, paddingHorizontal: 16 },
  sheetRow: { paddingVertical: 2 },
  divider: { borderTopWidth: 1, borderTopColor: 'rgba(255,220,200,0.06)' },
  text: { flex: 1, gap: 3 },
})
