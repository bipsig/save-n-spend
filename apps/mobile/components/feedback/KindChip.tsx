import { StyleSheet, View } from "react-native";
import type { FeedbackKind } from "@save-n-spend/types";
import { AppText } from "@/components/ui/AppText";
import Icon from "@/components/ui/Icon";
import type { IconName } from "@/lib/icons";
import { colors, type ColorToken } from "@/theme";

const LOOK: Record<FeedbackKind, { label: string; icon: IconName; ink: ColorToken; bg: string }> = {
  bug: { label: "Bug", icon: "bug", ink: "danger", bg: colors.dangerSoft },
  idea: { label: "Idea", icon: "lightbulb", ink: "seriesViolet", bg: colors.accentSoft },
  other: { label: "Other", icon: "chat", ink: "inkDim", bg: colors.surface2 },
};

/** A report's type, as a small pill: Bug red, Idea violet, Other neutral. */
const KindChip = ({ kind }: { kind: FeedbackKind }) => {
  // A kind newer than this app reads as Other rather than crashing the list (gaps row 319).
  const look = Object.prototype.hasOwnProperty.call(LOOK, kind) ? LOOK[kind] : LOOK.other;
  return (
    <View style={[styles.chip, { backgroundColor: look.bg }]} accessible accessibilityLabel={look.label}>
      <Icon name={look.icon} size={11} color={look.ink} />
      <AppText size="xs" weight="black" color={look.ink} style={styles.label}>
        {look.label}
      </AppText>
    </View>
  );
};

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: 7,
    borderRadius: 6,
  },
  label: { letterSpacing: 0.6, textTransform: "uppercase" },
});

export default KindChip;
