import { useRef, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, { LinearTransition } from "react-native-reanimated";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { IGoal } from "@save-n-spend/types";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import { useScrollToItem } from "@/components/shell/useScrollToItem";
import GradientCard from "@/components/shell/GradientCard";
import ProgressBar from "@/components/data/ProgressBar";
import GoalCard from "@/components/rows/GoalCard";
import { AppText } from "@/components/ui/AppText";
import Caps from "@/components/ui/Caps";
import EmptyState from "@/components/states/EmptyState";
import ScreenStates from "@/components/states/ScreenStates";
import SkeletonState from "@/components/states/SkeletonState";
import ContributeSheet from "@/components/sheets/ContributeSheet";
import ConfirmSheet from "@/components/sheets/ConfirmSheet";
import formatMoney, { usePrivacyMask } from "@/lib/money";
import { formatPct } from "@/lib/format/pct";
import { count } from "@/lib/format/count";
import { screenTitles } from "@/data/menu";
import type { HeaderAction } from "@/lib/screenHeader";
import { useGoals, goalsSummary, sortGoals } from "@/lib/goals";
import { deleteTarget, deleteWithUndo, useVisible } from "@/lib/undo";
import { radius, spacing } from "@/theme";
import Money from "@/components/ui/Money";
import { stacksAction } from "@/lib/screenStates";

const GoalsScreen = () => {
  usePrivacyMask(); // subscribe: a peek has to re-render the amounts computed below
  // From AX1 the percent goes under the total: side by side they overlapped.
  const large = stacksAction(useWindowDimensions().fontScale);
  const router = useRouter();
  const goals = useGoals();
  const state = { ...goals, hasData: goals.data !== null };
  // Hidden the instant delete is confirmed — the real DELETE only fires if the undo
  // grace window elapses undisturbed (see store/pendingDeletes.ts).
  const items = useVisible("goal", goals.items);
  // A goal's milestone or deadline notification opens the list scrolled to that goal (gaps row 174).
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const { scrollRef, rowProps } = useScrollToItem(focus);

  const contributeRef = useRef<BottomSheetModal>(null);
  const deleteRef = useRef<BottomSheetModal>(null);
  const [active, setActive] = useState<IGoal | null>(null);
  const [removing, setRemoving] = useState<IGoal | null>(null);

  const onPick = (goal: IGoal) => {
    setActive(goal);
    contributeRef.current?.present();
  };

  const onDelete = (goal: IGoal) => {
    setRemoving(goal);
    deleteRef.current?.present();
  };

  // Creating a goal is a full modal route, not a sheet — it needs the numpad and
  // the icon/colour grids at full height. Saving it refreshes this list (lib/query/invalidate.ts).
  const openCreate = () => router.push("/add-goal");

  // The same route, which loads the goal from its id — so editing gets the numpad and
  // the grids too, rather than a cut-down sheet that can only rename.
  const openEdit = (goal: IGoal) => router.push({ pathname: "/add-goal", params: { id: goal._id } });

  const header = {
    title: screenTitles.goals,
    back: true,
    actions: [{ kind: "new", label: "New goal", onPress: openCreate }] satisfies HeaderAction[],
  };

  const summary = goalsSummary(items);
  const sorted = sortGoals(items);

  return (
    <ScreenScaffold {...header} states={state} scrollRef={scrollRef}>
      <ScreenStates
        state={state}
        skeleton={
          <View style={styles.skeletonCol}>
            {Array.from({ length: 4 }).map((_, i) => (
              <SkeletonState key={i} height={92} borderRadius={radius.lg} />
            ))}
          </View>
        }
      >
      {items.length === 0 ? (
        <EmptyState
          icon="savings"
          title="Create your first goal"
          subtitle="Set a target and watch your savings fill it up."
          actionLabel="New goal"
          onAction={openCreate}
        />
      ) : (
        <>
          <GradientCard style={styles.hero}>
            <Caps color="onGradientDim">{`Total saved · ${count(summary.count, "goal")}`}</Caps>
            <View style={large ? styles.heroStack : styles.heroRow}>
              <Money value={summary.totalSaved} size="2xl" weight="black" color="surface" />
              <AppText size="lg" weight="black" color="surface" maxFontSizeMultiplier={large ? 2 : undefined}>
                {formatPct(summary.percent)}
              </AppText>
            </View>
            <AppText size="sm" color="surface" style={styles.heroSub} {...(large ? { numberOfLines: 1, adjustsFontSizeToFit: true, maxFontSizeMultiplier: 2 } : {})}>
              {`of ${formatMoney(summary.totalTarget)}`}
            </AppText>
            <ProgressBar value={summary.percent} color="surface" trackColor="primaryInk" />
          </GradientCard>

          {sorted.map((goal) => (
            // Tweens the gap a deleted card leaves, so the ones below slide up rather
            // than jump into its place.
            <Animated.View key={goal._id} layout={LinearTransition.duration(220)} {...rowProps(goal._id)}>
              <GoalCard
                goal={goal}
                onPress={() => onPick(goal)}
                onEdit={() => openEdit(goal)}
                onDelete={() => onDelete(goal)}
              />
            </Animated.View>
          ))}
        </>
      )}
      </ScreenStates>

      <ContributeSheet ref={contributeRef} goal={active} onChanged={goals.refetch} />

      <ConfirmSheet
        ref={deleteRef}
        icon="delete"
        title={`Delete ${removing?.name ?? "goal"}?`}
        // Names the figure, because "saved" reads like money held inside the goal. It
        // isn't: a contribution only raises the goal's tally and writes a log row for
        // Review, never a transaction, so no account is touched either way.
        body={
          removing && removing.saved > 0
            ? `The target goes, and so does the ${formatMoney(removing.saved)} of progress against it. That progress is a tally, not money in an account, so no balance changes. Past Reviews still show what you added.`
            : "The target goes and the card leaves this list. Nothing else changes."
        }
        confirmLabel="Delete goal"
        needsConnection
        onConfirm={() => {
          if (!removing) return;
          deleteWithUndo({ ...deleteTarget.goal(removing._id), label: removing.name, message: `${removing.name} deleted` });
        }}
      />
    </ScreenScaffold>
  );
};

const styles = StyleSheet.create({
  hero: {
    gap: spacing.sm,
  },
  heroRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
  },
  heroStack: {
    gap: spacing.xs,
  },
  heroSub: {
    opacity: 0.85,
  },
  skeletonCol: {
    gap: spacing.lg,
  },
});

export default GoalsScreen;
