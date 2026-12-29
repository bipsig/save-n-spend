import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { BottomSheetModal, BottomSheetTextInput } from "@gorhom/bottom-sheet";
import type { CashFlowLastIncome, ExpectedIncome } from "@save-n-spend/types";
import { NAME_MAX } from "@save-n-spend/types";
import AppSheet from "./AppSheet";
import SheetFooter from "./SheetFooter";
import AccountPickerSheet from "./AccountPickerSheet";
import DayOfMonthSheet from "./DayOfMonthSheet";
import ConfirmSheet from "./ConfirmSheet";
import { AppText } from "@/components/ui/AppText";
import AmountHeroInput from "@/components/ui/AmountHeroInput";
import Button from "@/components/ui/Button";
import Caps from "@/components/ui/Caps";
import FieldRow from "@/components/ui/FieldRow";
import Icon from "@/components/ui/Icon";
import KeyboardDoneBar from "@/components/ui/KeyboardDoneBar";
import { useKeyboardDoneId } from "@/lib/keyboardDone";
import { useAccountById } from "@/lib/accounts";
import { expectIncome, stopExpectedIncome, updateExpectedIncome, dayLabel } from "@/lib/cashFlow";
import { occurrences, ordinalDay } from "@/lib/cashFlowView";
import { holderFor } from "@/lib/idempotency";
import { paiseToAmountText, parseMoney, usePrivacyMask } from "@/lib/money";
import { useOnlineGate } from "@/lib/onlineGate";
import { errorText } from "@/lib/apiError";
import { useFormError } from "@/lib/useFormError";
import { haptics } from "@/lib/haptics";
import { toast } from "@/store/toast";
import { colors, spacing } from "@/theme";

type Props = {
  /** Editing this one; otherwise a new one, prefilled from `lastSeen` when given. */
  income: ExpectedIncome | null;
  lastSeen?: CashFlowLastIncome | null;
  /** The projection's first and last day, for "Shows on …". */
  todayKey: string;
  endKey: string;
};

type Draft = { name: string; amount: string; anchorDay: number; account: string | null };

const draftFor = (income: ExpectedIncome | null, lastSeen?: CashFlowLastIncome | null): Draft => {
  if (income) return { name: income.name, amount: paiseToAmountText(income.amount), anchorDay: income.anchorDay, account: income.account };
  const s = lastSeen?.suggestion;
  return s
    ? { name: s.name, amount: paiseToAmountText(s.amount), anchorDay: s.anchorDay, account: s.account }
    : { name: "", amount: "", anchorDay: 1, account: null };
};

const joinDays = (keys: string[]): string =>
  keys.length <= 1 ? (keys[0] ? dayLabel(keys[0]) : "") : `${keys.slice(0, -1).map(dayLabel).join(", ")} and ${dayLabel(keys[keys.length - 1])}`;

// "Expect it every month" (CF-4, cf-a-income): an income the projection places on its day each
// month, with no third month of history needed. Prefilled from the last income seen; also
// opened blank from the empty page, and from an expected income's row to change or stop it.
const ExpectIncomeSheet = forwardRef<BottomSheetModal, Props>(({ income, lastSeen, todayKey, endKey }, ref) => {
  const innerRef = useRef<BottomSheetModal>(null);
  useImperativeHandle(ref, () => innerRef.current as BottomSheetModal);
  const dismiss = () => innerRef.current?.dismiss();
  usePrivacyMask();
  const gate = useOnlineGate("");
  const dayRef = useRef<BottomSheetModal>(null);
  const accountRef = useRef<BottomSheetModal>(null);
  const stopRef = useRef<BottomSheetModal>(null);

  const [draft, setDraft] = useState<Draft>(() => draftFor(income, lastSeen));
  const [busy, setBusy] = useState(false);
  const doneId = useKeyboardDoneId();
  const { error, fail, clear } = useFormError();
  useEffect(() => { setDraft(draftFor(income, lastSeen)); clear(); }, [income, lastSeen]);

  const account = useAccountById(draft.account);
  const amount = parseMoney(draft.amount);
  const name = draft.name.trim();
  const valid = name.length > 0 && name.length <= NAME_MAX && amount > 0;
  const shows = occurrences(draft.anchorDay, todayKey, endKey);
  const basedOn = !income && lastSeen ? lastSeen.suggestion.basedOn : [];

  const save = async () => {
    if (!valid) return;
    setBusy(true);
    clear();
    try {
      const body = { name, amount, anchorDay: draft.anchorDay, account: draft.account };
      if (income) {
        const idem = holderFor(`expectedIncome:${income._id}`);
        await updateExpectedIncome(income._id, body, { idempotencyKey: idem.keyFor("PATCH", `/cash-flow/income/${income._id}`, body) });
        idem.reset();
        toast.success(`${name} updated`);
      }
      else {
        const full = { ...body, ...(lastSeen ? { patternKey: lastSeen.key } : {}) };
        const idem = holderFor("expectedIncome:new");
        await expectIncome(full, { idempotencyKey: idem.keyFor("POST", "/cash-flow/income", full) });
        idem.reset();
        toast.success(`${name} is expected every month`);
      }
      dismiss();
    }
    catch (err) {
      haptics.error();
      fail(errorText(err, "Couldn't save that. Try again."));
    }
    finally {
      setBusy(false);
    }
  };

  return (
    <>
      <AppSheet
        ref={innerRef}
        scrollable
        onDismiss={() => { setDraft(draftFor(income, lastSeen)); clear(); }}
        footer={
          <SheetFooter error={error}>
            <Button label={income ? "Save changes" : "Expect it monthly"} icon={gate.icon} hint={gate.hint} loading={busy} disabled={!valid || !gate.allowed} onPress={save} />
            {income ? (
              <Button label="Stop expecting it" variant="dangerGhost" disabled={!gate.allowed} onPress={() => stopRef.current?.present()} />
            ) : (
              <Button label="Cancel" variant="secondary" onPress={dismiss} />
            )}
          </SheetFooter>
        }
      >
        <View style={styles.identity}>
          <Icon name="income" size={26} containerSize={52} container="square" gradient="green" />
          <AppText size="md" weight="black">{income ? income.name : "Expect it every month"}</AppText>
          {basedOn.length > 0 && <AppText size="xs" color="inkDim">{`Based on ${joinDays(basedOn)}`}</AppText>}
        </View>

        <View style={styles.field}>
          <Caps>Name</Caps>
          <BottomSheetTextInput
            value={draft.name}
            onChangeText={(v) => setDraft((d) => ({ ...d, name: v }))}
            placeholder="e.g. Salary"
            placeholderTextColor={colors.gray400}
            maxLength={NAME_MAX}
            returnKeyType="done"
            inputAccessoryViewID={doneId}
            accessibilityLabel="Name"
            style={styles.input}
          />
          <KeyboardDoneBar nativeID={doneId} />
        </View>

        <View style={styles.field}>
          <Caps>About</Caps>
          <AmountHeroInput value={draft.amount} onChangeText={(v) => setDraft((d) => ({ ...d, amount: v }))} />
          {basedOn.length > 1 && <AppText size="xs" color="inkDim">{`Average of the last ${basedOn.length}`}</AppText>}
        </View>

        <FieldRow label="Arrives around" value={ordinalDay(draft.anchorDay)} icon="date" onPress={() => dayRef.current?.present()} accessibilityHint="Picks the day of the month" />
        <FieldRow label="Into" value={account?.name} placeholder="No account picked" icon="wallet" onPress={() => accountRef.current?.present()} accessibilityHint="Picks the account it lands in" />

        <AppText size="xs" color="inkDim" style={styles.note}>
          {`${shows.length ? `Shows on ${joinDays(shows)}. ` : ""}If it's a few days late it stays expected until it comes in. Income into a card or an investment shows on its day but doesn't move the balance. Stop expecting it any time from its day on the calendar.`}
        </AppText>
      </AppSheet>

      <DayOfMonthSheet
        ref={dayRef}
        value={draft.anchorDay}
        lastDay={31}
        title="Arrives around"
        subtitle="The day of the month it usually comes in. In a shorter month the 31st is its last day."
        onPick={(day) => setDraft((d) => ({ ...d, anchorDay: day }))}
      />
      <AccountPickerSheet
        ref={accountRef}
        title="Into"
        selectedId={draft.account}
        excludeTypes={["person", "investment", "credit_card"]}
        onPick={(id) => setDraft((d) => ({ ...d, account: id }))}
        onClear={() => setDraft((d) => ({ ...d, account: null }))}
      />
      <ConfirmSheet
        ref={stopRef}
        icon="income"
        tone="danger"
        title={`Stop expecting ${income?.name ?? "it"}?`}
        body="It comes off the calendar from today. Income that already came in stays as it is."
        confirmLabel="Stop expecting it"
        cancelLabel="Keep it"
        needsConnection
        onConfirm={async () => {
          if (!income) return;
          const idem = holderFor(`expectedIncome:${income._id}:stop`);
          await stopExpectedIncome(income._id, { idempotencyKey: idem.keyFor("DELETE", `/cash-flow/income/${income._id}`) });
          idem.reset();
          dismiss();
          toast.info(`${income.name} won't be expected anymore`);
        }}
      />
    </>
  );
});

ExpectIncomeSheet.displayName = "ExpectIncomeSheet";

const styles = StyleSheet.create({
  identity: { alignItems: "center", gap: 6 },
  field: { gap: spacing.sm },
  input: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    color: colors.ink,
    fontSize: 16,
  },
  note: { lineHeight: 18 },
});

export default ExpectIncomeSheet;
