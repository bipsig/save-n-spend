import { forwardRef } from "react";
import { StyleSheet, View } from "react-native";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { CashFlowPayload } from "@save-n-spend/types";
import AppSheet from "./AppSheet";
import Card from "@/components/data/Card";
import { AppText } from "@/components/ui/AppText";
import Caps from "@/components/ui/Caps";
import Divider from "@/components/ui/Divider";
import Toggle from "@/components/ui/Toggle";
import { formatCalendar } from "@/lib/format/date";
import { count } from "@/lib/format/count";
import formatMoney, { usePrivacyMask } from "@/lib/money";
import { spacing } from "@/theme";

type Props = {
  data: CashFlowPayload | null;
  countOneOffs: boolean;
  onCountOneOffs: (next: boolean) => void;
};

// "About ₹X a day" (CF-2, cf-accounts-sheet): how everyday spending is worked out, split into
// regular spending and bigger one-offs, with the switch that leaves the one-offs out.
const EverydaySpendSheet = forwardRef<BottomSheetModal, Props>(({ data, countOneOffs, onCountOneOffs }, ref) => {
  usePrivacyMask();
  const e = data?.everyday;
  const today = data?.days[0]?.date;
  const items = (data?.days ?? []).flatMap((d) => d.items);
  const billNames = [...new Set(items.filter((i) => i.kind === "bill").map((i) => i.name))];
  const sips = new Set(items.filter((i) => i.kind === "sip").map((i) => i.name)).size;
  const scheduled = [
    billNames.length === 1 ? billNames[0] : billNames.length ? count(billNames.length, "bill") : null,
    sips ? `your ${count(sips, "SIP")}` : null,
  ].filter(Boolean).join(" and ");

  return (
    <AppSheet ref={ref} scrollable>
      <View style={styles.head}>
        <AppText size="md" weight="black">{`About ${formatMoney(data?.dailySpend ?? 0)} a day`}</AppText>
        {e && e.from && today && (
          <AppText size="xs" color="inkDim" style={styles.note}>
            {`Your spending over the last ${count(e.days, "day")} (${formatCalendar(e.from, "day")} to ${formatCalendar(today, "day")}), on any account, taken off every day from tomorrow.`}
          </AppText>
        )}
      </View>
      {e && (
        <Card style={styles.card}>
          <View style={styles.row}>
            <View style={styles.grow}>
              <AppText size="sm" weight="bold">Regular spending</AppText>
              <AppText size="xs" color="inkDim">{`${count(e.regularCount, "expense")} under ${formatMoney(e.threshold)}`}</AppText>
            </View>
            <AppText size="sm" weight="black">{`${formatMoney(e.regularPerDay)} a day`}</AppText>
          </View>
          <Divider />
          <View style={styles.row}>
            <View style={styles.grow}>
              <AppText size="sm" weight="bold">Bigger one-offs</AppText>
              <AppText size="xs" color="inkDim">{`${count(e.oneOffCount, "expense")} of ${formatMoney(e.threshold)} or more`}</AppText>
            </View>
            <AppText size="sm" weight="black">{`${formatMoney(e.oneOffPerDay)} a day`}</AppText>
          </View>
          {e.biggest.length > 0 && (
            <AppText size="xs" color="inkDim" style={styles.note}>
              {`Biggest: ${e.biggest.map((b) => `${b.title} ${formatMoney(b.amount)}`).join(", ")}`}
            </AppText>
          )}
        </Card>
      )}
      {e && e.oneOffCount > 0 && (
        <View style={styles.row}>
          <View style={styles.grow}>
            <AppText size="sm" weight="bold">Count bigger one-offs</AppText>
            <AppText size="xs" color="inkDim" style={styles.note}>
              {`Off: about ${formatMoney(e.regularPerDay)} a day. Expect a lower line that misses the next big purchase.`}
            </AppText>
          </View>
          <Toggle label="Count bigger one-offs" value={countOneOffs} onValueChange={onCountOneOffs} />
        </View>
      )}
      <Caps>Not in this figure</Caps>
      <AppText size="xs" color="inkDim" style={styles.note}>
        {`${scheduled ? `${scheduled}, which ${billNames.length + sips === 1 ? "is" : "are"} on ${billNames.length + sips === 1 ? "its" : "their"} own day${billNames.length + sips === 1 ? "" : "s"}. ` : ""}Trips. Transfers between your accounts.`}
      </AppText>
    </AppSheet>
  );
});

EverydaySpendSheet.displayName = "EverydaySpendSheet";

const styles = StyleSheet.create({
  head: { gap: 3 },
  card: { gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  grow: { flex: 1, gap: 1 },
  note: { lineHeight: 17 },
});

export default EverydaySpendSheet;
