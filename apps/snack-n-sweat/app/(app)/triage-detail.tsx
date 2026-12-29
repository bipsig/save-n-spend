import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useLocalSearchParams } from "expo-router";
import type { FeedbackStatus, TriageReport } from "@/lib/api/contract";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import Card from "@/components/data/Card";
import KindChip from "@/components/feedback/KindChip";
import { AppText } from "@/components/ui/AppText";
import Button from "@/components/ui/Button";
import Caps from "@/components/ui/Caps";
import EmptyState from "@/components/ui/EmptyState";
import FormError from "@/components/ui/FormError";
import Input from "@/components/ui/Input";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { APP_VERSION } from "@/lib/api/base";
import { splitIssues } from "@/lib/api/error";
import { screenLabel, shortDay, ticketNumber } from "@/lib/feedback";
import { haptics } from "@/lib/haptics";
import { phoneZone } from "@/lib/signUp";
import { saveTriage, useTriageReport } from "@/lib/triageApi";
import { nextPatch } from "@/lib/triageExport";
import { useConnectivity } from "@/store/connectivity";
import { useSession } from "@/store/session";
import { toast } from "@/store/toast";
import { colors, spacing } from "@/theme";

// A report in Triage (SNW-49), Save n Spend's app/triage-detail.tsx (mockup triage.html, second
// phone). Everything sent, the reporter's first name (and "account closed" when it is), then the
// answer: status, Fixed in, Ticket (the gaps-snw.md row) and Reply. No push goes out: the
// reporter sees the change as My reports' dot.

const STATUSES: { key: FeedbackStatus; label: string }[] = [
  { key: "received", label: "Received" },
  { key: "looking", label: "Looking" },
  { key: "fixed", label: "Fixed" },
  { key: "wontDo", label: "Won't do" },
];

type Fields = "fixedIn" | "reply" | "ticket";

const TriageForm = ({ report }: { report: TriageReport }) => {
  const [status, setStatus] = useState<FeedbackStatus>(report.status);
  const [fixedIn, setFixedIn] = useState(report.fixedIn ?? nextPatch(APP_VERSION));
  const [ticket, setTicket] = useState(report.ticket ? `SNW-${report.ticket}` : "");
  const [reply, setReply] = useState(report.reply ?? "");
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Fields, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const offline = useConnectivity((s) => s.offline || s.paused);

  useEffect(() => {
    setStatus(report.status);
    setFixedIn(report.fixedIn ?? nextPatch(APP_VERSION));
    setTicket(report.ticket ? `SNW-${report.ticket}` : "");
    setReply(report.reply ?? "");
  }, [report]);

  const save = async () => {
    const t = ticketNumber(ticket);
    if (t === undefined) { setErrors({ ticket: "Ticket is a row number, like SNW-62" }); return; }
    setSaving(true);
    setErrors({});
    setFormError(null);
    try {
      await saveTriage(report._id, {
        status,
        ...(status === "fixed" ? { fixedIn: fixedIn.trim() } : {}),
        reply: reply.trim() || null,
        ticket: t,
      });
      toast.success(status === report.status && (reply.trim() || null) === report.reply ? "Saved" : "Saved. The reporter sees it in My reports");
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
    <View style={styles.form}>
      <SegmentedControl accessibilityLabel="Status" size="sm" segments={STATUSES} value={status} onChange={setStatus} />
      {status === "fixed" && (
        <Input label="Fixed in" value={fixedIn} onChangeText={(v) => { setFixedIn(v); setErrors((e) => ({ ...e, fixedIn: undefined })); }} error={errors.fixedIn} keyboardType="numbers-and-punctuation" autoCorrect={false} />
      )}
      <Input label="Ticket" value={ticket} onChangeText={(v) => { setTicket(v); setErrors((e) => ({ ...e, ticket: undefined })); }} error={errors.ticket} autoCapitalize="characters" autoCorrect={false} placeholder="SNW-62" />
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
      <Button label={offline ? "Needs a connection" : "Save"} icon={offline ? "offline" : undefined} loading={saving} disabled={offline} onPress={() => void save()} />
    </View>
  );
};

const TriageDetail = ({ report, zone }: { report: TriageReport; zone: string }) => {
  const c = report.context;
  const who = [report.reporter?.firstName ?? "Someone", report.reporter?.closed ? "account closed" : null].filter(Boolean).join(" · ");
  const facts = [
    screenLabel(report.screen),
    c.model,
    c.appVersion ? (c.build ? `${c.appVersion} (${c.build})` : c.appVersion) : null,
    `crash Ref ${report.crashRef ?? "none"}`,
  ].filter(Boolean).join(" · ");
  const lines: [string, string | null | undefined][] = [
    ["Opened from", c.fromScreen],
    ["iOS", c.os],
    ["Time zone", c.timeZone ? (c.deviceTimeZone ? `${c.timeZone} · phone ${c.deviceTimeZone}` : c.timeZone) : null],
    ["Recent errors", c.recentRefs?.length ? c.recentRefs.map((r) => `Ref ${r}`).join(", ") : null],
    ["Settings", [c.privacyMode && "Privacy mode on", c.offline && "Was offline"].filter(Boolean).join(" · ") || null],
    ["Follows up", report.followsUp ? "An earlier report from them" : null],
    ["Sent", shortDay(report.createdAt, zone)],
  ];
  return (
    <>
      <Card style={styles.head}>
        <View style={styles.headRow}>
          <KindChip kind={report.kind} />
          <AppText size="xs" color="inkDim">{who}</AppText>
        </View>
        <AppText size="md" weight="black" selectable>{report.title}</AppText>
        {report.body ? <AppText size="sm" color="inkSecondary" selectable>{report.body}</AppText> : <AppText size="sm" color="inkDim">No description.</AppText>}
        <AppText size="xs" color="inkDim" selectable>{facts}</AppText>
        <View style={styles.lines}>
          {lines.filter(([, v]) => v).map(([label, value]) => (
            <View key={label} style={styles.line}>
              <AppText size="xs" color="inkDim">{label}</AppText>
              <AppText size="xs" weight="bold" style={styles.lineValue} selectable>{value}</AppText>
            </View>
          ))}
        </View>
      </Card>
      <Caps header>Answer</Caps>
      <TriageForm report={report} />
    </>
  );
};

const TriageDetailView = () => {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const query = useTriageReport(id);
  const zone = useSession((s) => s.user?.timeZone ?? phoneZone());
  return (
    <ScreenScaffold title={query.data ? `Report ${query.data.ref}` : "Report"} back peek={false} scroll={false}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}>
        {query.data ? <TriageDetail report={query.data} zone={zone} />
          : query.error ? <EmptyState icon="alert" title="Couldn't load the report" subtitle={query.error} actionLabel="Try again" onAction={() => void query.refetch()} />
            : null}
      </ScrollView>
    </ScreenScaffold>
  );
};

// As Triage: a deep link reaches this route for anyone, and it is only for canTriage.
export default function TriageDetailScreen() {
  const canTriage = useSession((s) => s.canTriage);
  return canTriage ? <TriageDetailView /> : <Redirect href="/" />;
}

const styles = StyleSheet.create({
  content: { gap: spacing.lg, paddingBottom: spacing.xl },
  head: { gap: spacing.sm },
  headRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  lines: { gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, paddingTop: spacing.md, marginTop: spacing.xs },
  line: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md },
  lineValue: { flexShrink: 1, textAlign: "right" },
  form: { gap: spacing.md },
  reply: { minHeight: 100, maxHeight: 180 },
});
