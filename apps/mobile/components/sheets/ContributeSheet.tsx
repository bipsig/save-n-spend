import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import type { IGoal } from "@save-n-spend/types";
import { z } from "zod/v4";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { BottomSheetModal, BottomSheetTextInput } from "@gorhom/bottom-sheet";
import AppSheet from "./AppSheet";
import SheetHeader from "@/components/sheets/SheetHeader";
import Input from "@/components/ui/Input";
import Button, { BUTTON_MAX_SCALE } from "@/components/ui/Button";
import PressableScale from "@/components/ui/PressableScale";
import { AppText } from "@/components/ui/AppText";
import ProgressBar from "@/components/data/ProgressBar";
import { haptics } from "@/lib/haptics";
import formatMoney, { amountTextSchema, parseMoney, usePrivacyMask } from "@/lib/money";
import { formatPct } from "@/lib/format/pct";
import Caps from "@/components/ui/Caps";
import { post } from "@/lib/api";
import { splitIssues } from "@/lib/apiError";
import { holderFor } from "@/lib/idempotency";
import { fireGoalMilestone } from "@/lib/localNotifications";
import { useSession } from "@/store/session";
import { toast } from "@/store/toast";
import type { IconName } from "@/lib/icons";
import { spacing, colors } from "@/theme";
import type { ColorToken } from "@/theme";
import { useOnlineGate } from "@/lib/onlineGate";
import { useFormError } from "@/lib/useFormError";
import { stacksAction } from "@/lib/screenStates";
import SheetFooter from "./SheetFooter";

type Props = {
  goal: IGoal | null;
  /** Optional: the write already refreshes every screen that shows it. */
  onChanged?: () => void;
};

// Quick-set presets (paise) — spec .presetrow. Tapping writes into the same
// amount field; typing overrides.
const PRESETS = [50000, 100000, 250000, 500000];

const ContributeSheet = forwardRef<BottomSheetModal, Props>(({ goal, onChanged }, ref) => {
  usePrivacyMask(); // subscribe: a peek has to re-render the amounts computed below
  const large = stacksAction(useWindowDimensions().fontScale);
  // Own handle, so `dismiss` closes this sheet rather than whatever happens to sit
  // on top of the provider-wide queue (see CategoryPickerSheet).
  const innerRef = useRef<BottomSheetModal>(null);
  useImperativeHandle(ref, () => innerRef.current as BottomSheetModal);
  // Needs the server: offline the button says so before the tap.
  const gate = useOnlineGate("");
  const dismiss = () => innerRef.current?.dismiss();

  const [submitting, setSubmitting] = useState(false);
  const { error, fail, clear: clearError } = useFormError();

  const remaining = goal ? Math.max(goal.target - goal.saved, 0) : 0;
  const color = (goal?.color ?? "accent") as ColorToken;

  // Schema depends on the goal's remaining amount — you can't over-fund a goal.
  const schema = useMemo(
    () =>
      z.object({
        amount: amountTextSchema({
          message: "Enter a valid amount",
          max: { paise: remaining, message: `Only ${formatMoney(remaining)} left to reach this goal` },
        }),
      }),
    [remaining]
  );

  type FormValues = z.infer<typeof schema>;

  const {
    control,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError: setFieldError,
    formState: { errors, isValid },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: "onChange",
    defaultValues: { amount: "" },
  });

  const entered = parseMoney(watch("amount"));
  const projected = goal ? Math.min(goal.saved + (entered > 0 ? entered : 0), goal.target) : 0;
  const projectedPct = goal && goal.target > 0 ? (projected / goal.target) * 100 : 0;
  const currentPct = goal && goal.target > 0 ? (goal.saved / goal.target) * 100 : 0;

  const onSubmit = async (data: FormValues) => {
    if (!goal) return;
    setSubmitting(true);
    clearError();
    try {
      const added = parseMoney(data.amount);
      const path = `/goals/${goal._id}/contribute`;
      const body = { amount: added };
      const idem = holderFor(`goal:${goal._id}:contribute`);
      await post(path, body, { idempotencyKey: idem.keyFor("POST", path, body) });
      idem.reset();
      // Fire-and-forget: the server's own push has nowhere to land on this build (see
      // lib/localNotifications.ts), so this is the only copy of the milestone alert that
      // reaches the lock screen — but it must never hold up the contribution itself.
      void fireGoalMilestone(goal, added, useSession.getState().user?.prefs?.notifications);
      dismiss();
      onChanged?.();
      // Hitting the target is the whole point of a goal, so it gets said outright
      // rather than left for the user to work out from a percentage on the card.
      toast.success(
        goal.saved + added >= goal.target
          ? `${goal.name} is fully funded ✦`
          : `${formatMoney(added)} added to ${goal.name}`
      );
    }
    catch (err) {
      // Kept in the sheet rather than toasted: the amount is still in the field, and
      // the reason belongs beside it.
      const { byField, rest } = splitIssues(err, { amount: "amount" } as const, "Couldn't add the contribution");
      if (byField.amount) setFieldError("amount", { message: byField.amount });
      fail(rest);
    }
    finally {
      setSubmitting(false);
    }
  };

  return (
    <AppSheet
      ref={innerRef}
      scrollable
      onDismiss={() => { reset(); clearError(); }}
      footer={goal ? (
        <SheetFooter error={error}>
          {/* Spec: live CTA — the amount AND the resulting % */}
          <Button
            label={
              isValid && entered > 0
                ? `Add ${formatMoney(entered)} · goal reaches ${formatPct(projectedPct)}`
                : "Add money"
            }
            icon={gate.icon}
            hint={gate.hint}
            onPress={handleSubmit(onSubmit)}
            loading={submitting}
            disabled={!isValid || !gate.allowed}
          />
        </SheetFooter>
      ) : undefined}
    >
      {goal && (
        <>
          {/* Spec .centerid — the card's identity repeated so context never drops */}
          <SheetHeader
            size="hero"
            icon={(goal.icon ?? "savings") as IconName}
            tint={color}
            title={goal.name}
            subtitle={`${formatMoney(goal.saved)} of ${formatMoney(goal.target)} · ${formatPct(currentPct)}`}
          />

          <ProgressBar value={projectedPct} color={color} height={8} />

          <View style={styles.field}>
            <Caps>Add money</Caps>

            {/* Spec .presetrow — quick amounts; typing overrides. From AX1 two a row: four
                across broke "₹500.00" inside the number. */}
            <View style={[styles.presetRow, large && styles.presetRowWrap]}>
              {PRESETS.map((paise) => {
                const selected = entered === paise;
                return (
                  // `select`, not the default tap: the presets are a set you move
                  // through, and picking one fills the field rather than committing.
                  <PressableScale
                    key={paise}
                    onPress={() => {
                      haptics.select();
                      setValue("amount", String(paise / 100), { shouldValidate: true });
                    }}
                    scaleTo={0.94}
                    haptic={false}
                    style={[styles.preset, large && styles.presetHalf, selected && styles.presetOn]}
                  >
                    <AppText
                      size="xs"
                      weight="bold"
                      color={selected ? "surface" : "inkDim"}
                      maxFontSizeMultiplier={BUTTON_MAX_SCALE}
                      numberOfLines={large ? 1 : undefined}
                      adjustsFontSizeToFit={large}
                    >
                      {formatMoney(paise)}
                    </AppText>
                  </PressableScale>
                );
              })}
            </View>
          </View>

          <Controller
            control={control}
            name="amount"
            render={({ field: { value, onChange, onBlur } }) => (
              <View style={styles.amountBlock}>
                <Input
                  InputComponent={BottomSheetTextInput}
                  placeholder="₹0"
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  error={errors.amount?.message}
                  keyboardType="decimal-pad"
                  size="lg"
                />
                <AppText size="xs" color="inkDim">
                  {`${formatMoney(remaining)} to go — contributions cap at the target`}
                </AppText>
              </View>
            )}
          />

        </>
      )}
    </AppSheet>
  );
});

ContributeSheet.displayName = "ContributeSheet";

const styles = StyleSheet.create({
  field: {
    gap: spacing.sm,
  },
  presetRow: {
    flexDirection: "row",
    gap: 9, // spec .presetrow gap × device scale
  },
  presetRowWrap: {
    flexWrap: "wrap",
  },
  presetHalf: {
    flexBasis: "40%",
  },
  preset: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    backgroundColor: "rgba(255,255,255,0.05)",
  },
  presetOn: {
    backgroundColor: colors.selectedFill,
    borderColor: "transparent",
    shadowColor: colors.glow,
    shadowOpacity: 0.4,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  amountBlock: {
    gap: spacing.sm,
  },
});

export default ContributeSheet;
