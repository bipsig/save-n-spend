import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { LinearTransition } from "react-native-reanimated";
import { useLocalSearchParams } from "expo-router";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { IBill, RecurringPattern } from "@save-n-spend/types";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import { useScrollToItem } from "@/components/shell/useScrollToItem";
import Card from "@/components/data/Card";
import BillRow from "@/components/rows/BillRow";
import { AppText } from "@/components/ui/AppText";
import Badge from "@/components/ui/Badge";
import Caps from "@/components/ui/Caps";
import EmptyState from "@/components/states/EmptyState";
import ScreenStates from "@/components/states/ScreenStates";
import SkeletonState from "@/components/states/SkeletonState";
import MarkPaidSheet from "@/components/sheets/MarkPaidSheet";
import EditBillSheet, { type BillDraft } from "@/components/sheets/EditBillSheet";
import RecurringSuggestionsSheet from "@/components/sheets/RecurringSuggestionsSheet";
import Icon from "@/components/ui/Icon";
import PressableScale from "@/components/ui/PressableScale";
import ConfirmSheet from "@/components/sheets/ConfirmSheet";
import { usePrivacyMask } from "@/lib/money";
import { count } from "@/lib/format/count";
import { screenTitles } from "@/data/menu";
import type { HeaderAction } from "@/lib/screenHeader";
import { useBills, groupBills, outstandingTotal, isActionable } from "@/lib/bills";
import { bulkConvertToInvestment, dismissRecurring, useRecurringSuggestions } from "@/lib/recurring";
import { useAccountById } from "@/lib/accounts";
import { dayToPicker, startOfToday } from "@/lib/date";
import { toast } from "@/store/toast";
import { deleteTarget, deleteWithUndo, useVisible } from "@/lib/undo";
import { holderFor } from "@/lib/idempotency";
import { radius, spacing } from "@/theme";
import Money from "@/components/ui/Money";
import { errorText } from "@/lib/apiError";

type SectionProps = {
  label: string;
  bills: IBill[];
  onPick: (bill: IBill) => void;
  onEdit: (bill: IBill) => void;
  onDelete: (bill: IBill) => void;
  rowProps: ReturnType<typeof useScrollToItem>["rowProps"];
};

const Section = ({ label, bills, onPick, onEdit, onDelete, rowProps }: SectionProps) => {
  if (bills.length === 0) return null;
  return (
    <View style={styles.section}>
      <Caps header>{label}</Caps>
      {bills.map((bill) => (
        // Every row is editable and deletable, including a paid one: a wrong amount is
        // worth correcting for next cycle, and the row body's own action is what a paid
        // bill has nothing left of.
        <Animated.View key={bill._id} layout={LinearTransition.duration(220)} {...rowProps(bill._id)}>
          <BillRow
            bill={bill}
            onPress={isActionable(bill) ? () => onPick(bill) : undefined}
            onEdit={() => onEdit(bill)}
            onDelete={() => onDelete(bill)}
          />
        </Animated.View>
      ))}
    </View>
  );
};

const BillsScreen = () => {
  usePrivacyMask(); // subscribe: a peek has to re-render the amounts computed below
  const bills = useBills();
  const state = { ...bills, hasData: bills.data !== null };
  // Hidden the instant delete is confirmed — the real DELETE only fires if the undo
  // grace window elapses undisturbed (see store/pendingDeletes.ts).
  const items = useVisible("bill", bills.items);

  const markRef = useRef<BottomSheetModal>(null);
  const editRef = useRef<BottomSheetModal>(null);
  const deleteRef = useRef<BottomSheetModal>(null);
  // Three separate targets, not one "selected bill": the delete confirm has to keep
  // naming its bill while the editor for another is being opened behind it.
  const [active, setActive] = useState<IBill | null>(null);
  const [editing, setEditing] = useState<IBill | null>(null);
  const [removing, setRemoving] = useState<IBill | null>(null);

  const { data: suggestions } = useRecurringSuggestions();
  const suggestionsRef = useRef<BottomSheetModal>(null);
  const convertRef = useRef<BottomSheetModal>(null);
  const [draft, setDraft] = useState<BillDraft | null>(null);
  const [draftPattern, setDraftPattern] = useState<RecurringPattern | null>(null);
  // A SIP just set up from a suggestion, whose past payments can be moved into the holding.
  const [convert, setConvert] = useState<{ pattern: RecurringPattern; toInvestment: string } | null>(null);
  const convertHolding = useAccountById(convert?.toInvestment ?? null);

  // Arriving from the "payments look like they repeat" notification opens the review list.
  const { suggestions: openSuggestions, focus } = useLocalSearchParams<{ suggestions?: string; focus?: string }>();
  // A bill's reminder opens the list scrolled to that bill (gaps row 174).
  const { scrollRef, rowProps } = useScrollToItem(focus);
  const [autoOpened, setAutoOpened] = useState(false);
  useEffect(() => {
    if (openSuggestions === "1" && !autoOpened && suggestions.expenses.length > 0) {
      setAutoOpened(true);
      suggestionsRef.current?.present();
    }
  }, [openSuggestions, autoOpened, suggestions.expenses.length]);

  const addFromSuggestion = (pattern: RecurringPattern) => {
    // Next due is a month after the last payment — or today, if that's already passed and
    // this cycle hasn't been paid yet.
    // Both as picker Dates on the account-zone day (gaps row 228).
    const next = dayToPicker(pattern.nextExpectedAt);
    const today = startOfToday();
    setDraftPattern(pattern);
    setDraft({
      name: pattern.title,
      amount: pattern.amount,
      category: pattern.category,
      account: pattern.account,
      dueDate: next < today ? today : next,
      fundsInvestment: pattern.looksLikeSip,
    });
    setEditing(null);
    editRef.current?.present();
  };

  const dismissSuggestion = async (pattern: RecurringPattern) => {
    try {
      await dismissRecurring(pattern.key);
      toast.info(`Won't suggest ${pattern.title} again`);
    }
    catch (err) {
      toast.error(errorText(err, "Couldn't dismiss that"));
    }
  };

  const afterSave = (bill: IBill | null) => {
    const pattern = draftPattern;
    setDraft(null);
    setDraftPattern(null);
    // Set up as a SIP from a suggestion, with past payments still logged as spending —
    // offer to move them into the holding too.
    if (pattern && bill?.toInvestment && pattern.transactionIds.length > 0) {
      setConvert({ pattern, toInvestment: bill.toInvestment });
      convertRef.current?.present();
    }
  };

  const onPick = (bill: IBill) => {
    setActive(bill);
    markRef.current?.present();
  };

  const onEdit = (bill: IBill) => {
    setEditing(bill);
    editRef.current?.present();
  };

  const onDelete = (bill: IBill) => {
    setRemoving(bill);
    deleteRef.current?.present();
  };

  // `null` first: the same sheet edits, so a stale target would open it on the last
  // bill that was edited.
  const openAdd = () => {
    setEditing(null);
    setDraft(null);
    setDraftPattern(null);
    editRef.current?.present();
  };

  const suggestionCount = suggestions.expenses.length;
  const suggestionBanner = suggestionCount > 0 && (
    <PressableScale
      onPress={() => suggestionsRef.current?.present()}
      scaleTo={0.98}
      accessibilityRole="button"
      accessibilityLabel={`${count(suggestionCount, "recurring payment")} found. Review.`}
    >
      <Card style={styles.suggest}>
        <Icon name="repeat" size={18} container="square" containerSize={40} containerRadius={13} gradient="blue" />
        <View style={styles.suggestText}>
          <AppText size="sm" weight="bold">
            {suggestionCount === 1
              ? `${suggestions.expenses[0].title} looks like it repeats`
              : `We found ${suggestionCount} recurring payments`}
          </AppText>
          <AppText size="xs" color="inkDim">Review and turn them into bills</AppText>
        </View>
        <Icon name="chevronRight" size={20} color="inkDim" />
      </Card>
    </PressableScale>
  );

  const header = {
    title: screenTitles.bills,
    back: true,
    actions: [{ kind: "new", label: "New bill", onPress: openAdd }] satisfies HeaderAction[],
  };

  const groups = groupBills(items);
  const { total, pending, overdue } = outstandingTotal(items);

  return (
    <ScreenScaffold {...header} states={state} scrollRef={scrollRef}>
      <ScreenStates
        state={state}
        skeleton={
          <View style={styles.skeletonCol}>
            {Array.from({ length: 5 }).map((_, i) => (
              <SkeletonState key={i} height={72} borderRadius={radius.lg} />
            ))}
          </View>
        }
      >
      {suggestionBanner}
      {items.length === 0 ? (
        <EmptyState
          icon="bills"
          title="No bills yet"
          subtitle="Add a recurring bill and never miss a due date."
          actionLabel="Add a bill"
          onAction={openAdd}
        />
      ) : (
        <>
          <Card style={styles.strip}>
            <Caps>Outstanding this month</Caps>
            <Money value={total} size="2xl" weight="black" />
            <View style={styles.counts}>
              <Badge label={`${pending} pending`} tone="warning" size="sm" />
              {overdue > 0 && <Badge label={`${overdue} overdue`} tone="danger" size="sm" />}
            </View>
          </Card>

          <Section label="Overdue" bills={groups.overdue} onPick={onPick} onEdit={onEdit} onDelete={onDelete} rowProps={rowProps} />
          <Section label="Upcoming" bills={groups.upcoming} onPick={onPick} onEdit={onEdit} onDelete={onDelete} rowProps={rowProps} />
          <Section label="Paid this month" bills={groups.paid} onPick={onPick} onEdit={onEdit} onDelete={onDelete} rowProps={rowProps} />
        </>
      )}
      </ScreenStates>

      <MarkPaidSheet ref={markRef} bill={active} onChanged={bills.refetch} />
      <EditBillSheet ref={editRef} bill={editing} draft={draft} onChanged={bills.refetch} onSaved={afterSave} />
      <RecurringSuggestionsSheet
        ref={suggestionsRef}
        suggestions={suggestions.expenses}
        onAdd={addFromSuggestion}
        onDismiss={dismissSuggestion}
      />
      <ConfirmSheet
        ref={convertRef}
        icon="investments"
        tone="primary"
        title={`Move ${convert?.pattern.transactionIds.length ?? 0} past payments into ${convertHolding?.name ?? "the holding"}?`}
        body="They're logged as spending right now. Moving them makes them contributions to this holding, so your spending drops and the holding's invested amount goes up. Your bank balance doesn't change."
        confirmLabel="Move them"
        needsConnection
        cancelLabel="Not now"
        onConfirm={async () => {
          if (!convert) return;
          const body = { transactionIds: convert.pattern.transactionIds, toAccount: convert.toInvestment };
          const convertKey = holderFor(`account:${convert.toInvestment}:convert`);
          const moved = await bulkConvertToInvestment(body.transactionIds, body.toAccount, {
            idempotencyKey: convertKey.keyFor("POST", "/transactions/convert-to-investment", body),
          });
          convertKey.reset();
          toast.success(moved === null
            ? `Payments moved to ${convertHolding?.name ?? "the holding"}`
            : `${count(moved, "payment")} moved to ${convertHolding?.name ?? "the holding"}`);
          setConvert(null);
        }}
      />

      <ConfirmSheet
        ref={deleteRef}
        icon="delete"
        title={`Delete ${removing?.name ?? "bill"}?`}
        // Says what survives, because a bill that has been paid before looks like it is
        // holding that history: it isn't. The payments are transactions in their own right.
        body="The reminder stops and the bill leaves this list. Any payment you already recorded stays in your transactions, so your balances and totals don't move."
        confirmLabel="Delete bill"
        needsConnection
        onConfirm={() => {
          if (!removing) return;
          deleteWithUndo({ ...deleteTarget.bill(removing._id), label: removing.name, message: `${removing.name} deleted` });
        }}
      />
    </ScreenScaffold>
  );
};

const styles = StyleSheet.create({
  strip: {
    gap: spacing.sm,
  },
  suggest: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  suggestText: {
    flex: 1,
    gap: 2,
  },
  counts: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  section: {
    gap: spacing.md,
  },
  skeletonCol: {
    gap: spacing.lg,
  },
});

export default BillsScreen;
