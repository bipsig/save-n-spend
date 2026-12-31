import { useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { CashFlowDay, CashFlowItem, CashFlowLastIncome, ExpectedIncome } from "@save-n-spend/types";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import Card from "@/components/data/Card";
import CashFlowChanges from "@/components/data/CashFlowChanges";
import CashFlowMonthGrid, { KIND_COLOR } from "@/components/charts/CashFlowMonthGrid";
import CashFlowAccountsSheet from "@/components/sheets/CashFlowAccountsSheet";
import ConfirmSheet from "@/components/sheets/ConfirmSheet";
import EditAccountSheet from "@/components/sheets/EditAccountSheet";
import EditBillSheet from "@/components/sheets/EditBillSheet";
import EverydaySpendSheet from "@/components/sheets/EverydaySpendSheet";
import ExpectIncomeSheet from "@/components/sheets/ExpectIncomeSheet";
import Money from "@/components/ui/Money";
import Icon from "@/components/ui/Icon";
import Button from "@/components/ui/Button";
import PressableScale from "@/components/ui/PressableScale";
import { AppText } from "@/components/ui/AppText";
import Caps from "@/components/ui/Caps";
import ChartLegend from "@/components/ui/ChartLegend";
import EmptyState from "@/components/states/EmptyState";
import ScreenStates from "@/components/states/ScreenStates";
import SkeletonState from "@/components/states/SkeletonState";
import { dayLabel, useCashFlow, useCountOneOffs } from "@/lib/cashFlow";
import { belowZeroReason, emptyMonth, firstGuessDays, hero, incomeCard, itemMeta, legendFor, pageState, waterfall, type Fmt } from "@/lib/cashFlowView";
import { dismissRecurring } from "@/lib/recurring";
import formatMoney, { usePrivacyMask } from "@/lib/money";
import { count } from "@/lib/format/count";
import { formatCalendar, MONTHS_LONG } from "@/lib/format/date";
import { useOnlineGate } from "@/lib/onlineGate";
import { screenTitles } from "@/data/menu";
import { toast } from "@/store/toast";
import type { IconName } from "@/lib/icons";
import { colors, radius, spacing, withAlpha } from "@/theme";

const ICON: Record<CashFlowItem["kind"], IconName> = { bill: "bills", sip: "investments", income: "income" };
const KIND_LABEL: Record<CashFlowItem["kind"], string> = { bill: "Bill", sip: "SIP", income: "Income" };

const monthTitle = (month: string): string => (month ? formatCalendar(month, "monthLong") : "");
const monthName = (month: string): string => (month ? MONTHS_LONG[Number(month.slice(5, 7)) - 1] : "");
// Read on every render, so a figure follows the privacy mask the screen subscribes to.
const fmt: Fmt = { day: dayLabel, money: (p) => formatMoney(p) };

const ItemRow = ({ item, onPress }: { item: CashFlowItem; onPress: () => void }) => {
  const incoming = item.kind === "income";
  const counted = item.counted !== false;
  return (
    <PressableScale onPress={onPress} scaleTo={0.98} style={styles.item}>
      <View style={[styles.itemBar, { backgroundColor: KIND_COLOR[item.kind] }, !counted && styles.itemBarOff]} />
      <Icon name={ICON[item.kind]} size={16} color="inkDim" />
      <View style={styles.itemText}>
        <AppText size="sm" weight="bold" numberOfLines={1}>{item.name}</AppText>
        <AppText size="xs" color={item.overdue ? "danger" : "inkDim"} numberOfLines={2}>{itemMeta(item)}</AppText>
      </View>
      <Money value={incoming ? item.amount : -item.amount} sign="always" size="sm" weight="black" color={!counted ? "inkDim" : incoming ? "success" : "ink"} align="right" />
    </PressableScale>
  );
};

// What's coming in and going out between now and the end of next month, and what that leaves
// in the bank each day (Layout A, "story first"): when it first goes below zero and why, what
// adds up to the end of the projection, then the calendar. Bills and SIPs land on their due
// days, income on the day it usually arrives or the day the user said to expect it, and
// typical everyday spending is taken off every day in between.
const CashFlowScreen = () => {
  usePrivacyMask();
  const router = useRouter();
  const [countOneOffs, setCountOneOffs] = useCountOneOffs();
  const cashFlow = useCashFlow(countOneOffs);
  const { data, refetch } = cashFlow;
  const state = { ...cashFlow, hasData: data !== null };
  const gate = useOnlineGate("");

  const byDate = useMemo(() => new Map((data?.days ?? []).map((d) => [d.date, d])), [data]);
  const todayKey = data?.days[0]?.date ?? "";
  const endKey = data?.days[data.days.length - 1]?.date ?? "";
  const months = useMemo(() => [...new Set((data?.days ?? []).map((d) => d.date.slice(0, 7)))], [data]);
  const [monthIndex, setMonthIndex] = useState(0);
  const month = months[Math.min(monthIndex, Math.max(months.length - 1, 0))] ?? "";
  const firstBelow = data?.firstBelowZero !== undefined ? data.firstBelowZero : (data?.days.find((d) => d.balance < 0) ?? null);

  // Today by default; the grid opens on the selected day's month.
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked && byDate.has(picked) ? picked : todayKey;
  const selectedDay = byDate.get(selected);

  const agenda = (data?.days ?? []).filter((d) => d.date.startsWith(month) && (d.items.length > 0 || d.date === firstBelow?.date));

  const accountsRef = useRef<BottomSheetModal>(null);
  const everydayRef = useRef<BottomSheetModal>(null);
  const expectRef = useRef<BottomSheetModal>(null);
  const notRegularRef = useRef<BottomSheetModal>(null);
  const incomeRef = useRef<BottomSheetModal>(null);
  const addAccountRef = useRef<BottomSheetModal>(null);
  const addBillRef = useRef<BottomSheetModal>(null);
  const [incomeItem, setIncomeItem] = useState<CashFlowItem | null>(null);
  const [expecting, setExpecting] = useState<{ income: ExpectedIncome | null; lastSeen: CashFlowLastIncome | null }>({ income: null, lastSeen: null });

  // Paging months moves the selection with it — to a given day, else that month's first busy
  // day, else its first projected day — so the day card never describes another month.
  const goToMonth = (index: number, day?: string) => {
    const target = months[index];
    if (!target) return;
    setMonthIndex(index);
    const inMonth = (data?.days ?? []).filter((d) => d.date.startsWith(target));
    setPicked(day ?? (inMonth.find((d) => d.items.length > 0) ?? inMonth[0])?.date ?? null);
  };
  const goToDay = (day: string) => goToMonth(months.indexOf(day.slice(0, 7)), day);

  const openExpect = (income: ExpectedIncome | null, lastSeen: CashFlowLastIncome | null) => {
    setExpecting({ income, lastSeen });
    expectRef.current?.present();
  };

  const openItem = (item: CashFlowItem) => {
    if (item.kind !== "income") {
      router.push("/bills");
      return;
    }
    const expected = item.expectedIncomeId && data?.income?.expected.find((e) => e._id === item.expectedIncomeId);
    if (expected) {
      openExpect(expected, null);
      return;
    }
    setIncomeItem(item);
    incomeRef.current?.present();
  };

  const page = data ? pageState(data) : "projection";
  const card = data ? incomeCard(data, fmt) : null;
  const changes = data ? waterfall(data, fmt) : null;
  const legend = data ? legendFor(data.days, month) : { kinds: [], belowZero: false };
  const empty = data ? emptyMonth(data.days, month, todayKey, fmt) : null;
  const guess = data ? firstGuessDays(data) : null;
  const countedAccounts = data?.accounts?.counted.length;

  const accountsLine = (
    <PressableScale onPress={() => accountsRef.current?.present()} scaleTo={0.98} style={styles.which} accessibilityRole="button" accessibilityLabel="Which accounts count">
      <View style={styles.whichText}>
        <Icon name="info" size={15} color="inkDim" />
        <AppText size="xs" color="inkDim">{countedAccounts !== undefined ? `Bank, cash and wallets · ${count(countedAccounts, "account")}` : "Bank, cash and wallets"}</AppText>
      </View>
      <View style={styles.whichText}>
        <AppText size="xs" weight="black" color="primary">Which</AppText>
        <Icon name="chevronRight" size={16} color="primary" />
      </View>
    </PressableScale>
  );

  return (
    <ScreenScaffold title={screenTitles.cashFlow} back states={state}>
      <ScreenStates
        state={state}
        skeleton={
          <View style={styles.stack}>
            <SkeletonState height={190} borderRadius={radius.lg} />
            <SkeletonState height={120} borderRadius={radius.lg} />
            <SkeletonState height={220} borderRadius={radius.lg} />
          </View>
        }
      >
        {() => data && (
        <>
          {page === "noAccounts" ? (
            <EmptyState
              icon="wallet"
              title="Add a bank account first"
              subtitle="Cash flow starts from the money you can spend today: bank, cash and wallets. Cards, investments and people aren't counted."
              actionLabel="Add an account"
              onAction={() => addAccountRef.current?.present()}
            />
          ) : (
          <>
          <Card style={styles.card}>
            <Caps>In your accounts today</Caps>
            {/* One line, shrinking to fit: at the largest sizes the figure broke inside the number (gaps row 312). */}
            <Money value={data.startBalance} size="xl" weight="black" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={2} />
            {page === "projection" && (() => {
              const h = hero(data, fmt);
              const bad = h.tone === "danger";
              return (
                <View style={[styles.note, { backgroundColor: withAlpha(bad ? colors.danger : colors.success, 0.12), borderColor: withAlpha(bad ? colors.danger : colors.success, 0.35) }]}>
                  <Icon name={bad ? "alert" : "check"} size={18} color={bad ? "danger" : "success"} />
                  <View style={styles.noteText}>
                    <AppText size="sm" weight="black">{h.title}</AppText>
                    <AppText size="xs" color="inkDim">{h.detail}</AppText>
                  </View>
                </View>
              );
            })()}
            {guess !== null && (
              <AppText size="xs" color="inkDim" style={styles.lines}>
                {`Everyday spending is a first guess from ${count(guess, "day")}. It settles once you've logged two weeks.`}
              </AppText>
            )}
            {page === "projection" && (
              <View style={styles.split}>
                <View style={styles.splitCell}>
                  <Caps>Lowest</Caps>
                  <Money value={data.lowest.balance} size="sm" weight="black" color={data.lowest.balance < 0 ? "danger" : "ink"} />
                  <AppText size="xs" color="inkDim">{dayLabel(data.lowest.date)}</AppText>
                </View>
                <View style={styles.splitDivider} />
                <View style={styles.splitCell}>
                  <Caps>{`End of ${monthName(months[months.length - 1] ?? month)}`}</Caps>
                  <Money value={data.endBalance} size="sm" weight="black" color={data.endBalance < 0 ? "danger" : "ink"} />
                </View>
              </View>
            )}
            <View style={styles.hair} />
            {accountsLine}
          </Card>

          {page === "nothing" && (
            <EmptyState
              icon="date"
              title="Nothing to project yet"
              subtitle="Add your bills and SIPs, and say when your income comes in. Everyday spending is worked out once you've logged two weeks."
              actionLabel="Add a bill"
              onAction={() => addBillRef.current?.present()}
              secondaryLabel="Expect an income"
              onSecondary={() => openExpect(null, null)}
            />
          )}

          {page === "projection" && card && data.income?.lastSeen && (
            <Card style={[styles.card, styles.incomeCard]}>
              <View style={styles.incomeHead}>
                <Icon name="income" size={18} containerSize={34} containerRadius={11} container="square" gradient="orange" />
                <View style={styles.noteText}>
                  <AppText size="sm" weight="black">No income expected</AppText>
                  <AppText size="xs" color="inkDim">{card.until}</AppText>
                </View>
              </View>
              <AppText size="xs" color="inkSecondary" style={styles.lines}>{card.body}</AppText>
              <View style={styles.buttons}>
                <Button label="Expect it monthly" size="sm" pill disabled={!gate.allowed} onPress={() => openExpect(null, data.income!.lastSeen)} />
                <Button label="It's not regular" size="sm" pill variant="secondary" disabled={!gate.allowed} onPress={() => notRegularRef.current?.present()} />
              </View>
              {!gate.allowed && gate.hint && <AppText size="xs" color="inkDim">{gate.hint}.</AppText>}
            </Card>
          )}

          {page === "projection" && changes && <CashFlowChanges title={changes.title} rows={changes.rows} onEveryday={() => everydayRef.current?.present()} />}

          {page === "projection" && (
          <>
          <Card style={styles.card}>
            <View style={styles.monthBar}>
              <PressableScale
                onPress={() => goToMonth(Math.max(0, monthIndex - 1))}
                disabled={monthIndex === 0}
                scaleTo={0.9}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Previous month"
              >
                <Icon name="chevronLeft" size={22} color={monthIndex === 0 ? "inkDim" : "ink"} />
              </PressableScale>
              {/* Held at 2x: at AX5 "December" broke inside the word between the arrows (SNS-296). */}
              <AppText size="md" weight="black" maxFontSizeMultiplier={2}>{monthTitle(month)}</AppText>
              <PressableScale
                onPress={() => goToMonth(Math.min(months.length - 1, monthIndex + 1))}
                disabled={monthIndex >= months.length - 1}
                scaleTo={0.9}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Next month"
              >
                <Icon name="chevronRight" size={22} color={monthIndex >= months.length - 1 ? "inkDim" : "ink"} />
              </PressableScale>
            </View>

            <CashFlowMonthGrid month={month} days={byDate} todayKey={todayKey} selected={selected} onSelect={setPicked} firstBelowZero={firstBelow?.date ?? null} />

            {(legend.kinds.length > 0 || legend.belowZero) && (
              <ChartLegend
                style={styles.legend}
                items={[
                  ...legend.kinds.map((k) => ({ label: KIND_LABEL[k], color: KIND_COLOR[k] })),
                  ...(legend.belowZero ? [{ label: "Below zero", color: colors.danger }] : []),
                ]}
              />
            )}
            {empty && (
              <View style={styles.emptyMonth}>
                <AppText size="xs" color="inkDim" style={styles.center}>{empty.line}</AppText>
                {empty.next && (
                  <PressableScale onPress={() => goToDay(empty.next!.date)} scaleTo={0.97} accessibilityRole="button" accessibilityHint="Pages to that day">
                    <AppText size="xs" color="inkDim" style={styles.center}>
                      {empty.next.label} <AppText size="xs" weight="black" color="primary">›</AppText>
                    </AppText>
                  </PressableScale>
                )}
              </View>
            )}
          </Card>

          {selectedDay && <DayCard day={selectedDay} isToday={selected === todayKey} dailySpend={data.dailySpend} onItem={openItem} />}

          {agenda.length > 0 && (
            <View style={styles.stack}>
              <Caps header>{`Coming up in ${monthName(month)}`}</Caps>
              {agenda.map((d) => {
                const first = d.date === firstBelow?.date;
                return (
                  <PressableScale key={d.date} onPress={() => setPicked(d.date)} scaleTo={0.98} accessibilityState={{ selected: d.date === selected }}>
                    <Card style={[styles.agendaDay, first && styles.agendaFirst, d.date === selected && styles.agendaSelected]}>
                      <View style={styles.agendaHead}>
                        <Caps color={first ? "danger" : "inkDim"}>{`${d.date === todayKey ? "Today" : dayLabel(d.date)}${first ? " · below zero" : ""}`}</Caps>
                        <Money value={d.balance} size="xs" weight="bold" color={d.balance < 0 ? "danger" : "inkDim"} align="right" />
                      </View>
                      {first && <AppText size="xs" color="inkDim">{belowZeroReason(d)}</AppText>}
                      {d.items.map((it, i) => <ItemRow key={i} item={it} onPress={() => openItem(it)} />)}
                    </Card>
                  </PressableScale>
                );
              })}
            </View>
          )}
          </>
          )}
          </>
          )}
        </>
        )}
      </ScreenStates>

      <CashFlowAccountsSheet ref={accountsRef} accounts={data?.accounts} startBalance={data?.startBalance ?? 0} />
      <EverydaySpendSheet ref={everydayRef} data={data} countOneOffs={countOneOffs} onCountOneOffs={setCountOneOffs} />
      <ExpectIncomeSheet ref={expectRef} income={expecting.income} lastSeen={expecting.lastSeen} todayKey={todayKey} endKey={endKey} />
      <EditAccountSheet ref={addAccountRef} account={null} defaultType="bank" />
      <EditBillSheet ref={addBillRef} bill={null} />

      <ConfirmSheet
        ref={notRegularRef}
        icon="income"
        tone="primary"
        title="Not a regular income?"
        body={`${data?.income?.lastSeen?.suggestion.name ?? "This"} won't be offered here again. You can still expect an income from the calendar's empty page or any income's row.`}
        confirmLabel="It's not regular"
        cancelLabel="Keep it"
        needsConnection
        onConfirm={async () => {
          const last = data?.income?.lastSeen;
          if (!last) return;
          try {
            await dismissRecurring(last.key);
            await refetch();
          }
          catch (err) {
            toast.fromError(err, "Couldn't save that");
          }
        }}
      />

      <ConfirmSheet
        ref={incomeRef}
        icon="income"
        tone="primary"
        title={`Not a regular income?`}
        body={`${incomeItem?.name ?? "This"} has come in about once a month, so it's expected here. If it won't keep coming, hide it and it'll stop being counted.`}
        confirmLabel="Hide it"
        needsConnection
        cancelLabel="Keep it"
        onConfirm={async () => {
          if (!incomeItem?.patternKey) return;
          await dismissRecurring(incomeItem.patternKey);
          toast.info(`${incomeItem.name} won't be expected anymore`);
          // A dismissal only refreshes the recurring reads (lib/query/invalidate.ts), and
          // the projection is built from those patterns.
          await refetch();
        }}
      />
    </ScreenScaffold>
  );
};

const DayCard = ({ day, isToday, dailySpend, onItem }: {
  day: CashFlowDay;
  isToday: boolean;
  dailySpend: number;
  onItem: (item: CashFlowItem) => void;
}) => (
  <Card style={styles.card}>
    <View style={styles.agendaHead}>
      <AppText size="sm" weight="black">{isToday ? "Today" : dayLabel(day.date)}</AppText>
      <View style={styles.dayBalance}>
        <AppText size="xs" color="inkDim">Projected</AppText>
        <Money value={day.balance} size="sm" weight="black" color={day.balance < 0 ? "danger" : "ink"} align="right" />
      </View>
    </View>
    {day.items.length > 0
      ? day.items.map((it, i) => <ItemRow key={i} item={it} onPress={() => onItem(it)} />)
      : (
        <AppText size="xs" color="inkDim">
          {dailySpend === 0
            ? "Nothing scheduled."
            : isToday
              ? `Nothing scheduled. From tomorrow, about ${formatMoney(dailySpend)} a day of everyday spending.`
              : `Nothing scheduled — just about ${formatMoney(dailySpend)} of everyday spending.`}
        </AppText>
      )}
  </Card>
);

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  card: { gap: spacing.sm },
  note: { flexDirection: "row", alignItems: "flex-start", gap: 10, padding: spacing.md, borderRadius: radius.md, borderWidth: 1 },
  noteText: { flex: 1, gap: 2 },
  lines: { lineHeight: 18 },
  split: { flexDirection: "row" },
  splitCell: { flex: 1, gap: 2 },
  splitDivider: { width: 1, backgroundColor: "rgba(255,255,255,0.08)", marginHorizontal: spacing.md },
  hair: { height: 1, backgroundColor: "rgba(255,255,255,0.08)" },
  which: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  whichText: { flexDirection: "row", alignItems: "center", gap: 4 },
  incomeCard: { borderColor: withAlpha(colors.warning, 0.45) },
  incomeHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  monthBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: spacing.xs },
  legend: { justifyContent: "center", paddingTop: spacing.xs },
  emptyMonth: { paddingTop: spacing.sm, gap: 2 },
  center: { textAlign: "center", lineHeight: 18 },
  agendaDay: { gap: spacing.sm },
  agendaFirst: { borderColor: withAlpha(colors.danger, 0.5) },
  agendaSelected: { borderColor: withAlpha(colors.primary, 0.55) },
  agendaHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  dayBalance: { alignItems: "flex-end" },
  item: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 4 },
  itemBar: { width: 3, alignSelf: "stretch", borderRadius: 2 },
  itemBarOff: { opacity: 0.4 },
  itemText: { flex: 1, gap: 1 },
});

export default CashFlowScreen;
