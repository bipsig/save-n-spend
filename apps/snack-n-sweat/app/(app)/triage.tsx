import { useRef, useState } from "react";
import { ScrollView, Share, StyleSheet, View } from "react-native";
import { Redirect, router } from "expo-router";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { TriageFilter, TriageReport } from "@/lib/api/contract";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import StatusStrip from "@/components/shell/StatusStrip";
import Card from "@/components/data/Card";
import KindChip from "@/components/feedback/KindChip";
import AppSheet from "@/components/sheets/AppSheet";
import { AppText } from "@/components/ui/AppText";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Chip from "@/components/ui/Chip";
import EmptyState from "@/components/ui/EmptyState";
import FormError from "@/components/ui/FormError";
import Icon from "@/components/ui/Icon";
import Input from "@/components/ui/Input";
import PressableScale from "@/components/ui/PressableScale";
import { APP_VERSION } from "@/lib/api/base";
import { messageOf } from "@/lib/api/error";
import { statusLook } from "@/lib/feedback";
import { phoneZone } from "@/lib/signUp";
import { nextPatch, reporterLine, triageMarkdown } from "@/lib/triageExport";
import { fetchOpenReports, markFixed, useTriageList } from "@/lib/triageApi";
import { todayIn } from "@/lib/days";
import { useConnectivity } from "@/store/connectivity";
import { useSession } from "@/store/session";
import { toast } from "@/store/toast";
import { colors, spacing } from "@/theme";

// Triage (SNW-49), Save n Spend's app/triage.tsx (mockup triage.html). Only for accounts on
// SNW_TRIAGE_USER_IDS; More shows the row only when GET /me says canTriage. Report text is plain
// text here, never Markdown or links.

const FILTERS: { key: TriageFilter; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "looking", label: "Looking at it" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
];

const Row = ({ report, first, selecting, selected, zone, onPress }: { report: TriageReport; first: boolean; selecting: boolean; selected: boolean; zone: string; onPress: () => void }) => {
  const look = statusLook(report);
  const line = reporterLine(report, zone);
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.985}
      accessibilityLabel={`${report.title}. ${look.label}. ${line}${report.ticket ? `. SNW-${report.ticket}` : ""}${selecting ? (selected ? ". Selected" : ". Not selected") : ""}`}
    >
      <View style={[styles.row, !first && styles.divider]}>
        {selecting && <Icon name={selected ? "checkCircle" : "circle"} size={20} color={selected ? "primary" : "inkDim"} />}
        <View style={styles.text}>
          <View style={styles.meta}>
            <KindChip kind={report.kind} />
            {report.ticket ? <AppText size="xs" weight="bold" color="inkDim">{`SNW-${report.ticket}`}</AppText> : null}
          </View>
          <AppText size="sm" weight="bold" numberOfLines={2}>{report.title}</AppText>
          <AppText size="xs" color="inkDim" numberOfLines={1}>{line}</AppText>
        </View>
        <Badge size="sm" tone={look.tone} label={look.label} style={styles.badge} />
      </View>
    </PressableScale>
  );
};

const TriageList = () => {
  const [filter, setFilter] = useState<TriageFilter>("open");
  const query = useTriageList(filter);
  const zone = useSession((s) => s.user?.timeZone ?? phoneZone());
  const offline = useConnectivity((s) => s.offline || s.paused);
  const items = query.data?.items ?? [];
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [version, setVersion] = useState(nextPatch(APP_VERSION));
  const [marking, setMarking] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);
  const fixRef = useRef<BottomSheetModal>(null);

  const copyOpen = async () => {
    try {
      const open = await fetchOpenReports();
      if (!open.items.length) { toast.info("No open reports to copy"); return; }
      await Share.share({ message: triageMarkdown(open.items, todayIn(zone), open.total) });
    }
    catch (err) {
      toast.fromError(err, "Couldn't load the open reports");
    }
  };

  const toggleSelect = () => { setSelecting((s) => !s); setPicked([]); };
  const onRow = (r: TriageReport) => {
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
      setMarkError(messageOf(err));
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
      strip={<StatusStrip fromCache={query.fromCache} />}
      onRefresh={query.refetch}
      footer={selecting ? (
        <Button
          label={picked.length ? `Mark ${picked.length} fixed` : "Pick the reports a release fixed"}
          disabled={!picked.length}
          onPress={() => fixRef.current?.present()}
        />
      ) : undefined}
      actions={[
        { kind: "copy", label: "Copy open reports", onPress: () => void copyOpen() },
        { kind: "edit", label: selecting ? "Stop selecting" : "Select reports to mark fixed", onPress: toggleSelect, selected: selecting },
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

      {query.loading && !query.data ? null : query.error && !query.data ? (
        <EmptyState icon="alert" title="Couldn't load the reports" subtitle={query.error} actionLabel="Try again" onAction={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon="inbox" title="Nothing here" subtitle={filter === "open" ? "Every report has an answer." : "No reports with this status."} />
      ) : (
        <>
          <Card padded={false}>
            {items.map((r, i) => (
              <Row key={r._id} report={r} first={i === 0} selecting={selecting} selected={picked.includes(r._id)} zone={zone} onPress={() => onRow(r)} />
            ))}
          </Card>
          <AppText size="xs" color="inkDim">
            {filter === "open" || filter === "looking" ? "Oldest open first. " : "Newest first. "}
            The copy button puts the open reports on the share sheet as Markdown, each fenced, for the audit hand-off.
          </AppText>
        </>
      )}
      <AppSheet
        ref={fixRef}
        footer={
          <Button
            label={offline ? "Needs a connection" : `Mark ${picked.length} fixed in ${version.trim() || "…"}`}
            loading={marking}
            disabled={offline || !/^\d+\.\d+\.\d+$/.test(version.trim())}
            onPress={() => void confirmFixed()}
          />
        }
      >
        <View style={styles.sheet}>
          <AppText size="lg" weight="black">Mark fixed</AppText>
          <AppText size="sm" color="inkDim">
            Each report shows as fixed in this version under the reporter&apos;s My reports. Reports already answered are left alone.
          </AppText>
          <Input label="Fixed in" value={version} onChangeText={setVersion} keyboardType="numbers-and-punctuation" autoCorrect={false} />
          <FormError message={markError} />
        </View>
      </AppSheet>
    </ScreenScaffold>
  );
};

// A deep link reaches this route for anyone; like More's row, it is only for canTriage.
export default function Triage() {
  const canTriage = useSession((s) => s.canTriage);
  return canTriage ? <TriageList /> : <Redirect href="/" />;
}

const styles = StyleSheet.create({
  chipRow: { flexGrow: 0 },
  chips: { gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 13, paddingHorizontal: 14 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  text: { flex: 1, gap: 4 },
  badge: { alignSelf: "center" },
  meta: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  sheet: { gap: spacing.md, paddingBottom: spacing.lg },
});
