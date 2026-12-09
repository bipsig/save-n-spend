import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { ITransaction } from "@save-n-spend/types";
import AppSheet from "./AppSheet";
import SheetFooter from "./SheetFooter";
import { AppText } from "@/components/ui/AppText";
import Button from "@/components/ui/Button";
import CoverDatesFields, { emptyCover, type CoverDraft } from "@/components/ui/CoverDatesFields";
import { dateProblem } from "@/lib/cover";
import { setCoverDates } from "@/lib/coverApi";
import { holderFor } from "@/lib/idempotency";
import { useOnlineGate } from "@/lib/onlineGate";
import { errorText } from "@/lib/apiError";
import { useFormError } from "@/lib/useFormError";
import { formatCalendar } from "@/lib/format/date";
import { toast } from "@/store/toast";
import { spacing } from "@/theme";

type Props = {
  transaction: ITransaction | null;
  purchaseDay: string;
  onSaved: (saved: ITransaction | null) => void;
};

// "Change dates" and "Add return or warranty" on the detail sheet: the same chips as Add
// transaction, without opening the whole edit form. Sends only the two dates.
const CoverDatesSheet = forwardRef<BottomSheetModal, Props>(({ transaction, purchaseDay, onSaved }, ref) => {
  const innerRef = useRef<BottomSheetModal>(null);
  useImperativeHandle(ref, () => innerRef.current as BottomSheetModal);
  const gate = useOnlineGate("");
  const [draft, setDraft] = useState<CoverDraft>(emptyCover());
  const [busy, setBusy] = useState(false);
  const { error, fail, clear } = useFormError();
  // The sheet's dismiss handler can be the one from when it was presented, so after a save it
  // would put back the dates from before it; read the latest ones instead.
  const latest = useRef({ transaction, purchaseDay });
  latest.current = { transaction, purchaseDay };
  const reset = () => {
    const { transaction: t, purchaseDay: day } = latest.current;
    setDraft(emptyCover(t?.returnBy ?? null, t?.warrantyUntil ?? null, day));
    clear();
  };
  useEffect(reset, [transaction?._id, transaction?.returnBy, transaction?.warrantyUntil, purchaseDay]);

  const invalid = !!dateProblem(purchaseDay, "returnBy", draft.returnBy) || !!dateProblem(purchaseDay, "warrantyUntil", draft.warrantyUntil);

  const save = async () => {
    if (!transaction || invalid) return;
    const body = { returnBy: draft.returnBy, warrantyUntil: draft.warrantyUntil };
    setBusy(true);
    clear();
    try {
      const idem = holderFor(`transaction:${transaction._id}:cover`);
      const saved = await setCoverDates(transaction._id, body, { idempotencyKey: idem.keyFor("PATCH", `/transactions/${transaction._id}`, body) });
      idem.reset();
      innerRef.current?.dismiss();
      onSaved(saved);
      toast.success("Dates saved");
    }
    catch (err) {
      fail(errorText(err, "Couldn't save the dates. Try again."));
    }
    finally {
      setBusy(false);
    }
  };

  return (
    <AppSheet
      ref={innerRef}
      scrollable
      onDismiss={reset}
      footer={<SheetFooter error={error}><Button label="Save dates" icon={gate.icon} hint={gate.hint} loading={busy} disabled={invalid || !gate.allowed} onPress={save} /></SheetFooter>}
    >
      <View style={styles.head}>
        <AppText size="md" weight="black">Return &amp; warranty</AppText>
        {purchaseDay ? <AppText size="xs" color="inkDim">{`${transaction?.title ?? "Purchase"} · bought ${formatCalendar(purchaseDay, "weekday")}`}</AppText> : null}
      </View>
      {purchaseDay ? <CoverDatesFields purchaseDay={purchaseDay} value={draft} onChange={setDraft} /> : null}
    </AppSheet>
  );
});

CoverDatesSheet.displayName = "CoverDatesSheet";

const styles = StyleSheet.create({ head: { gap: 3, marginBottom: spacing.xs } });

export default CoverDatesSheet;
