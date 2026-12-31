import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import type { IFeedback } from "@save-n-spend/types";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import Card from "@/components/data/Card";
import KindChip from "@/components/feedback/KindChip";
import EmptyState from "@/components/states/EmptyState";
import ScreenStates, { ListSkeleton } from "@/components/states/ScreenStates";
import { AppText } from "@/components/ui/AppText";
import Badge from "@/components/ui/Badge";
import Caps from "@/components/ui/Caps";
import PressableScale from "@/components/ui/PressableScale";
import { screenTitles } from "@/data/menu";
import { groupReports, isUnseen, statusLook, type SeenMap } from "@/lib/feedback";
import { useFeedbackSeen, useMyReports } from "@/lib/feedbackApi";
import { formatInstant } from "@/lib/format/date";
import { colors, spacing } from "@/theme";

const sentLine = (r: IFeedback): string => {
  const day = formatInstant(r.createdAt, "relativeDay");
  return `Sent ${day}${r.reply ? " · 1 reply" : ""}`;
};

const ReportRow = ({ report, first, seen }: { report: IFeedback; first: boolean; seen: SeenMap }) => {
  const look = statusLook(report);
  const unseen = isUnseen(report, seen);
  return (
    <PressableScale
      onPress={() => router.push({ pathname: "/report-detail", params: { id: report._id } })}
      scaleTo={0.985}
      accessibilityLabel={`${report.title}. ${look.label}. ${sentLine(report)}${unseen ? ". New" : ""}`}
    >
      <View style={[styles.row, !first && styles.divider]}>
        <View style={[styles.dot, unseen && styles.dotOn]} />
        <View style={styles.text}>
          <AppText size="sm" weight="bold" numberOfLines={2}>{report.title}</AppText>
          <View style={styles.meta}>
            <KindChip kind={report.kind} />
            <AppText size="xs" color="inkDim" numberOfLines={1} style={styles.flex}>{sentLine(report)}</AppText>
          </View>
        </View>
        <Badge size="sm" tone={look.tone} label={look.label} />
      </View>
    </PressableScale>
  );
};

// `more`: pages still to load, which may hold more of either group, so the count is a floor
// (gaps row 262).
const Group = ({ label, reports, seen, more }: { label: string; reports: IFeedback[]; seen: SeenMap; more: boolean }) =>
  reports.length ? (
    <View style={styles.group}>
      <Caps header>{`${label} · ${reports.length}${more ? "+" : ""}`}</Caps>
      <Card padded={false}>
        {reports.map((r, i) => <ReportRow key={r._id} report={r} first={i === 0} seen={seen} />)}
      </Card>
    </View>
  ) : null;

const MyReportsScreen = () => {
  const reports = useMyReports();
  const seen = useFeedbackSeen();
  const state = { ...reports, hasData: reports.data !== null };
  const { open, closed } = groupReports(reports.items);
  const openForm = () => router.push({ pathname: "/feedback", params: { from: "/my-reports" } });

  return (
    <ScreenScaffold
      title={screenTitles.myReports}
      back
      peek={false}
      actions={[{ kind: "new", label: screenTitles.feedback, onPress: openForm }]}
      states={state}
      onEndReached={() => { if (reports.hasMore && !reports.loadingMore) reports.loadMore(); }}
    >
      <ScreenStates state={state} skeleton={<ListSkeleton rows={4} height={64} />}>
        {reports.items.length === 0 ? (
          <EmptyState
            icon="inbox"
            title="No reports yet"
            subtitle="Anything broken or missing? Tell us and it'll show up here with what happened to it."
            actionLabel={screenTitles.feedback}
            onAction={openForm}
          />
        ) : (
          <>
            <Group label="Open" reports={open} seen={seen} more={reports.hasMore} />
            <Group label="Closed" reports={closed} seen={seen} more={reports.hasMore} />
          </>
        )}
      </ScreenStates>
    </ScreenScaffold>
  );
};

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, paddingVertical: 13, paddingLeft: 10, paddingRight: 14 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 7 },
  dotOn: { backgroundColor: colors.seriesViolet },
  text: { flex: 1, gap: 6 },
  meta: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  flex: { flex: 1 },
});

export default MyReportsScreen;
