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
  /** Plain text on the right, in place of the link: "Estimates", a day's total. Snack n Sweat
   *  only; Save n Spend's sections only link. */
  detail?: string;
  /** Read in place of `detail`, e.g. when the figure in it is masked. */
  detailLabel?: string;
};

// An uppercase tracked section label, with an optional "View all ›" link or a plain detail on the right.
const SectionHeader = ({ label, actionLabel = "View all", onAction, detail, detailLabel }: Props) => (
  <View style={styles.row}>
    <Caps header>{label}</Caps>
    {!onAction && !!detail && (
      <AppText size="xs" weight="semibold" color="inkDim" accessibilityLabel={detailLabel}>
        {detail}
      </AppText>
    )}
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
  // Wraps at the largest text sizes, so a detail ("Estimates", a range) moves under the label
  // whole rather than being cut to "Est".
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: 8,
  },
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
});

export default SectionHeader;
