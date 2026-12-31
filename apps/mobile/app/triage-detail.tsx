import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useLocalSearchParams } from "expo-router";
import type { FeedbackStatus, ITriageFeedback } from "@save-n-spend/types";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import Card from "@/components/data/Card";
import KindChip from "@/components/feedback/KindChip";
import ScreenStates, { ListSkeleton } from "@/components/states/ScreenStates";
import { AppText } from "@/components/ui/AppText";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Caps from "@/components/ui/Caps";
import FormError from "@/components/ui/FormError";
import Input from "@/components/ui/Input";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { splitIssues } from "@/lib/apiError";
import { screenLabel, statusLook } from "@/lib/feedback";
import { formatInstant } from "@/lib/format/date";
import { haptics } from "@/lib/haptics";
import { useOnlineGate } from "@/lib/onlineGate";
import { saveTriage, useTriageReport } from "@/lib/triageApi";
import { nextPatch } from "@/lib/triageExport";
import { useSession } from "@/store/session";
import { toast } from "@/store/toast";
import { APP_VERSION } from "@/store/whatsNew";
import { colors, spacing } from "@/theme";

const STATUSES: { key: FeedbackStatus; label: string }[] = [
  { key: "received", label: "Received" },
  { key: "looking", label: "Looking" },
  { key: "fixed", label: "Fixed" },
  { key: "wontDo", label: "Won't do" },
];

const Line = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.line}>
    <AppText size="xs" color="inkDim">{label}</AppText>
    <AppText size="xs" weight="bold" style={styles.lineValue} selectable>{value}</AppText>
  </View>
);

type Fields = "fixedIn" | "reply" | "ticket";

const TriageForm = ({ report }: { report: ITriageFeedback }) => {
  const [status, setStatus] = useState<FeedbackStatus>(report.status);
  const [fixedIn, setFixedIn] = useState(report.fixedIn ?? nextPatch(APP_VERSION));
  const [ticket, setTicket] = useState(report.ticket ? String(report.ticket) : "");
  const [reply, setReply] = useState(report.reply ?? "");
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Fields, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const gate = useOnlineGate("Save");

  useEffect(() => {
    setStatus(report.status);
    setFixedIn(report.fixedIn ?? nextPatch(APP_VERSION));
    setTicket(report.ticket ? String(report.ticket) : "");
    setReply(report.reply ?? "");
  }, [report]);

  const save = async () => {
    const t = ticket.trim().replace(/^SNS-/i, "");
    if (t && !/^\d+$/.test(t)) { setErrors({ ticket: "Ticket is a row number, like 301" }); return; }
    setSaving(true);
    setErrors({});
    setFormError(null);
    try {
      await saveTriage(report._id, {
        status,
        ...(status === "fixed" ? { fixedIn: fixedIn.trim() } : {}),
        reply: reply.trim() || null,
        ticket: t ? Number(t) : null,
      });
      toast.success(status === report.status && (reply.trim() || null) === report.reply ? "Saved" : "Saved. The reporter is told");
    }
    catch (err) {
      haptics.error();
      const { byField, rest } = splitIssues(err, { fixedIn: "fixedIn", reply: "reply", ticket: "ticket" } as const, "Couldn't save the report");
      setErrors(byField);
      setFormError(rest);
    }
    finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.group}>
      <Caps header>Answer</Caps>
      <SegmentedControl accessibilityLabel="Status" size="sm" segments={STATUSES} value={status} onChange={setStatus} />
      {status === "fixed" && (
        <Input label="Fixed in" value={fixedIn} onChangeText={(v) => { setFixedIn(v); setErrors((e) => ({ ...e, fixedIn: undefined })); }} error={errors.fixedIn} keyboardType="numbers-and-punctuation" autoCorrect={false} />
      )}
      <Input label="Ticket (SNS-)" value={ticket} onChangeText={(v) => { setTicket(v); setErrors((e) => ({ ...e, ticket: undefined })); }} error={errors.ticket} keyboardType="number-pad" placeholder="301" />
      <Input
        label={status === "wontDo" ? "Reply (needed for Won't do)" : "Reply"}
        value={reply}
        onChangeText={(v) => { setReply(v); setErrors((e) => ({ ...e, reply: undefined })); }}
        error={errors.reply}
        multiline
        maxLength={1050}
        textAlignVertical="top"
        style={styles.reply}
        placeholder="Optional. The reporter sees it in My reports."
      />
      <FormError message={formError} />
      <Button label={gate.label} icon={gate.icon} hint={gate.hint} loading={saving} disabled={!gate.allowed} onPress={() => void save()} />
    </View>
  );
};

const TriageDetail = ({ report }: { report: ITriageFeedback }) => {
  const look = statusLook(report);
  const c = report.context;
  const lines: [string, string | null | undefined][] = [
    ["Screen", screenLabel(report.screen)],
    ["Opened from", c.fromScreen],
    ["Device", [c.model, c.os].filter(Boolean).join(" · ") || null],
    ["App", c.appVersion ? (c.build ? `${c.appVersion} (${c.build})` : c.appVersion) : null],
    ["Time zone", c.timeZone ? (c.deviceTimeZone ? `${c.timeZone} · phone ${c.deviceTimeZone}` : c.timeZone) : null],
    ["Recent errors", c.recentRefs?.length ? c.recentRefs.map((r) => `Ref ${r}`).join(", ") : null],
    ["Settings", [c.privacyMode && "Privacy mode on", c.offline && "Was offline"].filter(Boolean).join(" · ") || null],
    ["Error", report.crashRef ? `Ref ${report.crashRef} (Diagnostics keeps it for 7 days)` : null],
    ["Follows up", report.followsUp ? "An earlier report from them" : null],
    ["Reference", report.ref],
  ];
  return (
    <>
      <Card style={styles.head}>
        <View style={styles.headRow}>
          <KindChip kind={report.kind} />
          <Badge size="sm" tone={look.tone} label={look.label} />
        </View>
        <AppText size="md" weight="black" selectable>{report.title}</AppText>
        <AppText size="xs" color="inkDim" selectable>
          {`Sent ${formatInstant(report.createdAt, "day")}${report.reporter ? ` by ${report.reporter.name} · ${report.reporter.email}` : ""}`}
        </AppText>
      </Card>
      <Card style={styles.sent}>
        {report.body ? <AppText size="sm" selectable>{report.body}</AppText> : <AppText size="sm" color="inkDim">No description.</AppText>}
        <View style={styles.lines}>
          {lines.filter(([, v]) => v).map(([label, value]) => <Line key={label} label={label} value={value!} />)}
        </View>
      </Card>
      <TriageForm report={report} />
    </>
  );
};

const TriageDetailView = () => {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const query = useTriageReport(id);
  const state = { ...query, hasData: query.data !== null, notFound: !id || query.errorStatus === 404 };
  return (
    <ScreenScaffold title="Report" back peek={false} states={state} scroll={false}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}>
        <ScreenStates state={state} thing="report" skeleton={<ListSkeleton rows={3} height={96} />}>
          {query.data && <TriageDetail report={query.data} />}
        </ScreenStates>
      </ScrollView>
    </ScreenScaffold>
  );
};

const styles = StyleSheet.create({
  content: { gap: spacing.lg, paddingBottom: spacing.xl },
  head: { gap: spacing.sm },
  headRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sent: { gap: spacing.md },
  lines: { gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.surface2, paddingTop: spacing.md },
  line: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md },
  lineValue: { flexShrink: 1, textAlign: "right" },
  group: { gap: spacing.md },
  reply: { minHeight: 100, maxHeight: 180 },
});

// As Triage: a deep link reaches this route for anyone, and it is only for accounts that triage.
const TriageDetailScreen = () => {
  const canTriage = useSession((s) => s.user?.canTriage === true);
  return canTriage ? <TriageDetailView /> : <Redirect href="/" />;
};

export default TriageDetailScreen;
