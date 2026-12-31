import { InputAccessoryView, Keyboard, Platform, StyleSheet, View } from "react-native";
import { AppText } from "./AppText";
import { BUTTON_MAX_SCALE } from "./Button";
import PressableScale from "./PressableScale";
import { spacing, colors, withAlpha } from "@/theme";

/**
 * A Done strip pinned to the top of the keyboard.
 *
 * Number pads are why it exists: a decimal-pad has no return key, so the only way out of
 * an amount field was a swipe down — which the sheet underneath also reads as a close.
 *
 * One per field, mounted right after it, with the id from `useKeyboardDoneId` on both.
 * Under the new architecture an InputAccessoryView attaches once, when it reaches the
 * window, to the first field there whose `inputAccessoryViewID` matches its `nativeID`;
 * a field that mounts later never gets it.
 *
 * iOS only. `inputAccessoryViewID` is ignored on Android, which already has a system back
 * gesture that closes the keyboard and nothing else.
 */
const KeyboardDoneBar = ({ nativeID }: { nativeID: string }) => {
  if (Platform.OS !== "ios") return null;

  return (
    // Transparent, so the bar is the button and its own hairline rather than a slab of a
    // colour that has to match the keyboard's — which the user can change under us.
    <InputAccessoryView nativeID={nativeID} backgroundColor="transparent">
      <View style={styles.bar}>
        <PressableScale
          onPress={() => Keyboard.dismiss()}
          scaleTo={0.92}
          hitSlop={10}
          accessibilityLabel="Close keyboard"
          style={styles.button}
        >
          {/* Held as button labels are: at the largest text the bar covered the field under it. */}
          <AppText size="sm" weight="bold" color="primary" maxFontSizeMultiplier={BUTTON_MAX_SCALE}>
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
