import { InputAccessoryView, Keyboard, Platform, StyleSheet, View } from "react-native";
import { AppText } from "./AppText";
import PressableScale from "./PressableScale";
import { spacing, colors, withAlpha } from "@/theme";

/** Hand to a field's `inputAccessoryViewID` to give it the bar. */
export const KEYBOARD_DONE_ID = "snw-keyboard-done";

/**
 * A Done strip pinned to the top of the keyboard, mounted once at the root and addressed by id
 * from every field. A number pad has no return key, and a swipe down also closes the sheet
 * underneath. iOS only: Android's back gesture already closes the keyboard and nothing else.
 */
const KeyboardDoneBar = () => {
  if (Platform.OS !== "ios") return null;

  return (
    <InputAccessoryView nativeID={KEYBOARD_DONE_ID} backgroundColor="transparent">
      <View style={styles.bar}>
        <PressableScale
          onPress={() => Keyboard.dismiss()}
          scaleTo={0.92}
          hitSlop={10}
          accessibilityLabel="Close keyboard"
          style={styles.button}
        >
          <AppText size="sm" weight="bold" color="primary">
            Done
          </AppText>
        </PressableScale>
      </View>
    </InputAccessoryView>
  );
};

const styles = StyleSheet.create({
  bar: {
    alignItems: "flex-end",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: withAlpha(colors.sheetBottom, 0.94),
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  button: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
});

export default KeyboardDoneBar;
