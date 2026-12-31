import { StyleSheet, View, useWindowDimensions } from "react-native";
import { AppText } from "@/components/ui/AppText";
import Icon from "@/components/ui/Icon";
import type { IconName } from "@/lib/icons";
import { stacksAction } from "@/lib/screenStates";
import { spacing } from "@/theme";
import type { ColorToken } from "@/theme";
import type { ChipTint } from "@/theme/gradients";

// Past 2x a sheet title's longer words ("transactions") no longer fit an SE's width and break
// inside the word; capped there, the title still grows well past the default size. A title
// passed as a node (a category name) takes this cap itself.
export const SHEET_TITLE_MAX_SCALE = 2;
const MAX_SCALE = SHEET_TITLE_MAX_SCALE;

const CHIP = {
  row: { box: 52, glyph: 24, corner: undefined },
  hero: { box: 64, glyph: 30, corner: 21 },
} as const;

type Props = {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** The chip's glyph. Leave out, with `lead`, for a title with no chip. */
  icon?: IconName;
  tint?: ChipTint | ColorToken;
  /** Stands in for the chip: an avatar, or a chip wearing the archived mark. */
  lead?: React.ReactNode;
  /**
   * `row`: a 52 pt chip beside the text, for forms and confirms. `hero`: a 64 pt chip centred
   * over the text, for a sheet about one thing (a bill, a goal, a transaction).
   */
  size?: "row" | "hero";
  titleLines?: number;
  /** Beside the title, at the right edge ("Clear all", a close button). Row size only. */
  action?: React.ReactNode;
  /** Under the subtitle, inside the header (the transaction's amount and badge). */
  children?: React.ReactNode;
};

/** The one title block every sheet starts with (gaps row 187). */
export const SheetHeader = ({ title, subtitle, icon, tint = "accent", lead, size = "row", titleLines, action, children }: Props) => {
  const hero = size === "hero";
  // From the first accessibility size the chip and the text can't share a line without the
  // title breaking inside a word, so the chip goes on top.
  const stacked = hero || stacksAction(useWindowDimensions().fontScale);
  const chip = CHIP[size];
  const mark = lead ?? (icon ? (
    <Icon name={icon} size={chip.glyph} containerSize={chip.box} containerRadius={chip.corner} container="square" gradient={tint} />
  ) : null);
  const line = (text: React.ReactNode, props: React.ComponentProps<typeof AppText>) =>
    typeof text === "string" || typeof text === "number" ? <AppText maxFontSizeMultiplier={MAX_SCALE} {...props}>{text}</AppText> : text;

  return (
    <View style={[styles.header, stacked ? styles.stacked : styles.row, hero && styles.hero]}>
      {mark}
      <View style={[styles.text, hero && styles.heroText]}>
        <View style={[styles.titleRow, hero && styles.heroTitle]}>
          {line(title, { size: "md", weight: "black", numberOfLines: titleLines, accessibilityRole: "header", style: [styles.title, hero && styles.center] })}
          {action}
        </View>
        {line(subtitle, { size: hero ? "xs" : "sm", color: "inkDim", style: hero && styles.center })}
        {children}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  header: { gap: spacing.md },
  row: { flexDirection: "row", alignItems: "center" },
  stacked: { alignItems: "flex-start" },
  hero: { alignItems: "center", gap: spacing.sm },
  text: { alignSelf: "stretch", flexShrink: 1, flexGrow: 1, gap: 3 },
  heroText: { alignItems: "center", gap: spacing.sm },
  titleRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  heroTitle: { justifyContent: "center" },
  title: { flex: 1 },
  center: { textAlign: "center" },
});

export default SheetHeader;
