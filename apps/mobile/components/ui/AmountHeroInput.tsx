import { StyleSheet, View } from "react-native";
import { BottomSheetTextInput } from "@gorhom/bottom-sheet";
import { AppText } from "./AppText";
import KeyboardDoneBar from "./KeyboardDoneBar";
import { useKeyboardDoneId } from "@/lib/keyboardDone";
import { colors } from "@/theme";

type Props = {
  value: string;
  onChangeText: (text: string) => void;
  onBlur?: () => void;
  placeholder?: string;
};

// Held at 1.5x and never wider than the row: uncapped at AX5, a prefilled 12000 showed as "120".
const AMOUNT_MAX_SCALE = 1.5;

// The ₹-prefixed, centered hero amount field shared by amount-first form sheets
// (Add Bill, Edit Limit). Controlled — pair it with an RHF Controller.
const AmountHeroInput = ({ value, onChangeText, onBlur, placeholder = "0" }: Props) => {
  const doneId = useKeyboardDoneId();
  return (
    <View style={styles.row}>
      <AppText size="lg" weight="bold" color="inkDim" style={styles.cur} maxFontSizeMultiplier={AMOUNT_MAX_SCALE}>
        ₹
      </AppText>
      <BottomSheetTextInput
        placeholder={placeholder}
        placeholderTextColor={colors.gray400}
        value={value}
        onChangeText={onChangeText}
        onBlur={onBlur}
        keyboardType="decimal-pad"
        // A decimal-pad has no return key, so the bar is this field's only way out that
        // doesn't involve a swipe the sheet would take as a close.
        inputAccessoryViewID={doneId}
        maxFontSizeMultiplier={AMOUNT_MAX_SCALE}
        style={styles.input}
      />
      <KeyboardDoneBar nativeID={doneId} />
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  cur: {
    marginRight: 4,
    marginBottom: 8,
  },
  input: {
    color: colors.ink,
    fontSize: 44,
    fontWeight: "800",
    letterSpacing: -1,
    minWidth: 120,
    flexShrink: 1,
    textAlign: "center",
  },
});

export default AmountHeroInput;
