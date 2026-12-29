import { StyleSheet, View } from "react-native";
import type { FeedbackKind } from "@/lib/api/contract";
import { AppText } from "@/components/ui/AppText";
import { colors, type ColorToken } from "@/theme";

const LOOK: Record<FeedbackKind, { label: string; ink: ColorToken; bg: string }> = {
  bug: { label: "Bug", ink: "danger", bg: colors.dangerSoft },
  idea: { label: "Idea", ink: "violet", bg: colors.violetSoft },
  other: { label: "Other", ink: "inkDim", bg: colors.surface2 },
};

/** A report's type, as a small pill: Bug red, Idea violet, Other neutral. Save n Spend's KindChip
 *  without its glyph, as the m3 mockups draw it. */
const KindChip = ({ kind }: { kind: FeedbackKind }) => {
  const look = LOOK[kind];
  return (
    <View style={[styles.chip, { backgroundColor: look.bg }]} accessible accessibilityLabel={look.label}>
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
  label: { letterSpacing: 0.6, textTransform: "uppercase", fontSize: 10 },
});

export default KindChip;
