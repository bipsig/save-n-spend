import { StyleSheet, View } from "react-native";
import { AppText } from "./AppText";
import Icon from "./Icon";
import PressableScale from "./PressableScale";
import type { IconName } from "@/lib/icons";
import type { ChipTint, ColorToken } from "@/theme";
import { colors } from "@/theme";

type Props = {
  label: string;
  /** Text on the right (Which screen: "Today"), or a dim line under the label. */
  value?: string;
  placeholder?: string;
  /** The value sits under the label rather than on the right. */
  valueBelow?: boolean;
  chip: { icon: IconName; gradient: ChipTint | ColorToken };
  onPress: () => void;
  first?: boolean;
  accessibilityHint?: string;
};

// The "tap to pick" row of Save n Spend's FieldRow, as the report mockup draws it: a 30 pt
// gradient chip, a bold label, the value and a chevron. Rows stack inside one bordered group.
const FieldRow = ({ label, value, placeholder, valueBelow = false, chip, onPress, first = true, accessibilityHint }: Props) => {
  const shown = value || placeholder;
  return (
    <PressableScale
      style={[styles.row, !first && styles.divider]}
      onPress={onPress}
      scaleTo={0.98}
      accessibilityRole="button"
      accessibilityLabel={[label, shown].filter(Boolean).join(", ")}
      accessibilityHint={accessibilityHint}
    >
      <Icon name={chip.icon} size={15} containerSize={30} containerRadius={9} container="square" gradient={chip.gradient} />
      <View style={styles.text}>
        <AppText size="sm" weight="bold">{label}</AppText>
        {valueBelow && shown ? <AppText size="xs" color="inkDim" numberOfLines={1}>{shown}</AppText> : null}
      </View>
      {!valueBelow && shown ? <AppText size="xs" color="inkDim" numberOfLines={1} style={styles.value}>{shown}</AppText> : null}
      <Icon name="chevronRight" size={18} color="inkDim" />
    </PressableScale>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13, paddingHorizontal: 16 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  text: { flex: 1, gap: 2 },
  value: { maxWidth: "45%" },
});

export default FieldRow;
