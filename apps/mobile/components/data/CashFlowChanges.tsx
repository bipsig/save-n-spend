import { StyleSheet, View } from "react-native";
import Card from "./Card";
import { AppText } from "@/components/ui/AppText";
import Caps from "@/components/ui/Caps";
import Icon from "@/components/ui/Icon";
import Money from "@/components/ui/Money";
import PressableScale from "@/components/ui/PressableScale";
import { KIND_COLOR } from "@/components/charts/CashFlowMonthGrid";
import type { WaterfallRow } from "@/lib/cashFlowView";
import formatMoney, { usePrivacyMask } from "@/lib/money";
import { colors, spacing, withAlpha } from "@/theme";

const BAR: Record<WaterfallRow["tone"], string> = {
  start: colors.success,
  income: KIND_COLOR.income,
  bill: KIND_COLOR.bill,
  sip: KIND_COLOR.sip,
  everyday: colors.primary,
  end: colors.success,
};

// "What changes by …" (Layout A): today's money, what comes in and goes out over the
// projection, and where it ends, each with a bar sized against the biggest row. The rows add
// up to the end balance to the paisa (the server's `totals`); masked, the bars keep their shape.
const CashFlowChanges = ({ title, rows, onEveryday }: { title: string; rows: WaterfallRow[]; onEveryday: () => void }) => {
  usePrivacyMask();
  return (
    <Card style={styles.card}>
      <Caps header>{title}</Caps>
      <View style={styles.rows}>
        {rows.map((r) => {
          const end = r.tone === "end";
          const color = end && r.amount < 0 ? colors.danger : BAR[r.tone];
          const label = `${r.label}${r.note ? `, ${r.note}` : ""}, ${formatMoney(r.amount, { sign: r.tone === "start" || end ? undefined : "always" })}`;
          return (
            <View key={r.key} style={[styles.row, end && styles.total]} accessible accessibilityLabel={label}>
              <View style={styles.name}>
                <AppText size="sm" weight={end ? "black" : "bold"} numberOfLines={1}>{r.label}</AppText>
                {r.note && <AppText size="xs" color="inkDim" numberOfLines={1}>{r.note}</AppText>}
              </View>
              <View style={styles.track}>
                <View style={[styles.bar, { width: `${Math.round(r.width * 1000) / 10}%`, backgroundColor: color }]} />
              </View>
              <Money
                value={r.amount}
                sign={r.tone === "start" || end ? undefined : "always"}
                size="sm"
                weight="black"
                align="right"
                color={end && r.amount < 0 ? "danger" : r.tone === "income" && r.amount > 0 ? "success" : r.amount === 0 ? "inkDim" : "ink"}
              />
            </View>
          );
        })}
      </View>
      <PressableScale onPress={onEveryday} scaleTo={0.98} style={styles.link} accessibilityRole="button" accessibilityLabel="How everyday spending is worked out">
        <AppText size="xs" color="inkDim">How everyday spending is worked out</AppText>
        <Icon name="chevronRight" size={16} color="primary" />
      </PressableScale>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  rows: { gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  total: { borderTopWidth: 1, borderTopColor: withAlpha(colors.ink, 0.08), paddingTop: spacing.sm },
  name: { width: 96 },
  track: { flex: 1, height: 8, borderRadius: 4, backgroundColor: withAlpha(colors.ink, 0.06), overflow: "hidden" },
  bar: { height: 8, borderRadius: 4 },
  link: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});

export default CashFlowChanges;
