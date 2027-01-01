import { FlatList, StyleSheet, View, useWindowDimensions } from "react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { ITransaction } from "@save-n-spend/types";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import { useScreenRefresh } from "@/components/shell/ScreenRefresh";
import GradientCard from "@/components/shell/GradientCard";
import TransactionRow from "@/components/rows/TransactionRow";
import TransactionDetailSheet from "@/components/sheets/TransactionDetailSheet";
import FailedTransactionSheet from "@/components/sheets/FailedTransactionSheet";
import ActivityFiltersSheet, { TYPES, type TypeKey } from "@/components/sheets/ActivityFiltersSheet";
import ExportSheet from "@/components/sheets/ExportSheet";
import type { ExportSheetHandle } from "@/components/sheets/ReportExportSheet";
import { AppText } from "@/components/ui/AppText";
import Caps from "@/components/ui/Caps";
import Search from "@/components/ui/Search";
import Icon from "@/components/ui/Icon";
import PressableScale from "@/components/ui/PressableScale";
import SegmentedControl from "@/components/ui/SegmentedControl";
import PeriodNav from "@/components/ui/PeriodNav";
import Fab from "@/components/ui/Fab";
import ListEnd from "@/components/ui/ListEnd";
import EmptyState from "@/components/states/EmptyState";
import ErrorState from "@/components/states/ErrorState";
import SkeletonState from "@/components/states/SkeletonState";
import { usePrivacyMask } from "@/lib/money";
import { screenTitles } from "@/data/menu";
import { useCategories } from "@/lib/categories";
import { useTransactionFeed, useTransactionSummary } from "@/lib/transactions";
import { filterSummary } from "@/lib/transactionQuery";
import { useAccountStore } from "@/store/accounts";
import { RANGES, rangeBounds, rangeLabel, rangeNavLabel, isRangeKey, type RangeKey } from "@/lib/dateRange";
import { dayHeaderLabel, monthHeaderLabel } from "@/lib/activityHeaders";
import { dayKey, monthKeyOf, useAppZone } from "@/lib/zone";
import { useOutbox, usePendingRows } from "@/store/outbox";
import { useVisible } from "@/lib/undo";
import { colors, radius, spacing, withAlpha } from "@/theme";
import { signTone } from "@/lib/signTone";
import { listView, stacksAction } from "@/lib/screenStates";
import Money from "@/components/ui/Money";
import type { ColorToken } from "@/theme";

// A flat feed row is either a transaction or a group header injected between days
// (and a heavier month break when the list spans months).
type ListRow =
  | { kind: "month"; key: string; label: string }
  | { kind: "day"; key: string; label: string }
  | { kind: "txn"; key: string; tx: ITransaction; pending: boolean; failed: boolean };

const DayHeader = ({ label }: { label: string }) => (
  <Caps header style={styles.dayHeader}>
    {label}
  </Caps>
);

const MonthDivider = ({ label }: { label: string }) => (
  <View style={styles.monthDivider}>
    <View style={styles.monthLine} />
    <Caps header>{label}</Caps>
    <View style={styles.monthLine} />
  </View>
);

// Spec month summary: violet-tinted glass · caps range label · 18/800 totals ·
// hairline · net savings in pale green. Driven by the range aggregate, not the page.
const SummaryCard = ({
  label,
  income,
  expense,
  savings,
  blank = false,
}: {
  label: string;
  income: number;
  expense: number;
  savings: number;
  /** No figure to show: the totals for THIS label haven't arrived yet, or the list is
   *  transfers only, which are never income or expense. A dash rather than money the card
   *  doesn't describe — and it holds the space the number will occupy, so nothing reflows. */
  blank?: boolean;
}) => {
  // From AX1 the figures go under their labels, one a line, and shrink to fit: side by side they
  // ran off the card.
  const large = stacksAction(useWindowDimensions().fontScale);
  const fit = large ? { numberOfLines: 1, adjustsFontSizeToFit: true, maxFontSizeMultiplier: 2 } : {};
  const figure = (paise: number, opts: { color?: ColorToken; align?: "left" | "right" } = {}) =>
    blank
      ? <AppText size="lg" weight="black">—</AppText>
      : <Money value={paise} size="lg" weight="black" color={opts.color} align={large ? "left" : opts.align} {...fit} />;

  return (
    <GradientCard gradient="brand" style={styles.summary}>
      <Caps>{label}</Caps>

      <View style={[styles.summaryRow, large && styles.summaryStacked]}>
        <View style={styles.summaryCol}>
          <AppText color="inkDim" size="xs" maxFontSizeMultiplier={2}>
            Total income
          </AppText>
          {figure(income)}
        </View>

        <View style={[styles.summaryCol, !large && styles.summaryColRight]}>
          <AppText color="inkDim" size="xs" maxFontSizeMultiplier={2}>
            Total expenses
          </AppText>
          {figure(expense, { align: "right" })}
        </View>
      </View>

      <View style={styles.summaryDivider} />

      <View style={[styles.netRow, large && styles.summaryStacked]}>
        <AppText color="inkDim" size="xs" maxFontSizeMultiplier={2}>
          Net savings
        </AppText>
        {figure(savings, { color: signTone(savings, { neutral: "ink" }), align: "right" })}
      </View>

    </GradientCard>
  );
};

const ActivityScreen = () => {
  usePrivacyMask(); // subscribe: a peek has to re-render the amounts computed below
  const zone = useAppZone(); // subscribe: the zone decides which day each row sits under
  const router = useRouter();
  const [range, setRange] = useState<RangeKey>("month");
  // 0 = current window, -1 = previous, … (never positive — no future).
  const [offset, setOffset] = useState(0);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [activeType, setActiveType] = useState<TypeKey>("all");
  // Single-select, like Type — one parent at a time. Sub-categories are multi-select
  // but scoped to whichever parent is active, so switching parents (or clearing back to
  // null) drops whatever sub-category picks belonged to the previous one.
  const [activeCategory, setActiveCategoryRaw] = useState<string | null>(null);
  const [activeSubCategories, setActiveSubCategories] = useState<string[]>([]);
  const setActiveCategory = (id: string | null) => {
    setActiveCategoryRaw(id);
    setActiveSubCategories([]);
  };
  const toggleSubCategory = (id: string) =>
    setActiveSubCategories((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));
  // Multi-select — an empty array is "no filter".
  const [activeAccounts, setActiveAccounts] = useState<string[]>([]);
  const toggleAccount = (id: string) =>
    setActiveAccounts((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));
  const filtersRef = useRef<BottomSheetModal>(null);
  // How many of Type/Category/Account are narrowed at all — the trigger button's badge.
  // Counts groups touched, not individual picks, so selecting three accounts still reads
  // as "1" rather than a badge that looks alarming. Search doesn't count toward it: it
  // has its own always-visible field.
  const activeFilterCount =
    (activeType !== "all" ? 1 : 0) + (activeCategory !== null ? 1 : 0) + (activeAccounts.length > 0 ? 1 : 0);

  // Search moves server-side, so debounce it — one request per pause, not per key.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 350);
    return () => clearTimeout(timer);
  }, [query]);

  const bounds = useMemo(() => rangeBounds(range, offset), [range, offset]);

  // Switching range type re-anchors to the current window; "all" has no periods
  // to page through.
  const changeRange = (r: RangeKey) => {
    setRange(r);
    setOffset(0);
  };
  const goPrev = () => setOffset((o) => o - 1);
  const goNext = () => setOffset((o) => Math.min(0, o + 1));

  // The category selection goes back to empty with it: the categories on offer are
  // about to be a different set, and a pick that's left the kind it was made in cannot
  // be unmade.
  const changeType = (t: TypeKey) => {
    setActiveType(t);
    setActiveCategory(null);
  };

  // Opened from a dashboard tile ("Income" / "Expenses"), which names the kind and the month
  // its figure was summed over. `focus` is a nonce: without it, tapping the same tile after
  // changing the filter here by hand would arrive with identical params and change nothing.
  // Everything the link doesn't name goes back to its default, so "Expenses this month" never
  // opens on a search or an account picked earlier (gaps row 75).
  const params = useLocalSearchParams<{ type?: string; range?: string; focus?: string }>();
  useEffect(() => {
    const type = TYPES.find((t) => t.key === params.type)?.key;
    const linkedRange = isRangeKey(params.range) ? params.range : undefined;
    if (!type && !linkedRange) return;
    setActiveType(type ?? "all");
    setActiveCategory(null);
    setActiveAccounts([]);
    setQuery("");
    setDebouncedQuery("");
    setRange(linkedRange ?? "month");
    setOffset(0);
  }, [params.type, params.range, params.focus]);

  // Specific sub-categories narrow further than the parent alone; picking none just
  // means "the whole parent" — the server already expands a parent id to its children.
  const categoryFilter = activeSubCategories.length > 0
    ? activeSubCategories
    : activeCategory ? [activeCategory] : undefined;

  // A queued (offline) transaction is always tagged with a specific leaf category, never
  // a bare parent — so matching it against a parent-only filter needs the same "parent
  // implies its children" expansion the server does for the real feed.
  const categories = useCategories();
  const matchesCategoryFilter = (categoryId: string | null | undefined): boolean => {
    if (!categoryFilter) return true;
    if (!categoryId) return false;
    if (categoryFilter.includes(categoryId)) return true;
    const parent = categories.find((c) => c._id === categoryId)?.parent;
    return !!parent && categoryFilter.includes(parent);
  };

  // One set of filters for the list and the card, so the card totals exactly these rows.
  const feedParams = {
    startDate: bounds.startDate,
    endDate: bounds.endDate,
    category: categoryFilter,
    account: activeAccounts,
    type: activeType === "all" ? undefined : activeType,
    search: debouncedQuery || undefined,
  };
  const feed = useTransactionFeed(feedParams);
  const summary = useTransactionSummary(feedParams);

  // The same filters for the export, with a switch there to drop them (gaps row 72).
  const accountList = useAccountStore((s) => s.list);
  const { startDate: _start, endDate: _end, ...exportParams } = feedParams;
  const exportLabel = filterSummary(exportParams, (id) =>
    categories.find((c) => c._id === id)?.name ?? accountList.find((a) => a._id === id)?.name);
  const exportFilters = exportLabel ? { params: exportParams, label: exportLabel } : null;

  const detailRef = useRef<BottomSheetModal>(null);
  const exportRef = useRef<ExportSheetHandle>(null);
  const failedRef = useRef<BottomSheetModal>(null);
  const [activeTransaction, setActiveTransaction] = useState<ITransaction | null>(null);
  const [activeFailed, setActiveFailed] = useState<{ clientId: string; error: string | null } | null>(null);

  // Queued transactions waiting on this phone — merged into the rows below rather than
  // shown separately, so a quiet Tuesday with one offline entry still reads as one list.
  // One whose server row is listed drops out (lib/pendingRows), as on Home.
  const pending = usePendingRows(feed.items);
  const pendingByClientId = useMemo(() => new Map(pending.map((p) => [p.tx._id, p])), [pending]);
  const pendingTransactions = useMemo(() => pending
    // Same criteria the server-side feed already applies, so a queued transaction only
    // shows up where its synced twin eventually will.
    .filter(({ tx }) => {
      const p = tx as unknown as Record<string, unknown>;
      if (activeType !== "all" && p.type !== activeType) return false;
      if (!matchesCategoryFilter(p.category as string | undefined)) return false;
      // A transfer's destination is `toAccount`, not `account` — same both-sides match
      // as the server's own filter (transactionController.ts's filterTransactions).
      if (
        activeAccounts.length > 0
        && !activeAccounts.includes(p.account as string)
        && !activeAccounts.includes(p.toAccount as string)
      ) return false;
      const occurredAt = p.occurredAt as string | undefined;
      if (occurredAt) {
        const day = dayKey(new Date(occurredAt), zone);
        if (bounds.startDate && day < bounds.startDate) return false;
        if (bounds.endDate && day > bounds.endDate) return false;
      }
      if (debouncedQuery) {
        const title = ((p.title as string | undefined) ?? "").toLowerCase();
        if (!title.includes(debouncedQuery.toLowerCase())) return false;
      }
      return true;
    })
    .map(({ tx }) => tx),
  [pending, activeType, activeCategory, activeSubCategories, categories, activeAccounts, bounds, zone, debouncedQuery]);

  // Hidden the instant delete is confirmed — the real DELETE only fires if the undo
  // grace window elapses undisturbed (see store/pendingDeletes.ts). The pending rows above
  // deliberately still read the unfiltered `feed.items` — outbox dedup and delete state are
  // unrelated, so a deleted-but-not-yet-committed row still counts as synced.
  const visibleFeedItems = useVisible("transaction", feed.items);
  const mergedTransactions = useMemo(() => {
    return pendingTransactions.length === 0
      ? visibleFeedItems
      : [...pendingTransactions, ...visibleFeedItems].sort(
        (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()
      );
  }, [visibleFeedItems, pendingTransactions]);

  // The list is the screen: its rows (live, saved, or kept across a search) decide the state.
  // The totals card shows a dash until its own answer lands, and a failed totals refresh
  // shows the same strip as a failed list refresh.
  const refetchAll = () => Promise.all([feed.refetch(), summary.refetch()]);
  const states = {
    hasData: feed.fetchedAt !== null,
    error: feed.error ?? summary.error,
    refetch: refetchAll,
    refreshing: feed.refreshing || summary.refreshing,
    fetchedAt: feed.fetchedAt !== null && summary.fetchedAt !== null ? Math.min(feed.fetchedAt, summary.fetchedAt) : feed.fetchedAt,
  };
  const refreshControl = useScreenRefresh(refetchAll);

  const openTransactionDetail = (transaction: ITransaction) => {
    setActiveTransaction(transaction);
    detailRef.current?.present();
  };

  const openFailedSheet = (clientId: string, error: string | null) => {
    setActiveFailed({ clientId, error });
    failedRef.current?.present();
  };

  // Whether an empty list means "nothing here" or "nothing matching what you asked for".
  const narrowed = !!debouncedQuery || activeCategory !== null || activeAccounts.length > 0 || activeType !== "all";

  // Day sections, with a month break when the month rolls over. Only for ranges that can
  // span months (Week/Year/All) — redundant inside a single-month view.
  const showMonths = range !== "day" && range !== "month";
  const listData = useMemo<ListRow[]>(() => {
    const rows: ListRow[] = [];
    let lastDay: string | null = null;
    let lastMonth: string | null = null;
    for (const tx of mergedTransactions) {
      // Cut in the user's zone — what the labels print and what the server counted the
      // day in. Keyed off the DEVICE's day, a 1am purchase abroad opens a second "Today".
      const instant = new Date(tx.occurredAt as string);
      const month = monthKeyOf(instant, zone);
      const day = dayKey(instant, zone);
      if (showMonths && month !== lastMonth) {
        rows.push({ kind: "month", key: `m-${month}`, label: monthHeaderLabel(tx.occurredAt as string, zone) });
        lastMonth = month;
      }
      if (day !== lastDay) {
        rows.push({ kind: "day", key: `d-${day}`, label: dayHeaderLabel(tx.occurredAt as string, zone) });
        lastDay = day;
      }
      const outboxEntry = tx.clientId ? pendingByClientId.get(tx.clientId) : undefined;
      rows.push({
        kind: "txn",
        key: tx._id,
        tx,
        pending: !!outboxEntry && !outboxEntry.failed,
        failed: !!outboxEntry?.failed,
      });
    }
    return rows;
  }, [mergedTransactions, showMonths, zone, pendingByClientId]);

  // From AX1 the range, period and search scroll with the list: pinned, they left an SE about
  // 200 pt for it.
  const large = stacksAction(useWindowDimensions().fontScale);
  const view = listView({ hasData: states.hasData, error: feed.error, pendingCount: pendingTransactions.length });
  const controls = (
    <>
      <SegmentedControl segments={RANGES} value={range} onChange={changeRange} accessibilityLabel="Range" />

      {range !== "all" && (
        <PeriodNav
          label={rangeNavLabel(range, offset)}
          canNext={offset < 0}
          onPrev={goPrev}
          onNext={goNext}
        />
      )}

      {/* Type/Category/Account used to be three stacked rows here, permanently on
          screen whether or not anything was actually narrowed. They now live in one
          sheet reached by this button — same three choices, same live filtering the
          instant a chip is tapped, just not taking up space when nothing's set. */}
      <View style={styles.searchRow}>
        <View style={styles.searchFlex}>
          <Search value={query} onChangeText={setQuery} placeholder="Search transactions" />
        </View>
        <PressableScale
          style={[styles.filterBtn, activeFilterCount > 0 && styles.filterBtnActive]}
          onPress={() => filtersRef.current?.present()}
          scaleTo={0.94}
          accessibilityLabel={activeFilterCount > 0 ? `Filters, ${activeFilterCount} on` : "Filters"}
        >
          <Icon name="filter" size={19} color={activeFilterCount > 0 ? "primary" : "inkDim"} />
          {activeFilterCount > 0 && (
            <View style={styles.filterBadge}>
              <AppText size="xs" weight="black" color="surface" style={styles.filterBadgeText}>
                {activeFilterCount}
              </AppText>
            </View>
          )}
        </PressableScale>
      </View>
    </>
  );

  return (
    <ScreenScaffold
      title={screenTitles.activity}
      scroll={false}
      states={states}
      actions={[{ kind: "export", label: "Export activity", onPress: () => exportRef.current?.present() }]}
      floating={<Fab onPress={() => router.push("/add-transaction")} />}
    >
      {(!large || view === "error") && controls}

      {view === "error" ? (
        <ErrorState message={feed.error ?? undefined} onRetry={feed.refetch} />
      ) : (
        <FlatList
          data={listData}
          keyExtractor={(item) => item.key}
          renderItem={({ item }) =>
            item.kind === "month" ? (
              <MonthDivider label={item.label} />
            ) : item.kind === "day" ? (
              <DayHeader label={item.label} />
            ) : (
              <TransactionRow
                transaction={item.tx}
                pending={item.pending}
                failed={item.failed}
                onPress={
                  item.failed
                    ? () => openFailedSheet(item.tx.clientId!, pendingByClientId.get(item.tx.clientId!)?.error ?? null)
                    // A merely-pending row has nothing to fix yet — nothing to tap into.
                    : item.pending
                      ? undefined
                      : () => openTransactionDetail(item.tx)
                }
              />
            )
          }
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          onEndReached={feed.loadMore}
          onEndReachedThreshold={0.4}
          refreshControl={refreshControl}
          ListHeaderComponent={
            <View style={styles.listHeader}>
            {large && controls}
            <SummaryCard
              label={narrowed ? `${rangeLabel(range, offset)} · Filtered` : rangeLabel(range, offset)}
              income={summary.data?.income ?? 0}
              expense={summary.data?.expenses ?? 0}
              savings={summary.data?.savings ?? 0}
              blank={!summary.data || activeType === "transfer"}
            />
            </View>
          }
          ListFooterComponent={
            // Queued entries with no feed to merge into: they stay listed, the error goes under them.
            view === "pendingAndError" ? <ErrorState message={feed.error ?? undefined} onRetry={feed.refetch} /> : <ListEnd hasMore={feed.hasMore} loadingMore={feed.loadingMore} pagesLoaded={feed.pagesLoaded} failed={!!feed.error && feed.data !== null} onRetry={feed.loadMore} />
          }
          ListEmptyComponent={
            !states.hasData ? (
              <View style={styles.skeletonCol}>
                {Array.from({ length: 6 }).map((_, i) => (
                  <SkeletonState key={i} height={64} borderRadius={radius.md} />
                ))}
              </View>
            ) : (
              <EmptyState
                title={narrowed ? "No matching transactions" : "No transactions yet"}
                subtitle={
                  narrowed
                    // Names the actual term when there is one to name — "try a different
                    // search" reads as generic advice when a category/type filter alone
                    // is what's narrowing the list, so that case keeps the general line.
                    ? debouncedQuery
                      ? `No matches for "${debouncedQuery}".`
                      : "Try a different filter or range."
                    : "Record what you spend and earn, and this becomes your full history."
                }
                // Only the never-recorded-anything case gets a button — the fix for an
                // empty search is a different query, not a new entry.
                {...(!narrowed && {
                  actionLabel: "Add transaction",
                  onAction: () => router.push("/add-transaction"),
                })}
              />
            )
          }
          style={styles.list}
        />
      )}

      <TransactionDetailSheet ref={detailRef} transaction={activeTransaction} />
      <FailedTransactionSheet
        ref={failedRef}
        error={activeFailed?.error ?? null}
        onRetry={() => activeFailed && useOutbox.getState().retry(activeFailed.clientId)}
        onEdit={() => activeFailed && router.push({ pathname: "/add-transaction", params: { draftFrom: activeFailed.clientId } })}
        onDiscard={() => activeFailed && useOutbox.getState().discard(activeFailed.clientId)}
      />
      <ExportSheet ref={exportRef} defaultRange={range} defaultOffset={offset} filters={exportFilters} />
      <ActivityFiltersSheet
        ref={filtersRef}
        activeType={activeType}
        onChangeType={changeType}
        activeCategory={activeCategory}
        onChangeCategory={setActiveCategory}
        activeSubCategories={activeSubCategories}
        onToggleSubCategory={toggleSubCategory}
        activeAccounts={activeAccounts}
        onToggleAccount={toggleAccount}
        onClearAccounts={() => setActiveAccounts([])}
        resultCount={feed.totalDocs}
      />
    </ScreenScaffold>
  );
};

const styles = StyleSheet.create({
  list: {
    flex: 1,
  },
  listHeader: {
    gap: spacing.lg, // the scaffold's rhythm, which the controls had while pinned
  },
  content: {
    paddingBottom: 96, // clear the floating FAB so the last row stays tappable
    gap: spacing.md, // rhythm between rows and their day/month headers
  },
  dayHeader: {
    paddingTop: spacing.xs,
  },
  monthDivider: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  monthLine: {
    flex: 1,
    height: 1,
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  skeletonCol: {
    gap: spacing.lg, // mirror the real list's row rhythm so the swap doesn't jump
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  searchFlex: {
    flex: 1,
  },
  // Reads as a live control once something's set — same violet-tinted border/fill
  // `Chip`'s own selected state uses — rather than a plain settings gear.
  filterBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line,
  },
  filterBtnActive: {
    borderColor: withAlpha(colors.seriesViolet, 0.45),
    backgroundColor: withAlpha(colors.brandLight, 0.14),
  },
  filterBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.bg,
  },
  filterBadgeText: {
    lineHeight: 12,
  },
  summary: {
    gap: 12, // spec .hero gap × device scale
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  summaryCol: {
    gap: 3,
  },
  summaryStacked: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: spacing.sm,
  },
  summaryColRight: {
    alignItems: "flex-end",
  },

  summaryDivider: {
    height: 1,
    backgroundColor: "rgba(255,255,255,0.2)",
  },
  netRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
});

export default ActivityScreen;
