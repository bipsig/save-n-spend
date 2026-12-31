import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import AppSheet from "./AppSheet";
import SheetHeader from "@/components/sheets/SheetHeader";
import Chip from "@/components/ui/Chip";
import { haptics } from "@/lib/haptics";
import type { IconName } from "@/lib/icons";
import { spacing } from "@/theme";
import { errorText } from "@/lib/apiError";
import { useFormError } from "@/lib/useFormError";
import FormError from "@/components/ui/FormError";

export type Option = { value: number; label: string };

type Props = {
  icon: IconName;
  title: string;
  /** What the choice changes. Every option sheet says it, none of them imply it. */
  subtitle?: string;
  options: Option[];
  value: number;
  /** Awaited, so a failed save keeps the sheet open with the reason. */
  onPick: (value: number) => Promise<void> | void;
};

// The shared Tier-2 value picker (spec §08): bill reminder lead, auto-lock timing.
// Picking IS the decision, so there is no separate save button — the sheet closes
// once the choice has landed.
//
// For a choice too large to be a row of chips — the time zone — see TimeZoneSheet,
// which adds search rather than stretching this one.
const OptionSheet = forwardRef<BottomSheetModal, Props>((
  { icon, title, subtitle, options, value, onPick },
  ref
) => {
  const innerRef = useRef<BottomSheetModal>(null);
  useImperativeHandle(ref, () => innerRef.current as BottomSheetModal);
  const dismiss = () => innerRef.current?.dismiss();

  // Which option is mid-save, so only that one shows as pending.
  const [pending, setPending] = useState<number | null>(null);
  const { error, fail, clear: clearError } = useFormError();

  const reset = () => {
    setPending(null);
    clearError();
  };

  const choose = async (next: number) => {
    if (pending !== null) return;
    setPending(next);
    clearError();
    try {
      await onPick(next);
      dismiss();
    }
    catch (err) {
      // Kept in the sheet rather than toasted: the sheet stays open on failure, and
      // the reason belongs beside the option that refused. The buzz is what makes it
      // noticeable — the chip just goes back to looking unpicked otherwise.
      fail(errorText(err, "Couldn't save that. Try again."));
      setPending(null);
    }
  };

  return (
    <AppSheet ref={innerRef} scrollable onDismiss={reset}>
      <SheetHeader icon={icon} title={title} subtitle={subtitle} />

      <View style={styles.chips}>
        {options.map((option) => (
          <Chip
            key={option.value}
            label={option.label}
            grow
            selected={option.value === value}
            disabled={pending !== null && pending !== option.value}
            onPress={() => choose(option.value)}
          />
        ))}
      </View>

      <FormError message={error} />
    </AppSheet>
  );
});

OptionSheet.displayName = "OptionSheet";

const styles = StyleSheet.create({
  chips: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  error: {
    textAlign: "center",
  },
});

export default OptionSheet;
