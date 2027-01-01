import { useEffect, useRef, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { CoverItem, ITransaction } from "@save-n-spend/types";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import Card from "@/components/data/Card";
import TransactionDetailSheet from "@/components/sheets/TransactionDetailSheet";
import { AppText } from "@/components/ui/AppText";
import Caps from "@/components/ui/Caps";
import Icon from "@/components/ui/Icon";
import Money from "@/components/ui/Money";
import PressableScale from "@/components/ui/PressableScale";
import EmptyState from "@/components/states/EmptyState";
import ScreenStates from "@/components/states/ScreenStates";
import SkeletonState from "@/components/states/SkeletonState";
import { useCategoryById } from "@/lib/categories";
import { listLine } from "@/lib/cover";
import { fetchTransaction, useCover } from "@/lib/coverApi";
import { formatCalendar } from "@/lib/format/date";
import { usePrivacyMask } from "@/lib/money";
import { stacksAction } from "@/lib/screenStates";
import type { IconName } from "@/lib/icons";
import { screenTitles } from "@/data/menu";
import { toast } from "@/store/toast";
import type { ColorToken } from "@/theme";
import { radius, spacing } from "@/theme";

const fmt = { weekday: (d: string) => formatCalendar(d, "weekday"), dayYear: (d: string) => formatCalendar(d, "dayYear") };

// Held at 2x, as a transaction row is: past it the title and date shrank to nothing beside the amount.
const ROW_MAX_SCALE = 2;

const Row = ({ item, today, onPress }: { item: CoverItem; today: string; onPress: () => void }) => {
  const category = useCategoryById(item.transaction.category);
  const line = listLine(item, today, fmt);
  const expired = line.tone === "dim" || item.focus.kind === "returned";
  const large = stacksAction(useWindowDimensions().fontScale);
  const amount = <Money value={item.transaction.amount} size="sm" weight="black" align={large ? "left" : "right"} color={expired ? "inkDim" : "ink"} numberOfLines={large ? 1 : undefined} adjustsFontSizeToFit={large} maxFontSizeMultiplier={ROW_MAX_SCALE} />;
  return (
    <PressableScale onPress={onPress} scaleTo={0.98} style={styles.row} accessibilityRole="button" accessibilityHint="Opens the purchase">
      <Icon name={(category?.icon ?? "receipt") as IconName} size={16} containerSize={34} containerRadius={11} container="square" gradient={(category?.color ?? "accent") as ColorToken} />
      <View style={styles.rowText}>
        <AppText size="sm" weight="bold" numberOfLines={large ? undefined : 1} maxFontSizeMultiplier={ROW_MAX_SCALE}>{item.transaction.title ?? "Purchase"}</AppText>
        <AppText size="xs" weight={line.tone === "dim" ? "regular" : "semibold"} color={line.tone === "dim" ? "inkDim" : line.tone} numberOfLines={large ? undefined : 1} maxFontSizeMultiplier={ROW_MAX_SCALE}>{line.text}</AppText>
        {large && amount}
      </View>
      {!large && amount}
    </PressableScale>
  );
};

// More › Warranties & returns (W-4): purchases with a return or warranty date, in Lapsing soon
// (a return closing within 7 days, a warranty within 30), Covered and Expired. Each row opens
// its purchase. `?txn=<id>` (a reminder's link) opens that purchase straight away.
const WarrantiesScreen = () => {
  usePrivacyMask();
  const router = useRouter();
  const q = useCover();
  const { data } = q;
  const state = { ...q, hasData: data != null };
  const detailRef = useRef<BottomSheetModal>(null);
  const [open, setOpen] = useState<ITransaction | null>(null);
  const { txn } = useLocalSearchParams<{ txn?: string }>();
  // From AX1 the three counts go one under another, caption beside its count: three across,
  // "Covered" broke inside the word.
  const large = stacksAction(useWindowDimensions().fontScale);

  const show = async (id: string) => {
    try {
      setOpen(await fetchTransaction(id));
      detailRef.current?.present();
    }
    catch (err) {
      toast.fromError(err, "Couldn't open that purchase");
    }
  };
  useEffect(() => { if (txn) void show(txn); }, [txn]);

  const groups = data ? [
    { key: "soon", label: "Lapsing soon", items: data.soon },
    { key: "covered", label: "Covered", items: data.covered },
    { key: "expired", label: "Expired", items: data.expired },
  ] : [];
  const empty = !!data && groups.every((g) => g.items.length === 0);

  return (
    <ScreenScaffold title={screenTitles.cover} back states={state}>
      <ScreenStates state={state} skeleton={<View style={styles.stack}><SkeletonState height={70} borderRadius={radius.lg} /><SkeletonState height={220} borderRadius={radius.lg} /></View>}>
        {() => data && (empty ? (
          <EmptyState
            icon="shield"
            title="Nothing covered yet"
            subtitle="Add a return or warranty date to a purchase, from Add transaction or its details. It shows here with a reminder before it closes."
            actionLabel="Add a purchase"
            onAction={() => router.push("/add-transaction")}
          />
        ) : (
          <>
            <View style={[styles.tiles, large && styles.tilesStacked]}>
              {groups.map((g) => (
                <Card key={g.key} style={[styles.tile, large && styles.tileStacked]}>
                  {/* Small three across: at the default size on an SE "Covered" broke as "Covere / d". */}
                  <Caps size={large ? "md" : "sm"}>{g.key === "soon" ? "Soon" : g.label}</Caps>
                  <AppText size="lg" weight="black" color={g.key === "soon" && g.items.length > 0 ? "warning" : g.key === "expired" ? "inkDim" : "ink"} maxFontSizeMultiplier={ROW_MAX_SCALE}>{String(g.items.length)}</AppText>
                </Card>
              ))}
            </View>
            {groups.filter((g) => g.items.length > 0).map((g) => (
              <View key={g.key} style={styles.stack}>
                <Caps header>{g.label}</Caps>
                <Card style={styles.list}>
                  {g.items.map((item) => <Row key={item.transaction._id} item={item} today={data.today} onPress={() => void show(item.transaction._id)} />)}
                </Card>
              </View>
            ))}
            {data.expired.length > 0 && <AppText size="xs" color="inkDim" style={styles.center}>Expired ones drop off a year after they end.</AppText>}
          </>
        ))}
      </ScreenStates>
      <TransactionDetailSheet ref={detailRef} transaction={open} onCommitted={() => void q.refetch()} />
    </ScreenScaffold>
  );
};

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  tiles: { flexDirection: "row", gap: spacing.sm },
  tilesStacked: { flexDirection: "column" },
  tile: { flex: 1, gap: 2 },
  tileStacked: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md },
  list: { paddingVertical: spacing.xs },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 10 },
  rowText: { flex: 1, gap: 2 },
  center: { textAlign: "center" },
});

export default WarrantiesScreen;
