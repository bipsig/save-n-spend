import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Chip from '@/components/ui/Chip'
import SegmentedControl from '@/components/ui/SegmentedControl'
import Toggle from '@/components/ui/Toggle'
import type { ExportFormat } from '@snack-n-sweat/types'
import { firstDayOf } from '@/lib/days'
import type { ReportSize } from '@/lib/api/contract'
import { EXPORT_FORMATS, exportData, exportPdf, reportSize } from '@/lib/exportData'
import { useTodayReply } from '@/lib/query/useTodayReply'
import { NUTRIENT_ROWS, PDF_PERIODS, daysIn, exercisePagesLine, exercisesShown, mealPagesLine, nutrientCardKeys, nutrientPagesLine, pageEstimate, pagesLine, periodRange, type PdfPeriod } from '@/lib/healthPdf'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { toast } from '@/store/toast'
import { colors, spacing } from '@/theme'

type Props = { visible: boolean; onClose: () => void }
type Format = ExportFormat | 'pdf'

const PDF_BLURB = 'A report of what you ate, your workouts, weight and water, with every figure marked as an estimate.'

// Export my data (design 2.8), shaped like Save n Spend's export sheet: pick a format, one CTA
// that says what it builds, refused offline because an export is never served from the cache.
// PDF (SNW-60, mockup export-pdf.html) adds a period and three switches; its sections are fixed
// (ruling Q19). Nutrients (SNW-67 design 10.3) and Exercises (SNW-120 16.3) are off by default. It stays open while a newer
// notice waits (SNW-31).
export default function ExportSheet({ visible, onClose }: Props) {
  const [format, setFormat] = useState<Format>('json')
  const [period, setPeriod] = useState<PdfPeriod>('30d')
  const [chart, setChart] = useState(true)
  const [meals, setMeals] = useState(false)
  const [nutrients, setNutrients] = useState(false)
  const [exercises, setExercises] = useState(false)
  const [busy, setBusy] = useState(false)
  // What the meal pages will hold, counted for the period shown, so the page line counts meals.
  const [counted, setCounted] = useState<{ key: string; size: ReportSize | null } | null>(null)
  const offline = useConnectivity((s) => s.offline)
  const privacyMode = useSettings((s) => s.privacyMode)
  const user = useSession((s) => s.user)
  const timeZone = user?.timeZone ?? 'Asia/Kolkata'
  // The account's today, as Today takes it, so a PDF's period ends on the day Today shows.
  const { today } = useTodayReply(timeZone)
  useEffect(() => {
    if (!visible) return
    setFormat('json')
    setPeriod('30d')
    setChart(true)
    setMeals(false)
    setNutrients(false)
    setExercises(false)
    setCounted(null)
  }, [visible])
  const sheet = usePresented(visible)
  const pdf = format === 'pdf'
  const chosen = EXPORT_FORMATS.find((f) => f.key === format)
  const range = periodRange(period, today)
  const days = daysIn(range)
  // The nutrient cards: protein, carbs and fat, and one per other nutrient with a target.
  const cards = nutrientCardKeys(user?.nutrientTargets).length
  const key = `${range.from}:${range.to}`
  useEffect(() => {
    if (!visible || !pdf || offline || counted?.key === key) return
    let live = true
    reportSize(range).then((size) => { if (live) setCounted({ key, size }) }, () => { if (live) setCounted({ key, size: null }) })
    return () => { live = false }
  }, [visible, pdf, offline, key, counted])
  const size = counted?.key === key ? counted.size : null
  const failed = counted?.key === key && counted.size === null
  // Exercises (SNW-120 16.3): shown once the period is counted and has one; hidden, it is off.
  const showExercises = exercisesShown(size)
  const withExercises = exercises && showExercises
  const exerciseRows = size?.exercises ?? 0
  const layout = { cards, nutrients: nutrients ? NUTRIENT_ROWS : 0, exercises: withExercises ? exerciseRows : 0 }

  const run = async () => {
    setBusy(true)
    try {
      if (pdf) {
        await exportPdf(period, { chart, meals, nutrients, exercises: withExercises, name: user?.name ?? '', sinceDay: user ? firstDayOf(user, timeZone) : null }, today, timeZone)
        toast.success('Your report exported as PDF')
      }
      else {
        await exportData(format, today)
        toast.success(`Your data exported as ${chosen?.label ?? format.toUpperCase()}`)
      }
      onClose()
    }
    catch (err) {
      toast.fromError(err, "Couldn't export your data. Try again")
    }
    finally {
      setBusy(false)
    }
  }

  return (
    <AppSheet
      ref={sheet}
      onDismiss={onClose}
      scrollable
      footer={
        <SheetFooter>
          <Button
            label={offline ? 'Needs a connection' : pdf ? 'Make PDF' : `Export ${chosen?.label ?? ''}`}
            icon={pdf && !offline ? 'pdf' : undefined}
            onPress={() => void run()}
            disabled={offline}
            loading={busy}
          />
        </SheetFooter>
      }
    >
      <AppText size="lg" weight="black" accessibilityRole="header">Export my data</AppText>
      {!pdf && <AppText size="sm" color="inkDim">A copy of everything this account keeps, as a file for your share sheet.</AppText>}
      <View style={styles.section}>
        {!pdf && <Caps>Format</Caps>}
        <SegmentedControl
          segments={[...EXPORT_FORMATS.map((f) => ({ key: f.key as Format, label: f.label })), { key: 'pdf' as Format, label: 'PDF' }]}
          value={format}
          onChange={setFormat}
          accessibilityLabel="Format"
        />
        <AppText size="xs" color="inkDim">{pdf ? PDF_BLURB : chosen?.blurb}</AppText>
      </View>
      {pdf && (
        <>
          <View style={styles.section}>
            <Caps>Period</Caps>
            <View style={styles.chips}>
              {PDF_PERIODS.map((p) => <Chip key={p.key} label={p.label} size="sm" selected={period === p.key} onPress={() => setPeriod(p.key)} />)}
            </View>
          </View>
          <View>
            <View style={styles.switchRow}>
              <View style={styles.flex}>
                <AppText size="sm" weight="bold">Weight chart</AppText>
                <AppText size="xs" color="inkDim">Trend, average line and your target</AppText>
              </View>
              <Toggle value={chart} onValueChange={setChart} label="Weight chart" />
            </View>
            <View style={[styles.switchRow, styles.divider]}>
              <View style={styles.flex}>
                <AppText size="sm" weight="bold">Nutrients</AppText>
                <AppText size="xs" color="inkDim">Each nutrient's average a day, over tracked days. {nutrientPagesLine(days, chart, cards)}</AppText>
              </View>
              <Toggle value={nutrients} onValueChange={setNutrients} label="Nutrients" />
            </View>
            {showExercises && (
              <View style={[styles.switchRow, styles.divider]}>
                <View style={styles.flex}>
                  <AppText size="sm" weight="bold">Exercises</AppText>
                  <AppText size="xs" color="inkDim">Each exercise's sessions, sets, best set and volume. {exercisePagesLine(days, chart, exerciseRows, { cards, nutrients: nutrients ? NUTRIENT_ROWS : 0 })}</AppText>
                </View>
                <Toggle value={exercises} onValueChange={setExercises} label="Exercises" />
              </View>
            )}
            <View style={[styles.switchRow, styles.divider]}>
              <View style={styles.flex}>
                <AppText size="sm" weight="bold">Every meal</AppText>
                <AppText size="xs" color="inkDim">{failed ? 'Every meal in the period' : mealPagesLine(days, chart, size, layout)}</AppText>
              </View>
              <Toggle value={meals} onValueChange={setMeals} label="Every meal" />
            </View>
          </View>
          {meals && failed
            ? privacyMode && <AppText size="xs" color="inkDim">The PDF shows every figure, even with privacy mode on.</AppText>
            : <AppText size="xs" color="inkDim">{pagesLine(meals ? (size && pageEstimate(days, chart, size, layout)) : pageEstimate(days, chart, null, layout), privacyMode)}</AppText>}
        </>
      )}
      {offline && <AppText size="sm" weight="bold" color="warning">You're offline. An export needs the server, so connect and try again.</AppText>}
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
})
