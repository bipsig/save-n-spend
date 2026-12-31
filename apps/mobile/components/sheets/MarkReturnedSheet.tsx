import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { ITransaction } from "@save-n-spend/types";
import AppSheet from "./AppSheet";
import SheetHeader from "@/components/sheets/SheetHeader";
import SheetFooter from "./SheetFooter";
import AccountPickerSheet from "./AccountPickerSheet";
import { AppText } from "@/components/ui/AppText";
import AmountHeroInput from "@/components/ui/AmountHeroInput";
import Button from "@/components/ui/Button";
import Caps from "@/components/ui/Caps";
import DateField from "@/components/ui/DateField";
import FieldRow from "@/components/ui/FieldRow";
import Toggle from "@/components/ui/Toggle";
import { useAccountById } from "@/lib/accounts";
import { markReturned } from "@/lib/coverApi";
import { dayToPicker, pickerToDay } from "@/lib/date";
import { formatCalendar } from "@/lib/format/date";
import { sendKeyed } from "@/lib/idempotency";
import formatMoney, { paiseToAmountText, parseMoney, usePrivacyMask } from "@/lib/money";
import { useOnlineGate } from "@/lib/onlineGate";
import { errorText } from "@/lib/apiError";
import { useFormError } from "@/lib/useFormError";
import { spacing } from "@/theme";

type Props = {
  transaction: ITransaction | null;
  purchaseDay: string;
  todayKey: string;
  onSaved: (saved: ITransaction | null) => void;
};

// "Mark returned" (wr-return-done): the day, and the refund if it came, prefilled with the
// full price and the account it was paid from. One write: the purchase is marked and the
// refund logged together, with an Idempotency-Key, so a retry can't log two refunds.
/** What stops the refund from saving, or null. `amount` is NaN when the field is blank or a typo. */
const refundProblemFor = (wantsRefund: boolean, amount: number, price: number, account: string | null): string | null => {
  if (!wantsRefund) return null;
  if (Number.isNaN(amount) || amount <= 0) return "Enter the refund";
  if (amount > price) return "The refund can't be more than the price";
  if (!account) return "Pick where it went back to";
  return null;
};

const MarkReturnedSheet = forwardRef<BottomSheetModal, Props>(({ transaction, purchaseDay, todayKey, onSaved }, ref) => {
  const innerRef = useRef<BottomSheetModal>(null);
  useImperativeHandle(ref, () => innerRef.current as BottomSheetModal);
  usePrivacyMask();
  const gate = useOnlineGate("");
  const accountRef = useRef<BottomSheetModal>(null);

  const fresh = () => ({ day: todayKey, refund: true, amount: transaction ? paiseToAmountText(transaction.amount) : "", account: transaction?.account ?? null });
  const [form, setForm] = useState(fresh);
  const [busy, setBusy] = useState(false);
  const { error, fail, clear } = useFormError();
  useEffect(() => { setForm(fresh()); clear(); }, [transaction?._id, todayKey]);

  const account = useAccountById(form.account);
  const amount = parseMoney(form.amount);
  const price = transaction?.amount ?? 0;
  const refundProblem = refundProblemFor(form.refund, amount, price, form.account);
  const valid = !!transaction && !!form.day && !refundProblem;

  const save = async () => {
    if (!transaction || !valid) return;
    const body = { returnedOn: form.day, ...(form.refund ? { refund: { amount, account: form.account! } } : {}) };
    setBusy(true);
    clear();
    try {
      const saved = await sendKeyed(`transaction:${transaction._id}:return`, "POST", `/transactions/${transaction._id}/return`, body, (idempotencyKey) => markReturned(transaction._id, body, { idempotencyKey }));
      innerRef.current?.dismiss();
      onSaved(saved);
    }
    catch (err) {
      fail(errorText(err, "Couldn't mark it returned. Try again."));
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
        onDismiss={() => { setForm(fresh()); clear(); }}
        footer={
          <SheetFooter error={error ?? refundProblem}>
            <Button label="Mark returned" icon={gate.icon} hint={gate.hint} loading={busy} disabled={!valid || !gate.allowed} onPress={save} />
            <Button label="Cancel" variant="ghost" onPress={() => innerRef.current?.dismiss()} />
          </SheetFooter>
        }
      >
        <SheetHeader title={`Mark ${transaction?.title ?? "it"} returned`} />
        {form.day ? (
          <DateField
            label="Returned on"
            value={dayToPicker(form.day)}
            minimumDate={purchaseDay ? dayToPicker(purchaseDay) : undefined}
            maximumDate={dayToPicker(todayKey)}
            onChange={(d) => setForm((f) => ({ ...f, day: pickerToDay(d) }))}
          />
        ) : null}
        <View style={styles.row}>
          <View style={styles.grow}>
            <AppText size="sm" weight="bold">Log the refund</AppText>
            <AppText size="xs" color="inkDim">Turn off if it hasn't come yet</AppText>
          </View>
          <Toggle label="Log the refund" value={form.refund} onValueChange={(on) => setForm((f) => ({ ...f, refund: on }))} />
        </View>
        {form.refund && (
          <>
            <View style={styles.field}>
              <Caps>{amount === price ? "Refund · full price" : "Refund"}</Caps>
              <AmountHeroInput value={form.amount} onChangeText={(v) => setForm((f) => ({ ...f, amount: v }))} />
            </View>
            <FieldRow label="Back to" value={account?.name} placeholder="Pick an account" icon="wallet" onPress={() => accountRef.current?.present()} />
            <AppText size="xs" color="inkDim" style={styles.note}>
              {`Adds ${formatMoney(amount > 0 ? amount : 0)} to ${account?.name ?? "that account"} as a refund. The purchase stays in your history, marked returned, and its reminders stop.`}
            </AppText>
          </>
        )}
        {!form.refund && (
          <AppText size="xs" color="inkDim" style={styles.note}>
            {`Marked returned on ${form.day ? formatCalendar(form.day, "weekday") : "that day"}; its reminders stop. You can log the refund later as an income in Refunds.`}
          </AppText>
        )}
      </AppSheet>
      <AccountPickerSheet
        ref={accountRef}
        title="Back to"
        selectedId={form.account}
        excludeTypes={["person", "investment"]}
        onPick={(id) => setForm((f) => ({ ...f, account: id }))}
      />
    </>
  );
});

MarkReturnedSheet.displayName = "MarkReturnedSheet";

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  grow: { flex: 1, gap: 2 },
  field: { gap: spacing.sm },
  note: { lineHeight: 17 },
});

export default MarkReturnedSheet;
