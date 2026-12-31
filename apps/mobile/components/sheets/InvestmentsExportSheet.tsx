import { forwardRef, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { InvestmentReport } from "@save-n-spend/types";
import ReportExportSheet, { type ExportSheetHandle } from "@/components/sheets/ReportExportSheet";
import Caps from "@/components/ui/Caps";
import Chip from "@/components/ui/Chip";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Toggle from "@/components/ui/Toggle";
import { AppText } from "@/components/ui/AppText";
import type { ExportFormat } from "@/lib/export";
import { exportInvestments, fetchInvestmentReport } from "@/lib/investmentsExport";
import {
  PRESETS, SECTIONS, availableFys, estimatePages, fyLabel, holdingPageRows, ledgerInPeriod, matchPreset,
  periodBounds, periodLabel, presetSections, type Period, type PresetKey, type SectionKey,
} from "@/lib/investmentsReportMath";
import { appZone, monthKeyOf } from "@/lib/zone";
import { formatCalendar } from "@/lib/format/date";
import { count } from "@/lib/format/count";
import { colors, spacing } from "@/theme";
import { errorText } from "@/lib/apiError";

export type InvestmentsExportHandle = ExportSheetHandle;

type Props = {
  /** A holding's id when opened from its own page; null for the whole portfolio. */
  holdingId?: string | null;
};

const monthOf = (iso: string) => monthKeyOf(new Date(iso), appZone());

const DESCRIPTOR = {
  title: "Export investments",
  blurb: "Build a statement as a PDF, or the ledger as a spreadsheet.",
  formats: ["pdf", "csv"] as ExportFormat[],
};

const InvestmentsExportSheet = forwardRef<InvestmentsExportHandle, Props>(({ holdingId = null }, ref) => {
  const scope = holdingId ? "holding" : "all";

  const [report, setReport] = useState<InvestmentReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>({ kind: "all" });
  const [format, setFormat] = useState<ExportFormat>(DESCRIPTOR.formats[0]);
  const [sections, setSections] = useState<SectionKey[]>(() => presetSections("full", scope));

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setReport(await fetchInvestmentReport());
    }
    catch (err) {
      setLoadError(errorText(err, "Couldn't load your investments."));
    }
    finally {
      setLoading(false);
    }
  };

  // Every opening starts from the full statement over all time, on fresh figures.
  const onOpen = () => {
    setPeriod({ kind: "all" });
    setFormat(DESCRIPTOR.formats[0]);
    setSections(presetSections("full", scope));
    void load();
  };

  const holding = holdingId && report ? report.trend.holdings.find((h) => h.id === holdingId) ?? null : null;
  const series = holding ?? report?.trend ?? null;
  const months = useMemo(() => (series ? series.points.map((p) => p.month) : []), [series]);
  const bounds = periodBounds(period, months);
  const fys = months.length ? availableFys(months[0], months[months.length - 1]) : [];

  const ledgerRows = useMemo(() => {
    if (!report || !bounds) return 0;
    return ledgerInPeriod(report.ledger.filter((e) => !holdingId || e.holdingId === holdingId), bounds, monthOf).length;
  }, [report, bounds, holdingId]);

  const preset = matchPreset(sections, scope);
  const holdingRows = useMemo(
    () => (report && !holding ? report.trend.holdings.map((t) => holdingPageRows(t, period, monthOf)) : []),
    [report, holding, period],
  );
  const pages = estimatePages(sections, holdingRows, ledgerRows);
  const total = SECTIONS[scope].reduce((n, g) => n + g.items.length, 0);

  const flip = (key: SectionKey, on: boolean) =>
    setSections((cur) => (on ? [...cur, key] : cur.filter((k) => k !== key)));

  const dates = bounds
    ? `${formatCalendar(bounds.from, "month")} – ${formatCalendar(bounds.to, "month")} · ${count(months.filter((m) => m >= bounds.from && m <= bounds.to).length, "month")} of history`
    : null;
  const emptyPeriod = !!report && months.length > 0 && !bounds;
  const noHoldings = !!report && months.length === 0;
  const csv = format === "csv";
  const nothing = !csv && sections.length === 0;

  const blocked = loading ? "Loading…"
    : loadError ? "Couldn't load"
      : !report ? "Loading…"
        : noHoldings ? "No investments yet"
          : emptyPeriod ? `Nothing in ${periodLabel(period, null)}`
            : nothing ? "Pick at least one section"
              : null;

  const build = async () => {
    const res = await exportInvestments(report!, { holdingId, period, sections: csv ? ["ledger"] : sections, format });
    const what = holding ? holding.name : csv ? "Investments ledger" : "Investments statement";
    return { ...res, done: `${what} ready to share as ${format.toUpperCase()}`, empty: "There's nothing to export for that choice — try a wider period." };
  };

  const chips: { key: string; label: string; period: Period }[] = [
    { key: "6m", label: "6M", period: { kind: "6m" } },
    { key: "1y", label: "1Y", period: { kind: "1y" } },
    { key: "all", label: "All time", period: { kind: "all" } },
    ...fys.map((y) => ({ key: `fy${y}`, label: fyLabel(y), period: { kind: "fy", start: y } as Period })),
  ];
  const isOn = (p: Period) => p.kind === period.kind && (p.kind !== "fy" || (period.kind === "fy" && p.start === period.start));

  return (
    <ReportExportSheet
      ref={ref}
      descriptor={holding ? { ...DESCRIPTOR, title: `Export ${holding.name}` } : DESCRIPTOR}
      format={format}
      onFormat={setFormat}
      onOpen={onOpen}
      build={build}
      blocked={blocked}
      loading={loading}
      note={csv ? null : `${sections.length} of ${count(total, "section")} · about ${count(pages, "page")}`}
      scrollable
      after={csv ? (
        <View style={styles.section}>
          <Caps>Contents</Caps>
          <AppText size="sm" color="inkDim">
            Ledger · every contribution, redemption and value update as a row. A spreadsheet can't hold charts — choose PDF for those.
          </AppText>
        </View>
      ) : (
        <>
          <View style={styles.section}>
            <Caps>Start from</Caps>
            <SegmentedControl
              segments={[...PRESETS, ...(preset === null ? [{ key: "custom" as const, label: "Custom" }] : [])]}
              value={(preset ?? "custom") as PresetKey | "custom"}
              onChange={(k) => { if (k !== "custom") setSections(presetSections(k, scope)); }}
            />
          </View>
          {SECTIONS[scope].map((group) => (
            <View key={group.group} style={styles.section}>
              <Caps>{group.group}</Caps>
              {group.items.map((item) => (
                <View key={item.key} style={styles.row}>
                  <View style={styles.rowText}>
                    <AppText size="sm" weight="bold">{item.label}</AppText>
                    <AppText size="xs" color="inkDim">{item.sub}</AppText>
                  </View>
                  <Toggle label={item.label} value={sections.includes(item.key)} onValueChange={(on) => flip(item.key, on)} />
                </View>
              ))}
            </View>
          ))}
        </>
      )}
    >
      {loadError && <AppText size="sm" color="danger">{loadError}</AppText>}

      <View style={styles.section}>
        <Caps>Scope</Caps>
        <View style={styles.chips}>
          <Chip label={holding ? holding.name : report ? `All holdings · ${report.trend.holdings.length}` : "All holdings"} selected />
        </View>
      </View>

      <View style={styles.section}>
        <Caps>Period</Caps>
        <View style={styles.chips}>
          {chips.map((c) => (
            <Chip key={c.key} label={c.label} selected={isOn(c.period)} onPress={() => setPeriod(c.period)} />
          ))}
        </View>
        {dates && <AppText size="xs" color="inkDim">{dates}</AppText>}
        {emptyPeriod && <AppText size="xs" color="warning">{`Your history starts ${formatCalendar(months[0], "month")}.`}</AppText>}
      </View>
    </ReportExportSheet>
  );
});

InvestmentsExportSheet.displayName = "InvestmentsExportSheet";

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.lineSoft },
  rowText: { flex: 1, gap: 2 },
});

export default InvestmentsExportSheet;
