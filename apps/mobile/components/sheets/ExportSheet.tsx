import { forwardRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import ReportExportSheet, { type ExportDescriptor, type ExportSheetHandle } from "@/components/sheets/ReportExportSheet";
import Caps from "@/components/ui/Caps";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Toggle from "@/components/ui/Toggle";
import { AppText } from "@/components/ui/AppText";
import { RANGES, rangeNavLabel, type RangeKey } from "@/lib/dateRange";
import { relativePeriod } from "@/lib/format/period";
import { count } from "@/lib/format/count";
import { exportTransactions, type ExportFilters, type ExportFormat } from "@/lib/export";
import { exportInsightsWindow } from "@/lib/insightsExport";
import type { InsightsSummary } from "@save-n-spend/types";
import { spacing } from "@/theme";

type Props = {
  /** What is being exported. Transactions can be a spreadsheet or a document; insights is a
   *  document only — its value is the charts, which a spreadsheet can't hold. */
  kind?: "transactions" | "insights";
  /** The page's current range/offset — every opening starts on it. */
  defaultRange?: RangeKey;
  defaultOffset?: number;
  /** Insights: the summary on screen, reused for the window in view only when it was fetched
   *  live rather than read from the saved copy (gaps row 69). */
  insightsData?: InsightsSummary | null;
  insightsFromCache?: boolean;
  /** Transactions: Activity's filters and search, and how they read ("Expenses · Food"). The
   *  export keeps to them unless switched off (gaps row 72). */
  filters?: { params: ExportFilters; label: string } | null;
};

const DESCRIPTORS: Record<"transactions" | "insights", ExportDescriptor> = {
  transactions: { title: "Export transactions", blurb: "Pick a span and format — we'll build the file and open your share sheet.", formats: ["csv", "pdf"] },
  insights: { title: "Export insights", blurb: "Pick a span — we'll build the document and open your share sheet.", formats: ["pdf"] },
};

// The span inside a sentence: "this week" in lower case, but "September 2026" as written.
const periodPhrase = (range: RangeKey, offset: number): string =>
  relativePeriod(range, offset)?.toLowerCase() ?? rangeNavLabel(range, offset);

// Transactions or insights over a chosen span, on the shared export sheet.
const ExportSheet = forwardRef<ExportSheetHandle, Props>(({ kind = "transactions", defaultRange = "month", defaultOffset = 0, insightsData, insightsFromCache = false, filters = null }, ref) => {
  const insights = kind === "insights";
  const descriptor = DESCRIPTORS[kind];
  const [range, setRange] = useState<RangeKey>(defaultRange);
  // Carries the page's offset only while the picked range matches the page's — pick a
  // different span and it exports that span's current window.
  const [offset, setOffset] = useState(defaultOffset);
  const [format, setFormat] = useState<ExportFormat>(descriptor.formats[0]);
  const [filtered, setFiltered] = useState(true);
  const spans = insights ? RANGES.filter((r) => r.key !== "all") : RANGES;
  const applied = filters && filtered ? filters : undefined;

  const onOpen = () => {
    setRange(defaultRange);
    setOffset(defaultOffset);
    setFormat(descriptor.formats[0]);
    setFiltered(true);
  };

  const pickRange = (r: RangeKey) => {
    setRange(r);
    setOffset(r === defaultRange ? defaultOffset : 0);
  };

  const build = async () => {
    const what = periodPhrase(range, offset);
    if (insights) {
      const inView = range === defaultRange && offset === defaultOffset && !insightsFromCache ? insightsData : null;
      const res = await exportInsightsWindow(range as "day" | "week" | "month" | "year", offset, inView);
      return { ...res, done: `Insights for ${what} exported as PDF`, empty: `No transactions in ${what} to export.` };
    }
    const res = await exportTransactions(format, range, offset, applied);
    return {
      ...res,
      done: `${count(res.count, "transaction")} exported as ${format.toUpperCase()}`,
      empty: applied ? `Nothing matches the filter in ${what}.` : `No transactions in ${what} to export.`,
    };
  };

  return (
    <ReportExportSheet ref={ref} descriptor={descriptor} format={format} onFormat={setFormat} onOpen={onOpen} build={build}>
      <View style={styles.section}>
        <Caps>Time span</Caps>
        <SegmentedControl segments={spans} value={range} onChange={pickRange} accessibilityLabel="Time span" />
        <AppText size="xs" color="inkDim">{`Exporting ${periodPhrase(range, offset)}`}</AppText>
      </View>

      {filters && (
        <View style={styles.row}>
          <View style={styles.rowText}>
            <AppText size="sm" weight="bold">Only what's filtered</AppText>
            <AppText size="xs" color="inkDim">{filtered ? filters.label : `Every transaction in the span, not just ${filters.label}`}</AppText>
          </View>
          <Toggle label="Only what's filtered" value={filtered} onValueChange={setFiltered} />
        </View>
      )}
    </ReportExportSheet>
  );
});

ExportSheet.displayName = "ExportSheet";

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  rowText: { flex: 1, gap: 2 },
});

export default ExportSheet;
