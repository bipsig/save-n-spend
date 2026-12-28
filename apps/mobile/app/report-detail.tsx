import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { IFeedback } from "@save-n-spend/types";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import Card from "@/components/data/Card";
import KindChip from "@/components/feedback/KindChip";
import ScreenStates, { ListSkeleton } from "@/components/states/ScreenStates";
import { AppText } from "@/components/ui/AppText";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Caps from "@/components/ui/Caps";
import { changeStamp, followUpTitle, screenLabel, statusLook } from "@/lib/feedback";
import { useReport } from "@/lib/feedbackApi";
import { formatInstant } from "@/lib/format/date";
import { useFeedbackStore } from "@/store/feedback";
import { colors, radius, spacing, withAlpha } from "@/theme";

const statusLine = (r: IFeedback): string => {
  const parts = [`Sent ${formatInstant(r.createdAt, "day")}`];
  if (r.statusChangedAt && r.status !== "received") {
    const what = r.status === "fixed" ? (r.kind === "idea" ? "Added" : "Fixed") : r.status === "wontDo" ? "Answered" : "Picked up";
    parts.push(`${what} ${formatInstant(r.statusChangedAt, "day")}`);
  }
  if (r.status === "fixed") parts.push("update from What's new");
  return parts.join(" · ");
};

const Line = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.line}>
    <AppText size="xs" color="inkDim">{label}</AppText>
    <AppText size="xs" weight="bold" style={styles.lineValue}>{value}</AppText>
  </View>
);

const ReportDetail = ({ report }: { report: IFeedback }) => {
  const look = statusLook(report);
  const markSeen = useFeedbackStore((s) => s.markSeen);
  const stamp = changeStamp(report);
  useEffect(() => { if (stamp) markSeen(report._id, stamp); }, [report._id, stamp, markSeen]);

  const c = report.context;
  const device = [c.model, c.os].filter(Boolean).join(" · ");
  const app = c.appVersion ? (c.build ? `${c.appVersion} (${c.build})` : c.appVersion) : null;
  const screen = screenLabel(report.screen);

  return (
    <>
      <Card style={styles.head}>
        <View style={styles.headRow}>
          <KindChip kind={report.kind} />
          <Badge size="sm" tone={look.tone} label={look.label} />
        </View>
        <AppText size="md" weight="black">{report.title}</AppText>
        <AppText size="xs" color="inkDim">{statusLine(report)}</AppText>
      </Card>

      {report.reply && (
        <View style={styles.reply}>
          <Caps color="seriesViolet">{`Reply${report.repliedAt ? ` · ${formatInstant(report.repliedAt, "day")}` : ""}`}</Caps>
          <AppText size="sm">{report.reply}</AppText>
        </View>
      )}

      <View style={styles.group}>
        <Caps header>What you sent</Caps>
        <Card style={styles.sentCard}>
          {report.body ? <AppText size="sm">{report.body}</AppText> : null}
          <View style={[styles.lines, report.body ? styles.linesDivider : null]}>
            {screen && <Line label="Screen" value={screen} />}
            {device && <Line label="Device" value={device} />}
            {app && <Line label="App" value={app} />}
            {c.timeZone && <Line label="Time zone" value={c.deviceTimeZone ? `${c.timeZone} · phone ${c.deviceTimeZone}` : c.timeZone} />}
            {report.crashRef && <Line label="Error" value={`Ref ${report.crashRef}`} />}
            <Line label="Reference" value={report.ref} />
          </View>
        </Card>
      </View>

      <Button
        label="Add more to this"
        icon="add"
        variant="secondary"
        onPress={() => router.push({
          pathname: "/feedback",
          params: { kind: report.kind, followsUp: report._id, title: followUpTitle(report.title), ...(report.screen ? { screen: report.screen } : {}) },
        })}
      />
    </>
  );
};

const ReportDetailScreen = () => {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const query = useReport(id);
  const state = { ...query, hasData: query.data !== null, notFound: !id || query.errorStatus === 404 };

  return (
    <ScreenScaffold title="Report" back peek={false} states={state}>
      <ScreenStates state={state} thing="report" skeleton={<ListSkeleton rows={3} height={96} />}>
        {query.data && <ReportDetail report={query.data} />}
      </ScreenStates>
    </ScreenScaffold>
  );
};

const styles = StyleSheet.create({
  head: { gap: spacing.sm },
  headRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  reply: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: withAlpha(colors.seriesViolet, 0.35),
    backgroundColor: withAlpha(colors.seriesViolet, 0.12),
  },
  group: { gap: spacing.sm },
  sentCard: { gap: spacing.md },
  lines: { gap: spacing.sm },
  linesDivider: { borderTopWidth: 1, borderTopColor: colors.surface2, paddingTop: spacing.md },
  line: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md },
  lineValue: { flexShrink: 1, textAlign: "right" },
});

export default ReportDetailScreen;
