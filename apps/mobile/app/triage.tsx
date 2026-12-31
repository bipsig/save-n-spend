import { useRef, useState } from "react";
import { ScrollView, Share, StyleSheet, View, useWindowDimensions } from "react-native";
import { Redirect, router } from "expo-router";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { ITriageFeedback, TriageFilter } from "@save-n-spend/types";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import { useScreenRefresh } from "@/components/shell/ScreenRefresh";
import Card from "@/components/data/Card";
import KindChip from "@/components/feedback/KindChip";
import AppSheet from "@/components/sheets/AppSheet";
import SheetHeader from "@/components/sheets/SheetHeader";
import EmptyState from "@/components/states/EmptyState";
import ScreenStates, { ListSkeleton } from "@/components/states/ScreenStates";
import { AppText } from "@/components/ui/AppText";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Chip from "@/components/ui/Chip";
import FormError from "@/components/ui/FormError";
import Icon from "@/components/ui/Icon";
import Input from "@/components/ui/Input";
import PressableScale from "@/components/ui/PressableScale";
import { errorText } from "@/lib/apiError";
import { statusLook } from "@/lib/feedback";
import { formatCalendar, formatInstant } from "@/lib/format/date";
import { useOnlineGate } from "@/lib/onlineGate";
import { stacksAction } from "@/lib/screenStates";
import { nextPatch, triageMarkdown } from "@/lib/triageExport";
import { fetchOpenReports, markFixed, useTriageList } from "@/lib/triageApi";
import { appZone, calendarToday } from "@/lib/zone";
import { useSession } from "@/store/session";
import { toast } from "@/store/toast";
import { APP_VERSION } from "@/store/whatsNew";
import { colors, spacing } from "@/theme";

const FILTERS: { key: TriageFilter; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "looking", label: "Looking at it" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
];

const Row = ({ report, first, selecting, selected, onPress }: { report: ITriageFeedback; first: boolean; selecting: boolean; selected: boolean; onPress: () => void }) => {
  const look = statusLook(report);
  const who = report.reporter?.name.split(" ")[0] ?? "Someone";
  const line = [who, formatInstant(report.createdAt, "day"), report.ticket ? `SNS-${report.ticket}` : null].filter(Boolean).join(" · ");
  // At the accessibility sizes the status badge beside the text took the row's width and broke the
  // title one letter per line (gaps row 333), so it goes under the title.
  const stacked = stacksAction(useWindowDimensions().fontScale);
  const badge = <Badge size="sm" tone={look.tone} label={look.label} />;
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.985}
      accessibilityLabel={`${report.title}. ${look.label}. ${line}${selecting ? (selected ? ". Selected" : ". Not selected") : ""}`}
    >
      <View style={[styles.row, !first && styles.divider]}>
        {selecting && <Icon name={selected ? "checkCircle" : "circle"} size={20} color={selected ? "primary" : "inkDim"} />}
        <View style={styles.text}>
          <AppText size="sm" weight="bold" numberOfLines={2}>{report.title}</AppText>
          {stacked && badge}
          <View style={styles.meta}>
            <KindChip kind={report.kind} />
            <AppText size="xs" color="inkDim" numberOfLines={1} style={styles.flex}>{line}</AppText>
          </View>
        </View>
        {!stacked && badge}
      </View>
    </PressableScale>
  );
};

const TriageList = () => {
  const [filter, setFilter] = useState<TriageFilter>("open");
  const query = useTriageList(filter);
  const state = { ...query, hasData: query.data !== null };
  const items = query.data?.items ?? [];
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [version, setVersion] = useState(nextPatch(APP_VERSION));
  const [marking, setMarking] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);
  const fixRef = useRef<BottomSheetModal>(null);
  const gate = useOnlineGate(`Mark ${picked.length} fixed`);
  const refreshControl = useScreenRefresh(query.refetch, query.refreshing);

  const copyOpen = async () => {
    try {
      const open = await fetchOpenReports();
      if (!open.items.length) { toast.info("No open reports to copy"); return; }
      await Share.share({ message: triageMarkdown(open.items, formatCalendar(calendarToday(appZone()), "dayYear"), open.total) });
    }
    catch (err) {
      toast.fromError(err, "Couldn't load the open reports");
    }
  };

  const toggleSelect = () => { setSelecting((s) => !s); setPicked([]); };
  const onRow = (r: ITriageFeedback) => {
    if (!selecting) return router.push({ pathname: "/triage-detail", params: { id: r._id } });
    setPicked((p) => (p.includes(r._id) ? p.filter((id) => id !== r._id) : [...p, r._id]));
  };

  const confirmFixed = async () => {
    setMarking(true);
    setMarkError(null);
    try {
      const { updated, skipped } = await markFixed(picked, version.trim());
      fixRef.current?.dismiss();
      setSelecting(false);
      setPicked([]);
      toast.success(`${updated} marked fixed in ${version.trim()}${skipped ? `, ${skipped} already answered` : ""}`);
    }
    catch (err) {
      setMarkError(errorText(err, "Couldn't mark them fixed"));
    }
    finally {
      setMarking(false);
    }
  };

  const openCount = query.data?.open;
  return (
    <ScreenScaffold
      title="Triage"
      back
      peek={false}
      states={state}
      // Its own scroll, so the bulk button can sit under the list rather than after it (gaps row 273).
      scroll={false}
      actions={[
        { kind: "edit", label: selecting ? "Stop selecting" : "Select reports to mark fixed", onPress: toggleSelect, selected: selecting },
        { kind: "export", label: "Copy open reports", onPress: () => void copyOpen() },
      ]}
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow} contentContainerStyle={styles.chips}>
        {FILTERS.map((f) => (
          <Chip
            key={f.key}
            label={f.key === "open" && openCount !== undefined ? `Open · ${openCount}` : f.label}
            selected={filter === f.key}
            onPress={() => { setFilter(f.key); setPicked([]); }}
          />
        ))}
      </ScrollView>

      <ScrollView style={styles.flex} contentContainerStyle={styles.list} refreshControl={refreshControl} showsVerticalScrollIndicator={false}>
      <ScreenStates state={state} skeleton={<ListSkeleton rows={4} height={64} />}>
        {items.length === 0 ? (
          <EmptyState icon="inbox" title="Nothing here" subtitle={filter === "open" ? "Every report has an answer." : "No reports with this status."} />
        ) : (
          <Card padded={false}>
            {items.map((r, i) => (
              <Row key={r._id} report={r} first={i === 0} selecting={selecting} selected={picked.includes(r._id)} onPress={() => onRow(r)} />
            ))}
          </Card>
        )}
      </ScreenStates>
      </ScrollView>

      {selecting && (
        <View style={styles.footer}>
          <Button
            label={picked.length ? `Mark ${picked.length} fixed` : "Pick the reports a release fixed"}
            disabled={!picked.length}
            onPress={() => fixRef.current?.present()}
            // Pinned over the list: at the largest sizes it would otherwise take half the screen.
            maxFontSizeMultiplier={1.4}
          />
        </View>
      )}

      <AppSheet
        ref={fixRef}
        footer={
          <Button
            label={`${gate.label} in ${version.trim() || "…"}`}
            icon={gate.icon}
            hint={gate.hint}
            loading={marking}
            disabled={!gate.allowed || !/^\d+\.\d+\.\d+$/.test(version.trim())}
            onPress={() => void confirmFixed()}
          />
        }
      >
        <View style={styles.sheet}>
          <SheetHeader title="Mark fixed" subtitle="Each reporter gets a notice that it's fixed in this version. Reports already answered are left alone." />
          <Input label="Fixed in" value={version} onChangeText={setVersion} keyboardType="numbers-and-punctuation" autoCorrect={false} />
          <FormError message={markError} />
        </View>
      </AppSheet>
    </ScreenScaffold>
  );
};

const styles = StyleSheet.create({
  chipRow: { flexGrow: 0 },
  chips: { gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 13, paddingHorizontal: 14 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  text: { flex: 1, gap: 6 },
  meta: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  flex: { flex: 1 },
  sheet: { gap: spacing.md, paddingBottom: spacing.lg },
  list: { flexGrow: 1, gap: spacing.lg, paddingBottom: spacing.xl },
  footer: { paddingBottom: spacing.sm },
});

// A deep link reaches this route for anyone; it is only for accounts that triage (gaps row 274).
const TriageScreen = () => {
  const canTriage = useSession((s) => s.user?.canTriage === true);
  return canTriage ? <TriageList /> : <Redirect href="/" />;
};

export default TriageScreen;
