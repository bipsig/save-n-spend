import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as Device from "expo-device";
import Constants from "expo-constants";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { FeedbackKind, FeedbackScreen, IFeedback } from "@save-n-spend/types";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import AppSheet from "@/components/sheets/AppSheet";
import { AppText } from "@/components/ui/AppText";
import Button from "@/components/ui/Button";
import Caps from "@/components/ui/Caps";
import FieldRow from "@/components/ui/FieldRow";
import FormError from "@/components/ui/FormError";
import Icon from "@/components/ui/Icon";
import Input from "@/components/ui/Input";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Toggle from "@/components/ui/Toggle";
import { screenTitles } from "@/data/menu";
import { post } from "@/lib/api";
import { splitIssues } from "@/lib/apiError";
import {
  BODY_COUNTER_FROM, BODY_MAX, KIND_COPY, KINDS, SCREENS, TITLE_COUNTER_FROM, TITLE_MAX,
  contextBody, contextItems, contextSummary, counter, draftKey, failedRefs, formErrors, reportBody, screenFromPath, screenLabel,
  type ContextKey, type DeviceFacts,
} from "@/lib/feedback";
import { haptics } from "@/lib/haptics";
import { makeIdempotencyKey } from "@/lib/idempotency";
import { goBackOrHome } from "@/lib/navigation";
import { useOnlineGate } from "@/lib/onlineGate";
import { appZone, deviceZone } from "@/lib/zone";
import { useConnectivity } from "@/store/connectivity";
import { sameLink, useFeedbackStore, type DraftSlot, type FeedbackDraft } from "@/store/feedback";
import { useRequestLog } from "@/store/requestLog";
import { useSession } from "@/store/session";
import { useSettings } from "@/store/settings";
import { APP_VERSION } from "@/store/whatsNew";
import { colors, radius, spacing } from "@/theme";

// `about`, not `screen`: React Navigation reads a `screen` param as a nested route and drops it.
type Params = { kind?: string; from?: string; about?: string; crashRef?: string; followsUp?: string; title?: string };

const KIND_KEYS = KINDS.map((k) => k.key);
const isKind = (v: unknown): v is FeedbackKind => KIND_KEYS.includes(v as FeedbackKind);
const isScreen = (v: unknown): v is FeedbackScreen => SCREENS.some((s) => s.key === v);

/** A new draft from the route's params: the crash screen and "Add more to this" fill it in. */
const draftFrom = (p: Params): FeedbackDraft => {
  const kind = isKind(p.kind) ? p.kind : "bug";
  const screen = isScreen(p.about) ? p.about : kind === "idea" ? null : screenFromPath(p.from);
  return {
    kind, title: p.title ?? "", body: "", screen, unticked: [],
    followsUp: p.followsUp ?? null, crashRef: p.crashRef ?? null, key: makeIdempotencyKey(), signature: null,
  };
};

const FeedbackScreenView = () => {
  const params = useLocalSearchParams<Params>();
  const userId = useSession((s) => s.user?._id ?? null);
  const hydrated = useFeedbackStore((s) => s.hydrated);
  const hydrate = useFeedbackStore((s) => s.hydrate);
  const savedPlain = useFeedbackStore((s) => s.draft);
  const savedLinked = useFeedbackStore((s) => s.linked);
  const saveDraft = useFeedbackStore((s) => s.saveDraft);
  const clearDraft = useFeedbackStore((s) => s.clearDraft);
  const offline = useConnectivity((s) => s.offline);
  const privacyMode = useSettings((s) => s.privacyMode);
  const requests = useRequestLog((s) => s.entries);

  useEffect(() => { if (userId) void hydrate(userId); }, [userId, hydrate]);

  // A prefilled open (crash screen, follow-up) keeps its draft in its own slot, so it never
  // replaces what was typed in a plain open; it picks its slot up again only for the same link.
  const prefilled = Boolean(params.crashRef || params.followsUp || params.kind);
  const slot: DraftSlot = prefilled ? "linked" : "plain";
  const [draft, setDraft] = useState<FeedbackDraft | null>(null);
  useEffect(() => {
    if (!hydrated || draft) return;
    const saved = prefilled ? (savedLinked && sameLink(savedLinked, params) ? savedLinked : null) : savedPlain;
    setDraft(saved ?? draftFrom(params));
  }, [hydrated, draft, prefilled, savedPlain, savedLinked, params]);

  const update = (patch: Partial<FeedbackDraft>) => {
    if (!draft) return;
    const next = { ...draft, ...patch };
    setDraft(next);
    saveDraft(next, slot);
  };

  const wasOffline = useRef(offline);
  if (offline) wasOffline.current = true;

  const facts: DeviceFacts = useMemo(() => ({
    model: Device.modelName ?? null,
    appVersion: APP_VERSION,
    build: Constants.expoConfig?.ios?.buildNumber ?? null,
    os: `${Platform.OS === "ios" ? "iOS" : Platform.OS} ${Platform.Version}`,
    accountZone: appZone(),
    deviceZone: deviceZone(),
    fromPath: params.from ?? null,
    recentRefs: failedRefs(requests),
    privacyMode,
    wasOffline: wasOffline.current,
  }), [params.from, requests, privacyMode, offline]); // eslint-disable-line react-hooks/exhaustive-deps

  const [touched, setTouched] = useState<{ title?: boolean; body?: boolean }>({});
  const [serverErrors, setServerErrors] = useState<{ title?: string; body?: string }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<IFeedback | null>(null);
  const screenRef = useRef<BottomSheetModal>(null);
  const contextRef = useRef<BottomSheetModal>(null);

  const kind = draft?.kind ?? "bug";
  const copy = KIND_COPY[kind];
  const gate = useOnlineGate(copy.send);
  const header = {
    title: screenTitles.feedback,
    back: true as const,
    peek: false,
    actions: sent ? [] : [{ kind: "list" as const, label: screenTitles.myReports, onPress: () => router.push("/my-reports") }],
  };

  if (sent) {
    return (
      <ScreenScaffold {...header} scroll={false}>
        <View style={styles.sent}>
          <Icon name="check" size={30} containerSize={64} container="circle" containerColor="successSoft" color="success" />
          <AppText size="lg" weight="black">Thanks, it&apos;s in</AppText>
          <AppText size="sm" color="inkDim" style={styles.center}>
            Your {KIND_COPY[sent.kind].noun} is with Sagnik. You&apos;ll see what happens to it, and any reply, under My reports.
          </AppText>
          <View style={styles.ref} accessible accessibilityLabel={`Reference ${sent.ref.split("").join(" ")}`}>
            <AppText size="md" weight="black" style={styles.refText}>Ref {sent.ref}</AppText>
          </View>
        </View>
        <View style={styles.footer}>
          <Button label="See my reports" onPress={() => router.replace("/my-reports")} />
          <Button label="Done" variant="secondary" onPress={goBackOrHome} />
        </View>
      </ScreenScaffold>
    );
  }

  if (!draft) return <ScreenScaffold {...header}>{null}</ScreenScaffold>;

  const local = formErrors(draft);
  const errors = { title: serverErrors.title ?? local.title, body: serverErrors.body ?? local.body };
  const valid = !local.title && !local.body;
  const items = contextItems(facts, kind);
  const screenName = screenLabel(draft.screen);

  const send = async () => {
    setTouched({ title: true, body: true });
    if (!valid || sending || !gate.allowed) {
      if (!valid) haptics.error();
      return;
    }
    const body = reportBody(draft, contextBody(facts, kind, draft.unticked));
    const held = draftKey(draft, body, makeIdempotencyKey);
    update(held);
    setSending(true);
    setSubmitError(null);
    setServerErrors({});
    try {
      const created = await post<IFeedback>("/feedback", body, { idempotencyKey: held.key });
      clearDraft(slot);
      haptics.success();
      setSent(created);
    }
    catch (err) {
      haptics.error();
      const { byField, rest } = splitIssues(err, { title: "title", body: "body" } as const, "Couldn't send the report");
      setServerErrors(byField);
      setSubmitError(rest);
    }
    finally {
      setSending(false);
    }
  };

  const titleCount = counter(draft.title, TITLE_MAX, TITLE_COUNTER_FROM);
  const bodyCount = counter(draft.body, BODY_MAX, BODY_COUNTER_FROM);

  return (
    <ScreenScaffold {...header} scroll={false}>
      <SegmentedControl
        accessibilityLabel="Type of report"
        segments={KINDS}
        value={kind}
        onChange={(next) => update({ kind: next })}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        <Input
          label="Title"
          placeholder={copy.titlePlaceholder}
          value={draft.title}
          maxLength={TITLE_MAX + 20}
          onChangeText={(title) => { update({ title }); setServerErrors((e) => ({ ...e, title: undefined })); }}
          onBlur={() => setTouched((t) => ({ ...t, title: true }))}
          error={touched.title || serverErrors.title ? errors.title : undefined}
          returnKeyType="next"
        />
        {titleCount && <AppText size="xs" color="inkDim" style={styles.right}>{titleCount}</AppText>}

        <View style={styles.field}>
          <Input
            label={copy.bodyLabel}
            placeholder={copy.bodyPlaceholder}
            value={draft.body}
            onChangeText={(text) => { update({ body: text }); setServerErrors((e) => ({ ...e, body: undefined })); }}
            onBlur={() => setTouched((t) => ({ ...t, body: true }))}
            error={touched.body || serverErrors.body ? errors.body : undefined}
            multiline
            maxLength={BODY_MAX + 50}
            textAlignVertical="top"
            style={styles.body}
            scrollEnabled
          />
          <View style={styles.hintRow}>
            <AppText size="xs" color="inkDim" style={styles.flex}>{copy.bodyHint}</AppText>
            {bodyCount && <AppText size="xs" color="inkDim">{bodyCount}</AppText>}
          </View>
        </View>

        <FieldRow
          icon="layers"
          label={copy.screenLabel}
          value={screenName ?? undefined}
          placeholder="Pick one (optional)"
          onPress={() => screenRef.current?.present()}
          chevron="right"
        />
        <FieldRow
          icon="smartphone"
          label="Sent with your report"
          value={contextSummary(facts, kind, draft.unticked)}
          onPress={() => contextRef.current?.present()}
          chevron="right"
          accessibilityHint="Shows each detail, with a switch to leave it out"
        />
        {draft.crashRef && (
          <AppText size="xs" color="inkDim">Goes with the error Ref {draft.crashRef}.</AppText>
        )}
      </ScrollView>

      <View style={styles.footer}>
        <FormError message={submitError} />
        <Button
          label={gate.label}
          icon={gate.icon}
          hint={gate.hint}
          onPress={() => void send()}
          loading={sending}
          disabled={!gate.allowed}
        />
        {!gate.allowed && (
          <AppText size="xs" color="inkDim" style={styles.center}>Saved on this phone. Send it when you&apos;re back online.</AppText>
        )}
      </View>

      {/* A list, not OptionSheet's chip row: seventeen choices don't fit one row of chips. */}
      <AppSheet ref={screenRef} scrollable snapPoints={["70%"]}>
        <View style={styles.sheetHead}>
          <AppText size="md" weight="black">{copy.screenLabel}</AppText>
          <AppText size="sm" color="inkDim">Where it happened, or what the idea is about.</AppText>
        </View>
        <View style={styles.items}>
          {SCREENS.map((s, i) => {
            const on = s.key === draft.screen;
            return (
              <Pressable
                key={s.key}
                onPress={() => { haptics.select(); update({ screen: on ? null : s.key }); screenRef.current?.dismiss(); }}
                style={[styles.item, i > 0 && styles.itemDivider]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={s.label}
              >
                <AppText size="sm" weight={on ? "bold" : "regular"} style={styles.flex}>{s.label}</AppText>
                {on && <Icon name="check" size={18} color="primary" />}
              </Pressable>
            );
          })}
        </View>
      </AppSheet>

      <AppSheet
        ref={contextRef}
        scrollable
        footer={<Button label="Done" onPress={() => contextRef.current?.dismiss()} />}
      >
        <View style={styles.sheetHead}>
          <AppText size="md" weight="black">Sent with your report</AppText>
          <AppText size="sm" color="inkDim">
            These help find the problem. Untick anything you&apos;d rather not send. Nothing about your money is ever included.
          </AppText>
        </View>
        <View style={styles.items}>
          {items.map((item, i) => {
            const on = !draft.unticked.includes(item.key);
            const flip = (next: boolean) => update({ unticked: next ? draft.unticked.filter((k) => k !== item.key) : [...draft.unticked, item.key] as ContextKey[] });
            return (
              <View key={item.key} style={[styles.item, i > 0 && styles.itemDivider]}>
                <View style={styles.flex}>
                  <AppText size="xs" color="inkDim">{item.label}</AppText>
                  <AppText size="sm" weight="bold" color={on ? "ink" : "inkDim"} style={!on && styles.struck}>{item.value}</AppText>
                </View>
                <Toggle label={`${item.label}, ${item.value}`} value={on} onValueChange={flip} />
              </View>
            );
          })}
        </View>
        <View style={styles.account}>
          <Icon name="person" size={14} color="inkDim" />
          <AppText size="xs" color="inkDim">Sent from your account, so replies can reach you.</AppText>
        </View>
      </AppSheet>
    </ScreenScaffold>
  );
};

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { gap: spacing.lg, paddingBottom: spacing.lg },
  field: { gap: spacing.xs },
  body: { minHeight: 120, maxHeight: 200 },
  hintRow: { flexDirection: "row", gap: spacing.sm },
  flex: { flex: 1 },
  right: { alignSelf: "flex-end", marginTop: -spacing.md },
  center: { textAlign: "center" },
  footer: { gap: spacing.sm, paddingBottom: spacing.sm },
  sent: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, paddingHorizontal: spacing.lg },
  ref: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
  },
  refText: { letterSpacing: 2, fontVariant: ["tabular-nums"] },
  sheetHead: { gap: spacing.xs, marginBottom: spacing.md },
  items: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface2 },
  item: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 10, paddingHorizontal: spacing.md },
  itemDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  struck: { textDecorationLine: "line-through" },
  account: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.md },
});

export default FeedbackScreenView;
