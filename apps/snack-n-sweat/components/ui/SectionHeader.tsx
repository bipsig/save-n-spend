import { StyleSheet, View } from "react-native";
import { AppText } from "./AppText";
import Caps from "./Caps";
import Icon from "./Icon";
import PressableScale from "./PressableScale";

type Props = {
  /** Sentence case; the capitals come from Caps. */
  label: string;
  actionLabel?: string;
  onAction?: () => void;
};

// An uppercase tracked section label, with an optional "View all ›" link on the right.
const SectionHeader = ({ label, actionLabel = "View all", onAction }: Props) => (
  <View style={styles.row}>
    <Caps header>{label}</Caps>
    {onAction && (
      // Deep: two words and a chevron have no surface to shrink.
      <PressableScale
        onPress={onAction}
        scaleTo={0.9}
        hitSlop={8}
        style={styles.link}
        accessibilityRole="link"
        accessibilityLabel={`${actionLabel}, ${label}`}
      >
        <AppText size="xs" weight="bold" color="primary">
          {actionLabel}
        </AppText>
        <Icon name="chevronRight" size={14} color="primary" />
      </PressableScale>
    )}
  </View>
);

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
});

export default SectionHeader;
