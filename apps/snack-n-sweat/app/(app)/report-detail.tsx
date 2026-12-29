import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { Report } from "@/lib/api/contract";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import StatusStrip from "@/components/shell/StatusStrip";
import Card from "@/components/data/Card";
import KindChip from "@/components/feedback/KindChip";
import { AppText } from "@/components/ui/AppText";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Caps from "@/components/ui/Caps";
import EmptyState from "@/components/ui/EmptyState";
import { changeStamp, followUpTitle, screenLabel, shortDay, statusLook } from "@/lib/feedback";
import { useReport } from "@/lib/feedbackApi";
import { phoneZone } from "@/lib/signUp";
import { useFeedbackStore } from "@/store/feedback";
import { useSession } from "@/store/session";
import { colors, radius, spacing, withAlpha } from "@/theme";

// A report's detail (SNW-49), Save n Spend's app/report-detail.tsx (mockup my-reports.html,
// second phone). Opening it marks its change seen, which clears My reports' dot.

const statusLine = (r: Report, zone: string): string => {
  const parts = [`Sent ${shortDay(r.createdAt, zone)}`];
  if (r.status === "fixed") return [statusLook(r).label, "update from What's new"].join(" · ");
  if (r.statusChangedAt && r.status !== "received") {
    const what = r.status === "wontDo" ? "Answered" : "Picked up";
    parts.push(`${what} ${shortDay(r.statusChangedAt, zone)}`);
  }
  return parts.join(" · ");
};

const ReportDetail = ({ report, zone }: { report: Report; zone: string }) => {
  const look = statusLook(report);
  const markSeen = useFeedbackStore((s) => s.markSeen);
  const stamp = changeStamp(report);
  useEffect(() => { if (stamp) markSeen(report._id, stamp); }, [report._id, stamp, markSeen]);

  const c = report.context;
  const app = c.appVersion ? (c.build ? `${c.appVersion} (${c.build})` : c.appVersion) : null;
  const sentWith = [screenLabel(report.screen), c.model, app, c.timeZone].filter(Boolean).join(" · ");

  return (
    <>
      <View style={styles.head}>
        <View style={styles.headRow}>
          <KindChip kind={report.kind} />
          <Badge size="sm" tone={look.tone} label={look.label} />
        </View>
        <AppText size="sm" color="inkDim">{statusLine(report, zone)}</AppText>
      </View>

      {report.reply && (
        <View style={styles.reply}>
          <Caps color="violet">{`Reply${report.repliedAt ? ` · ${shortDay(report.repliedAt, zone)}` : ""}`}</Caps>
          <AppText size="sm">{report.reply}</AppText>
        </View>
      )}

      <View style={styles.group}>
        <Caps header>What you sent</Caps>
        <Card style={styles.sentCard}>
          <AppText size="md" weight="black">{report.title}</AppText>
          {report.body ? <AppText size="sm" color="inkSecondary">{report.body}</AppText> : null}
          {sentWith ? <AppText size="xs" color="inkDim">{sentWith}</AppText> : null}
          {report.crashRef ? <AppText size="xs" color="inkDim">Error Ref {report.crashRef}</AppText> : null}
        </Card>
      </View>

      <AppText size="xs" color="inkDim">{`Ref ${report.ref} · Sent ${shortDay(report.createdAt, zone)}`}</AppText>

      <Button
        label="Add more to this"
        variant="secondary"
        onPress={() => router.push({
          pathname: "/feedback",
          params: { kind: report.kind, followsUp: report._id, title: followUpTitle(report.title), ...(report.screen ? { about: report.screen } : {}) },
        })}
      />
    </>
  );
};

export default function ReportDetailScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const query = useReport(id);
  const zone = useSession((s) => s.user?.timeZone ?? phoneZone());
  return (
    <ScreenScaffold title="Report" back peek={false} strip={<StatusStrip fromCache={query.fromCache} />} onRefresh={query.refetch}>
      {query.data ? <ReportDetail report={query.data} zone={zone} />
        : query.error ? <EmptyState icon="alert" title="Couldn't load the report" subtitle={query.error} actionLabel="Try again" onAction={() => void query.refetch()} />
          : null}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  head: { gap: spacing.sm },
  headRow: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  reply: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: withAlpha(colors.violet, 0.35),
    backgroundColor: withAlpha(colors.violet, 0.12),
  },
  group: { gap: spacing.sm },
  sentCard: { gap: spacing.sm },
});
