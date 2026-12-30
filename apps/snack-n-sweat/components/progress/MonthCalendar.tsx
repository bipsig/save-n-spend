import { useMemo, useRef } from 'react'
import { PanResponder, Pressable, StyleSheet, View } from 'react-native'
import type { MonthReply } from '@snack-n-sweat/types'
import Card from '@/components/data/Card'
import { AppText } from '@/components/ui/AppText'
import IconButton from '@/components/ui/IconButton'
import { addMonths, monthLabel, NO_TARGET_LINE, TARGET_NOTE, WEEKDAY_LETTERS, type Cell } from '@/lib/calendar'
import { colors, spacing, touchTarget } from '@/theme'

/** Text is held at twice its size; at that the grid keeps 7 columns and the cells grow. */
const MAX_SCALE = 2

type Props = {
  month: string
  reply: MonthReply | undefined
  cells: (Cell | null)[]
  summary: string | null
  masked: boolean
  canBack: boolean
  canForward: boolean
  onMonth: (month: string) => void
  onDay: (day: string) => void
  /** Opens Goals; undefined while paused. */
  onSetTarget?: () => void
  /** Shown in place of the grid: no saved copy, or the read failed. */
  notice: string | null
  loading: boolean
  /** The eye: privacy mode on, so a tap on the summary peeks. */
  onPeek?: () => void
}

const Mark = ({ cell }: { cell: Cell }) => {
  if (!cell.logged) return <View style={styles.markSpace} />
  return (
    <View style={[styles.markSpace, cell.within && styles.ring]}>
      <View style={styles.dot} />
    </View>
  )
}

// The month calendar (SNW-69, mockup calendar.html A): a dot under a day with a meal, a ring
// round the dot for a finished day within the daily target, today outlined, future days and days
// before the account dimmed. Shape, not colour: an over-target day looks like any logged one.
export default function MonthCalendar({ month, reply, cells, summary, masked, canBack, canForward, onMonth, onDay, onSetTarget, notice, loading, onPeek }: Props) {
  const nav = useRef({ canBack, canForward, month, onMonth })
  nav.current = { canBack, canForward, month, onMonth }
  // A sideways swipe on the grid turns the month, as the arrows do.
  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 24 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
    onPanResponderRelease: (_, g) => {
      const n = nav.current
      if (g.dx < -48 && n.canForward) n.onMonth(addMonths(n.month, 1))
      else if (g.dx > 48 && n.canBack) n.onMonth(addMonths(n.month, -1))
    },
  }), [])
  const label = monthLabel(month)
  const rows: (Cell | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7))
  while (rows.length && rows[rows.length - 1].length < 7) rows[rows.length - 1].push(null)
  const noTarget = reply?.kcalTarget === null

  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <IconButton icon="chevronLeft" accessibilityRole="button" onPress={() => onMonth(addMonths(month, -1))} disabled={!canBack} accessibilityLabel={`Previous month, ${monthLabel(addMonths(month, -1))}`} />
        <AppText size="md" weight="black" style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_SCALE}>{label}</AppText>
        <IconButton icon="chevronRight" accessibilityRole="button" onPress={() => onMonth(addMonths(month, 1))} disabled={!canForward} accessibilityLabel={`Next month, ${monthLabel(addMonths(month, 1))}`} />
      </View>

      {notice ? (
        <View style={styles.notice}>
          <AppText size="sm" weight="bold" style={styles.center} maxFontSizeMultiplier={MAX_SCALE}>{notice}</AppText>
        </View>
      ) : !reply ? (
        <AppText size="sm" color="inkDim" style={styles.center}>{loading ? 'Loading the month...' : ' '}</AppText>
      ) : (
        <>
          <View style={styles.week} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            {WEEKDAY_LETTERS.map((d, i) => <AppText key={i} size="xs" weight="bold" color="inkDim" style={styles.weekday} maxFontSizeMultiplier={MAX_SCALE}>{d}</AppText>)}
          </View>
          <View {...swipe.panHandlers}>
            {rows.map((row, r) => (
              <View key={r} style={styles.week}>
                {row.map((cell, i) => cell === null
                  ? <View key={i} style={styles.cell} />
                  : cell.out
                    ? (
                      <View key={cell.day} style={styles.cell} accessible accessibilityLabel={cell.label} accessibilityState={{ disabled: true }}>
                        <AppText size="sm" weight="semibold" color="inkDim" style={styles.dim} maxFontSizeMultiplier={MAX_SCALE}>{cell.n}</AppText>
                        <View style={styles.markSpace} />
                      </View>
                    )
                    : (
                      <Pressable
                        key={cell.day}
                        onPress={() => onDay(cell.day)}
                        style={({ pressed }) => [styles.cell, cell.today && styles.today, pressed && styles.pressed]}
                        accessibilityRole="button"
                        accessibilityLabel={cell.label}
                        accessibilityHint={cell.today ? 'Opens Today' : 'Opens the day'}
                      >
                        {/* Today's heavier number inside its border is the first to outgrow a narrow column at the largest text. */}
                        <AppText size="sm" weight={cell.today ? 'black' : 'bold'} maxFontSizeMultiplier={MAX_SCALE} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{cell.n}</AppText>
                        <Mark cell={cell} />
                      </Pressable>
                    ))}
              </View>
            ))}
          </View>
          {!!summary && (
            <Pressable onPress={onPeek} disabled={!onPeek} accessibilityRole={onPeek ? 'button' : undefined} accessibilityHint={onPeek ? 'Shows the figures for a moment' : undefined}>
              <AppText size="sm" weight="bold" maxFontSizeMultiplier={MAX_SCALE}>{summary}</AppText>
            </Pressable>
          )}
          <View style={styles.legend} accessible accessibilityLabel={noTarget ? 'Legend: dot, logged' : `Legend: dot, logged. Ringed dot, within your daily target${masked ? ', hidden' : ''}`}>
            <View style={styles.legendItem}>
              <View style={styles.dot} />
              <AppText size="xs" color="inkDim" maxFontSizeMultiplier={MAX_SCALE}>Logged</AppText>
            </View>
            {!noTarget && (
              <View style={styles.legendItem}>
                <View style={[styles.markSpace, styles.ring]}><View style={styles.dot} /></View>
                <AppText size="xs" color="inkDim" maxFontSizeMultiplier={MAX_SCALE}>{masked ? 'Within your daily target (hidden)' : 'Within your daily target'}</AppText>
              </View>
            )}
          </View>
          {noTarget
            ? onSetTarget && (
              <Pressable onPress={onSetTarget} accessibilityRole="button" style={styles.link}>
                <AppText size="xs" weight="bold" color="primary" maxFontSizeMultiplier={MAX_SCALE}>{NO_TARGET_LINE} ›</AppText>
              </Pressable>
            )
            : <AppText size="xs" color="inkDim" maxFontSizeMultiplier={MAX_SCALE}>{TARGET_NOTE}</AppText>}
        </>
      )}
    </Card>
  )
}

const MARK = 14

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, textAlign: 'center' },
  center: { textAlign: 'center' },
  notice: { paddingVertical: spacing.xl, alignItems: 'center' },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center' },
  cell: { flex: 1, minHeight: touchTarget + 6, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1.5, borderColor: 'transparent', paddingVertical: 2 },
  today: { borderColor: colors.primary },
  pressed: { backgroundColor: colors.surface2 },
  dim: { opacity: 0.45 },
  markSpace: { width: MARK, height: MARK, alignItems: 'center', justifyContent: 'center', borderRadius: MARK / 2 },
  ring: { borderWidth: 1.5, borderColor: colors.success },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.primary },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: spacing.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  link: { minHeight: touchTarget, justifyContent: 'center' },
})
