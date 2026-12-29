import { InputAccessoryView, Keyboard, Platform, StyleSheet, View } from "react-native";
import { AppText } from "./AppText";
import PressableScale from "./PressableScale";
import { spacing, colors, withAlpha } from "@/theme";

/**
 * A Done strip pinned to the top of the keyboard. A number pad has no return key, and a swipe
 * down also closes the sheet underneath. iOS only: Android's back gesture already closes the
 * keyboard and nothing else.
 *
 * One per field, mounted right after it (Input does this). Under the new architecture an
 * InputAccessoryView attaches itself once, when it reaches the window, to the first field there
 * whose `inputAccessoryViewID` matches its `nativeID`; a field that mounts later never gets it.
 * So a bar mounted once at the root, before any field, showed nowhere.
 */
const KeyboardDoneBar = ({ nativeID }: { nativeID: string }) => {
  if (Platform.OS !== "ios") return null;

  return (
    <InputAccessoryView nativeID={nativeID} backgroundColor="transparent">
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
