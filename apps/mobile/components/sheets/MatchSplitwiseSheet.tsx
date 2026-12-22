import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { BottomSheetModal, BottomSheetTextInput } from "@gorhom/bottom-sheet";
import type { TripMemberBalance, TripPlan } from "@save-n-spend/types";
import AppSheet from "./AppSheet";
import { AppText } from "@/components/ui/AppText";
import Button from "@/components/ui/Button";
import PressableScale from "@/components/ui/PressableScale";
import { haptics } from "@/lib/haptics";
import formatMoney, { parseMoney, paiseToAmountText, usePrivacyMask } from "@/lib/money";
import { reloadAfterTripRowsDelete, savePlan } from "@/lib/trips";
import { deleteTarget, deleteWithUndo } from "@/lib/undo";
import { holderFor } from "@/lib/idempotency";
import { toast } from "@/store/toast";
import { colors, spacing } from "@/theme";
import { useOnlineGate } from "@/lib/onlineGate";
import { errorText } from "@/lib/apiError";
import { useFormError } from "@/lib/useFormError";
import FormError from "@/components/ui/FormError";

type Props = {
  tripId: string;
  members: TripMemberBalance[];
  plan: TripPlan | null;
  /** Optional: the write already refreshes the trip. */
  onSaved?: () => void;
};

type Row = { text: string; owes: boolean };

const rowsFrom = (members: TripMemberBalance[], plan: TripPlan | null): Record<string, Row> =>
  Object.fromEntries(members.map((m) => {
    const saved = plan?.entries.find((e) => e.account === m.account)?.amount ?? 0;
    return [m.account, { text: saved === 0 ? "" : paiseToAmountText(Math.abs(saved)), owes: saved >= 0 }];
  }));

// With "simplify debts" on, Splitwise re-routes who pays whom, so what each person will pay you
// can differ from the exact split. This is where you type what Splitwise tells them to pay;
// the amounts must add up to what you're owed overall, which is what catches a typo.
const MatchSplitwiseSheet = forwardRef<BottomSheetModal, Props>(({ tripId, members, plan, onSaved }, ref) => {
  usePrivacyMask();
  const innerRef = useRef<BottomSheetModal>(null);
  useImperativeHandle(ref, () => innerRef.current as BottomSheetModal);
  // Needs the server: offline the button says so before the tap.
  const gate = useOnlineGate("");

  const [rows, setRows] = useState<Record<string, Row>>(() => rowsFrom(members, plan));
  const [busy, setBusy] = useState(false);
  const { error, fail, clear: clearError } = useFormError();

  const reset = useCallback(() => {
    setRows(rowsFrom(members, plan));
    clearError();
  }, [members, plan]);
  useEffect(() => { reset(); }, [reset]);

  const signed = (m: TripMemberBalance) => {
    const r = rows[m.account];
    // A blank row is 0; a typo is NaN, so it can't quietly count as 0.
    const value = parseMoney(r?.text ?? "", { blank: 0 });
    return r?.owes === false ? -value : value;
  };

  const owedOverall = useMemo(() => members.reduce((sum, m) => sum + m.exact, 0), [members]);
  const typo = members.find((m) => Number.isNaN(signed(m)));
  const entered = members.reduce((sum, m) => sum + signed(m), 0);
  const gap = owedOverall - entered;
  const balanced = typo === undefined && gap === 0;

  const setRow = (account: string, patch: Partial<Row>) =>
    setRows((cur) => ({ ...cur, [account]: { ...cur[account], ...patch } }));

  const save = async () => {
    if (!balanced) { haptics.error(); return; }
    setBusy(true);
    clearError();
    try {
      const entries = members.filter((m) => signed(m) !== 0).map((m) => ({ account: m.account, amount: signed(m) }));
      const idem = holderFor(`trip:${tripId}:plan`);
      await savePlan(tripId, entries, { idempotencyKey: idem.keyFor("PUT", `/trips/${tripId}/plan`, { entries }) });
      idem.reset();
      innerRef.current?.dismiss();
      onSaved?.();
      toast.success("Matched to Splitwise");
    }
    catch (err) {
      fail(errorText(err, "Couldn't save that"));
    }
    finally {
      setBusy(false);
    }
  };

  // The trip page shows the exact amounts while this waits out its undo window.
  const backToExact = () => {
    innerRef.current?.dismiss();
    deleteWithUndo({
      ...deleteTarget.plan(tripId),
      label: "the matched amounts",
      message: "Back to the exact amounts",
      reload: reloadAfterTripRowsDelete,
      onCommitted: onSaved,
    });
  };

  const status = (() => {
    if (typo) return `${typo.name}'s amount isn't a number`;
    if (balanced) return `Adds up to ${formatMoney(Math.abs(owedOverall))} ✓`;
    return `${formatMoney(Math.abs(gap))} ${gap > 0 ? "short" : "too much"} — should add up to ${formatMoney(Math.abs(owedOverall))}`;
  })();

  return (
    <AppSheet
      ref={innerRef}
      scrollable
      snapPoints={["92%"]}
      onDismiss={reset}
      footer={
        <View style={styles.footer}>
          <AppText size="xs" weight="bold" color={balanced ? "success" : "warning"} style={styles.center}>{status}</AppText>
          <FormError message={error} />
          <Button label="Save" icon={gate.icon} hint={gate.hint} loading={busy} disabled={!balanced || !gate.allowed} onPress={save} />
        </View>
      }
    >
      <AppText size="md" weight="black">Match Splitwise</AppText>
      <AppText size="xs" color="inkDim" style={styles.lh}>
        Splitwise may have simplified who pays whom. Open the group there and enter what each person pays you. Anyone it doesn't list stays at {formatMoney(0)}.
      </AppText>
      {plan?.stale && (
        <AppText size="xs" weight="bold" color="warning" style={styles.lh}>
          Expenses changed since you matched this — check these against Splitwise again.
        </AppText>
      )}

      {members.map((m) => {
        const r = rows[m.account] ?? { text: "", owes: true };
        return (
          <View key={m.account} style={styles.row}>
            <View style={styles.who}>
              <AppText size="sm" weight="bold" numberOfLines={1}>{m.name}</AppText>
              <AppText size="xs" color="inkDim" numberOfLines={1}>
                {`exact ${formatMoney(m.exact)}`}
              </AppText>
            </View>
            <View style={styles.amount}>
              <BottomSheetTextInput
                value={r.text}
                onChangeText={(text) => setRow(m.account, { text })}
                placeholder="0"
                placeholderTextColor={colors.gray400}
                keyboardType="decimal-pad"
                style={[styles.input, Number.isNaN(signed(m)) && styles.inputTypo]}
                accessibilityLabel={`What ${m.name} ${r.owes ? "pays you" : "you pay"}`}
              />
            </View>
            <PressableScale
              onPress={() => { haptics.tap(); setRow(m.account, { owes: !r.owes }); }}
              scaleTo={0.95}
              style={[styles.dir, !r.owes && styles.dirOwe]}
              accessibilityRole="button"
              accessibilityLabel={r.owes ? `${m.name} pays you. Tap if you pay them.` : `You pay ${m.name}. Tap if they pay you.`}
            >
              <AppText size="xs" weight="bold" color={r.owes ? "success" : "warning"}>{r.owes ? "pays you" : "you pay"}</AppText>
            </PressableScale>
          </View>
        );
      })}

      {plan && <Button label="Back to exact amounts" variant="ghost" icon={gate.icon ?? "repeat"} hint={gate.hint} disabled={busy || !gate.allowed} onPress={backToExact} />}
    </AppSheet>
  );
});

MatchSplitwiseSheet.displayName = "MatchSplitwiseSheet";

const styles = StyleSheet.create({
  lh: { lineHeight: 18 },
  center: { textAlign: "center" },
  footer: { gap: spacing.sm },
  row: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.06)",
  },
  who: { flex: 1, minWidth: 0, gap: 2 },
  amount: { width: 104 },
  input: {
    borderWidth: 1, borderRadius: 12, borderColor: "rgba(255,255,255,0.13)", backgroundColor: "rgba(255,255,255,0.07)",
    paddingHorizontal: 12, paddingVertical: 10, color: colors.ink, fontWeight: "600", textAlign: "right",
  },
  inputTypo: { borderColor: colors.danger },
  dir: {
    width: 74, alignItems: "center", paddingVertical: 8, borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.06)", borderWidth: 1, borderColor: "rgba(255,255,255,0.13)",
  },
  dirOwe: { borderColor: colors.warning },
});

export default MatchSplitwiseSheet;
