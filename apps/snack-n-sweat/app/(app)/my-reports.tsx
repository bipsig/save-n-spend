import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import type { Report } from "@/lib/api/contract";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import StatusStrip from "@/components/shell/StatusStrip";
import Card from "@/components/data/Card";
import KindChip from "@/components/feedback/KindChip";
import { AppText } from "@/components/ui/AppText";
import Badge from "@/components/ui/Badge";
import Caps from "@/components/ui/Caps";
import EmptyState from "@/components/ui/EmptyState";
import PressableScale from "@/components/ui/PressableScale";
import { groupReports, isUnseen, shortDay, statusLook, type SeenMap } from "@/lib/feedback";
import { useFeedbackSeen, useMyReports } from "@/lib/feedbackApi";
import { phoneZone } from "@/lib/signUp";
import { useSession } from "@/store/session";
import { colors, spacing } from "@/theme";

// My reports (SNW-49), Save n Spend's app/my-reports.tsx: Open, then Closed, newest first. The
// dot marks a report whose status or reply changed since it was last opened (kept on the phone).

const ReportRow = ({ report, first, seen, zone }: { report: Report; first: boolean; seen: SeenMap; zone: string }) => {
  const look = statusLook(report);
  const unseen = isUnseen(report, seen);
  const sentLine = `Sent ${shortDay(report.createdAt, zone)}${report.reply ? " · 1 reply" : ""}`;
  return (
    <PressableScale
      onPress={() => router.push({ pathname: "/report-detail", params: { id: report._id } })}
      scaleTo={0.985}
      accessibilityLabel={`${report.title}. ${look.label}. ${sentLine}${unseen ? ". New" : ""}`}
    >
      <View style={[styles.row, !first && styles.divider]}>
        <View style={[styles.dot, unseen && styles.dotOn]} />
        <View style={styles.text}>
          <KindChip kind={report.kind} />
          <AppText size="sm" weight="bold" numberOfLines={2}>{report.title}</AppText>
          <AppText size="xs" color="inkDim" numberOfLines={1}>{sentLine}</AppText>
        </View>
        <Badge size="sm" tone={look.tone} label={look.label} style={styles.badge} />
      </View>
    </PressableScale>
  );
};

const Group = ({ label, reports, seen, zone }: { label: string; reports: Report[]; seen: SeenMap; zone: string }) =>
  reports.length ? (
    <View style={styles.group}>
      <Caps header>{label}</Caps>
      <Card padded={false}>
        {reports.map((r, i) => <ReportRow key={r._id} report={r} first={i === 0} seen={seen} zone={zone} />)}
      </Card>
    </View>
  ) : null;

export default function MyReports() {
  const reports = useMyReports();
  const seen = useFeedbackSeen();
  const zone = useSession((s) => s.user?.timeZone ?? phoneZone());
  const items = reports.data?.items ?? [];
  const { open, closed } = groupReports(items);
  const openForm = () => router.push({ pathname: "/feedback", params: { from: "/my-reports" } });

  return (
    <ScreenScaffold
      title="My reports"
      back
      peek={false}
      actions={[{ kind: "new", label: "Report a problem", onPress: openForm }]}
      strip={<StatusStrip fromCache={reports.fromCache} />}
      onRefresh={reports.refetch}
    >
      {reports.loading && !reports.data ? null : reports.error && !reports.data ? (
        <EmptyState icon="alert" title="Couldn't load your reports" subtitle={reports.error} actionLabel="Try again" onAction={() => void reports.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon="inbox"
          title="No reports yet"
          subtitle="Anything broken or missing? Tell us and it'll show here with what happened to it."
          actionLabel="Report a problem"
          onAction={openForm}
        />
      ) : (
        <>
          <Group label="Open" reports={open} seen={seen} zone={zone} />
          <Group label="Closed" reports={closed} seen={seen} zone={zone} />
        </>
      )}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 13, paddingLeft: 8, paddingRight: 14 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  dot: { width: 7, height: 7, borderRadius: 4 },
  dotOn: { backgroundColor: colors.primary },
  text: { flex: 1, gap: 4 },
  badge: { alignSelf: "center" },
});
