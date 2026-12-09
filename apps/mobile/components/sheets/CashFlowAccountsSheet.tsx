import { forwardRef } from "react";
import { StyleSheet, View } from "react-native";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { CashFlowPayload } from "@save-n-spend/types";
import AppSheet from "./AppSheet";
import Card from "@/components/data/Card";
import { AppText } from "@/components/ui/AppText";
import Caps from "@/components/ui/Caps";
import Money from "@/components/ui/Money";
import formatMoney, { formatBalance, usePrivacyMask } from "@/lib/money";
import { spacing } from "@/theme";

type Props = { accounts: NonNullable<CashFlowPayload["accounts"]> | undefined; startBalance: number };

// "Which accounts count" (CF-3 a, cf-accounts-sheet): the rule is the account type, so the
// sheet says what counts, what is left out with its amount, and how to bring a card bill in.
const CashFlowAccountsSheet = forwardRef<BottomSheetModal, Props>(({ accounts, startBalance }, ref) => {
  usePrivacyMask();
  const left = accounts?.left;
  const groups = left ? [
    { key: "cards", label: "Credit cards", count: left.cards.count, amount: `${formatMoney(Math.abs(left.cards.balance))}${left.cards.balance < 0 ? " owed" : ""}`, note: "Paid from the bank later. Add each card's bill on Bills to count it on its day." },
    { key: "investments", label: "Investments", count: left.investments.count, amount: formatMoney(left.investments.balance), note: "Not spendable until you redeem." },
    { key: "people", label: "People", count: left.people.count, amount: left.people.balance >= 0 ? `${formatMoney(left.people.balance)} owed to you` : `${formatMoney(-left.people.balance)} you owe`, note: "No day to expect it on." },
  ].filter((g) => g.count > 0) : [];

  return (
    <AppSheet ref={ref} scrollable>
      <View style={styles.head}>
        <AppText size="md" weight="black">Which accounts count</AppText>
        <AppText size="xs" color="inkDim">Money you can spend today: bank, cash and wallets.</AppText>
      </View>
      <View style={styles.between}>
        <Caps>{`Counted · ${accounts?.counted.length ?? 0}`}</Caps>
        <Money value={startBalance} size="sm" weight="black" align="right" />
      </View>
      <Card style={styles.list}>
        {(accounts?.counted ?? []).map((a) => (
          <View key={a._id} style={styles.row}>
            <AppText size="sm" weight="bold" numberOfLines={1} style={styles.grow}>{a.name}</AppText>
            <AppText size="sm" weight="black">{formatBalance(a.balance, a.type)}</AppText>
          </View>
        ))}
      </Card>
      {groups.length > 0 && (
        <>
          <Caps>Not counted</Caps>
          <Card style={styles.list}>
            {groups.map((g) => (
              <View key={g.key} style={styles.group}>
                <View style={styles.row}>
                  <AppText size="sm" weight="bold" style={styles.grow}>{`${g.label} · ${g.count}`}</AppText>
                  <AppText size="sm" weight="black">{g.amount}</AppText>
                </View>
                <AppText size="xs" color="inkDim" style={styles.note}>{g.note}</AppText>
              </View>
            ))}
          </Card>
        </>
      )}
      <AppText size="xs" color="inkDim" style={styles.note}>A bill or SIP paid from a card still shows on its day, but isn't taken off.</AppText>
    </AppSheet>
  );
});

CashFlowAccountsSheet.displayName = "CashFlowAccountsSheet";

const styles = StyleSheet.create({
  head: { gap: 3 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  list: { gap: spacing.sm, paddingVertical: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  group: { gap: 2 },
  grow: { flex: 1 },
  note: { lineHeight: 17 },
});

export default CashFlowAccountsSheet;
