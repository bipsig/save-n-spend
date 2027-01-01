import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import type { IHighlight } from "@save-n-spend/types";
import Card from "@/components/data/Card";
import Badge from "@/components/ui/Badge";
import Icon from "@/components/ui/Icon";
import MaskedText, { useMaskedLabel } from "@/components/ui/MaskedText";
import PressableScale from "@/components/ui/PressableScale";
import { SCREEN_LABEL, SCREEN_ROUTE, SEVERITY_COLOR, SEVERITY_ICON, SEVERITY_LABEL } from "@/lib/highlights";
import { haptics } from "@/lib/haptics";
import { hitSlopFor } from "@/lib/screenHeader";
import { colors, spacing, withAlpha } from "@/theme";

// Shared by /assistant, Home's carousel and Insights (its sheet and the inline Act now card),
// so no two screens render a highlight differently.

/** Severity → Badge tone, so the chip wears the palette Badge already owns. */
const SEVERITY_BADGE = {
  urgent: "danger",
  warning: "warning",
  notice: "info",
  win: "success",
} as const;

type Props = {
  highlight: IHighlight;
  onDismiss: (key: string) => void;
  /** Set only by the dashboard's "For You" carousel, where several unrelated cards sit
   *  side by side and need to read as one consistent shelf. Unset everywhere else
   *  (/assistant, Insights), where this card sizes to its own content
   *  same as always. */
  minHeight?: number;
  /** Runs just before the card opens its screen: the Insights sheet closes itself here. */
  onOpen?: () => void;
  /** The Act now card Insights keeps above its charts: a red-tinted border (mockup B3). */
  inline?: boolean;
};

// The × glyph's size; its padding grows it to the 44 pt touch target.
const CLOSE_GLYPH = 16;

// Text is held at twice its size, as on Snack n Sweat's Today card: past that one card fills an
// iPhone SE and pushes Insights' period picker off the first screen.
const MAX_SCALE = 2;

const HighlightCard = ({ highlight, onDismiss, minHeight, onOpen, inline = false }: Props) => {
  const open = () => {
    if (!highlight.screen) return;
    haptics.tap();
    onOpen?.();
    // The recurring-payments card opens its review list directly, not just the Bills screen.
    router.push((highlight.ruleId === "recurring_found" ? "/bills?suggestions=1" : SCREEN_ROUTE[highlight.screen]) as never);
  };

  // Money already sits inside `body`/`title` as text the rules engine wrote; MaskedText hides
  // its figures in privacy mode, and the label reads "a hidden amount" in their place.
  const say = useMaskedLabel();
  const label = `${SEVERITY_LABEL[highlight.severity]}: ${say(highlight.title)}. ${say(highlight.body)}`
    + (highlight.screen ? ` Opens ${SCREEN_LABEL[highlight.screen]}.` : "");

  return (
    // The whole card opens the screen where something can be done about it — a
    // highlight that names a problem without offering the door is half a feature.
    <PressableScale
      onPress={open}
      scaleTo={0.98}
      haptic={false}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Card style={[styles.card, minHeight !== undefined && { minHeight }, inline && styles.inline]}>
        <View style={styles.cardHead}>
          <Icon
            name={SEVERITY_ICON[highlight.severity]}
            size={16}
            containerSize={32}
            containerRadius={10}
            container="square"
            containerColor="surface2"
            color={SEVERITY_COLOR[highlight.severity]}
          />
          <Badge label={SEVERITY_LABEL[highlight.severity]} tone={SEVERITY_BADGE[highlight.severity]} size="sm" maxFontSizeMultiplier={MAX_SCALE} />
          <View style={styles.spacer} />
          {/* Wave it away for a week. Device-local: the server never learns, and a
              card that still fires next week has earned its second look. */}
          <PressableScale
            onPress={() => {
              haptics.tap();
              onDismiss(highlight.key);
            }}
            scaleTo={0.9}
            haptic={false}
            hitSlop={hitSlopFor(CLOSE_GLYPH)}
            accessibilityRole="button"
            accessibilityLabel="Dismiss for a week"
          >
            <Icon name="close" size={CLOSE_GLYPH} color="inkDim" />
          </PressableScale>
        </View>

        <MaskedText size="sm" weight="bold" maxFontSizeMultiplier={MAX_SCALE} style={styles.title}>
          {highlight.title}
        </MaskedText>
        <MaskedText size="xs" color="inkDim" maxFontSizeMultiplier={MAX_SCALE} style={styles.body}>
          {highlight.body}
        </MaskedText>
      </Card>
    </PressableScale>
  );
};

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
  },
  inline: {
    borderColor: withAlpha(colors.danger, 0.45),
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  spacer: {
    flex: 1,
  },
  title: {
    lineHeight: 20,
  },
  body: {
    lineHeight: 17,
  },
});

export default HighlightCard;
