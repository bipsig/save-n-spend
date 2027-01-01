import { StyleSheet, View, useWindowDimensions } from "react-native";
import Card from "@/components/data/Card";
import { AppText } from "./AppText";
import Caps from "./Caps";
import Chip from "./Chip";
import DateField from "./DateField";
import FieldError from "./FieldError";
import { chipDay, chipFor, dateProblem, lastDay, RETURN_CHIPS, WARRANTY_CHIPS, type Chip as CoverChip } from "@/lib/cover";
import { dayToPicker, pickerToDay } from "@/lib/date";
import { formatCalendar } from "@/lib/format/date";
import { stacksAction } from "@/lib/screenStates";
import { spacing } from "@/theme";

export type CoverDraft = {
  returnBy: string | null;
  warrantyUntil: string | null;
  /** The quick choice that set each date, so it moves when the purchase day does. */
  returnChip: CoverChip | null;
  warrantyChip: CoverChip | null;
  /** "Date…" picked: the date row shows under the chips. */
  returnPicked: boolean;
  warrantyPicked: boolean;
};

export const emptyCover = (returnBy: string | null = null, warrantyUntil: string | null = null, purchaseDay = ""): CoverDraft => {
  const returnChip = chipFor(purchaseDay, RETURN_CHIPS, returnBy);
  const warrantyChip = chipFor(purchaseDay, WARRANTY_CHIPS, warrantyUntil);
  return { returnBy, warrantyUntil, returnChip, warrantyChip, returnPicked: !!returnBy && !returnChip, warrantyPicked: !!warrantyUntil && !warrantyChip };
};

type Props = { purchaseDay: string; value: CoverDraft; onChange: (next: CoverDraft) => void };

const ROWS = [
  { which: "returnBy", label: "Return by", chips: RETURN_CHIPS, chipKey: "returnChip", pickedKey: "returnPicked", show: (d: string) => formatCalendar(d, "weekday") },
  { which: "warrantyUntil", label: "Warranty until", chips: WARRANTY_CHIPS, chipKey: "warrantyChip", pickedKey: "warrantyPicked", show: (d: string) => formatCalendar(d, "dayYear") },
] as const;

// The two optional dates on a purchase (wr-add-transaction): one tap per date, the day it lands
// on shown on the right, "Date…" for any other day. Tapping the selected chip clears it. Used
// by Add transaction and by the detail sheet's "Change dates".
const CoverDatesFields = ({ purchaseDay, value, onChange }: Props) => {
  // From AX1 the date goes under its caption: beside it, it ran off the card.
  const large = stacksAction(useWindowDimensions().fontScale);
  return (
    <View style={styles.stack}>
      {ROWS.map((row) => {
        const day = value[row.which];
        const chip = value[row.chipKey];
        const picked = value[row.pickedKey];
        const problem = dateProblem(purchaseDay, row.which, day);
        const set = (patch: Partial<CoverDraft>) => onChange({ ...value, ...patch });
        return (
          <Card key={row.which} style={styles.card}>
            <View style={[styles.head, large && styles.headStacked]}>
              <Caps>{row.label}</Caps>
              <AppText size="sm" weight="black">{day ? row.show(day) : "Not set"}</AppText>
            </View>
            <View style={styles.chips}>
              {row.chips.map((c) => {
                const on = chip?.label === c.label;
                return (
                  <Chip
                    key={c.label}
                    label={c.label}
                    selected={on}
                    onPress={() => set(on
                      ? { [row.which]: null, [row.chipKey]: null, [row.pickedKey]: false }
                      : { [row.which]: chipDay(purchaseDay, c), [row.chipKey]: c, [row.pickedKey]: false })}
                    accessibilityLabel={`${row.label} ${c.label}, ${row.show(chipDay(purchaseDay, c))}`}
                  />
                );
              })}
              <Chip
                label="Date…"
                selected={picked}
                onPress={() => set(picked
                  ? { [row.which]: null, [row.pickedKey]: false }
                  : { [row.pickedKey]: true, [row.chipKey]: null, [row.which]: day ?? purchaseDay })}
              />
            </View>
            {picked && day && (
              <DateField
                label={`${row.label} · bought ${formatCalendar(purchaseDay, "weekday")}`}
                value={dayToPicker(day)}
                minimumDate={dayToPicker(purchaseDay)}
                maximumDate={dayToPicker(lastDay(purchaseDay, row.which))}
                onChange={(d) => set({ [row.which]: pickerToDay(d), [row.chipKey]: null })}
              />
            )}
            <FieldError message={problem} />
          </Card>
        );
      })}
      <AppText size="xs" color="inkDim" style={styles.note}>Counted from the purchase day. You'll get a reminder before each one closes.</AppText>
    </View>
  );
};

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  card: { gap: spacing.sm },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headStacked: { flexDirection: "column", alignItems: "flex-start", gap: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  note: { lineHeight: 17 },
});

export default CoverDatesFields;
