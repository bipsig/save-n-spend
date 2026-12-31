import { Pressable, StyleSheet } from "react-native";
import { AppText } from "@/components/ui/AppText";
import { haptics } from "@/lib/haptics";
import { formatMoneyExact, maskedMoney, usePrivacyMask, type Sign } from "@/lib/money";
import { zeroNeutral } from "@/lib/signTone";
import { useSettings } from "@/store/settings";
import type { ColorToken, FontSizeToken, FontWeightToken } from "@/theme";

type Props = {
  /** Integer paise, like everything else in the app. */
  value: number;
  /** How the sign is written (see lib/format/money): `always` for rows and changes, `none`
   *  where the label names the direction. Kept while masked: a direction says nothing about
   *  a magnitude, and losing it makes a masked list unreadable. */
  sign?: Sign;
  /** Printed in front, also while masked. Prefer `sign`; this is for the screens that still
   *  build their own. */
  prefix?: string;
  weight?: FontWeightToken;
  size?: FontSizeToken;
  color?: ColorToken;
  numberOfLines?: number;
  /** Passed to the text: a one-line figure in a fixed slot shrinks rather than ending in "…". */
  adjustsFontSizeToFit?: boolean;
  minimumFontScale?: number;
  maxFontSizeMultiplier?: number;
  /** Which edge the figure is pinned to. Only matters while masked, since the dots are
   * narrower than most figures. Tiles and heroes read left, hence the default. */
  align?: "left" | "right";
  /** False inside a tile that opens a screen: the tile takes the tap and peeks on long press
   *  (gaps row 222). */
  peekable?: boolean;
};

// A hero figure (`xl`, `2xl`) is one line that shrinks to fit, held at 2x: at the largest text
// "₹2,50,000.00" broke inside the number, three digits a line (gaps row 312). Callers can still
// pass their own.
const HERO: Partial<Record<FontSizeToken, true>> = { xl: true, "2xl": true };
const HERO_MAX_SCALE = 2;

// An amount that can be looked at. With privacy mode off this is just
// `<AppText>{formatMoney(v)}</AppText>`. With it on, the masked figure is a tap target that
// reveals EVERY amount for ten seconds — revealing one at a time would mean tapping across
// a screen to add two numbers up.
//
// Pressable only WHILE masked, so it doesn't steal the row it sits in: once revealed, taps
// pass through to the row and open the detail sheet as usual.
const Money = ({
  value, sign, prefix = "", weight, size, color, numberOfLines, adjustsFontSizeToFit, minimumFontScale, maxFontSizeMultiplier,
  align = "left", peekable = true,
}: Props) => {
  const masked = usePrivacyMask();
  const peek = useSettings((s) => s.peek);
  const hero = !!size && !!HERO[size];

  // Not `formatMoney`: this component subscribes to the mask itself, and reading the store
  // twice could disagree mid-render.
  const label = `${prefix}${masked ? maskedMoney(value, sign) : formatMoneyExact(value, { sign })}`;

  const text = (
    // A shown ₹0.00 is never red or green; masked, the colour stays as the caller set it.
    <AppText weight={weight} size={size} color={masked ? color : zeroNeutral(value, color)} numberOfLines={numberOfLines ?? (hero ? 1 : undefined)}
      adjustsFontSizeToFit={adjustsFontSizeToFit ?? hero} minimumFontScale={minimumFontScale ?? (hero ? 0.5 : undefined)}
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? (hero ? HERO_MAX_SCALE : undefined)}>
      {label}
    </AppText>
  );

  // No fade between the two states: the width changes when a figure replaces the dots, and
  // sixty amounts cross-fading at once reads as the screen glitching. The peek bar animates
  // instead, being the thing that is actually new.
  if (!masked || !peekable) return text;

  return (
    <Pressable
      onPress={() => {
        // `toggle`, not `tap` — a state change with a duration, the same weight as the
        // switch that turned masking on.
        haptics.toggle();
        peek();
      }}
      hitSlop={8}
      style={align === "right" ? styles.pressRight : undefined}
      accessibilityRole="button"
      accessibilityLabel="Hidden amount. Tap to show amounts for ten seconds."
    >
      {text}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  // The dots are narrower than most figures, so a masked amount in a right-aligned row
  // would otherwise sit a few pixels off from the real one.
  pressRight: {
    alignItems: "flex-end",
  },
});

export default Money;
