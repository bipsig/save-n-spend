import { colors, ColorToken, FontSizeToken, gradients, radius, spacing } from "@/theme";
import type { GradientToken } from "@/theme";
import { ActivityIndicator, Pressable, PressableProps, StyleSheet, View, useWindowDimensions } from "react-native"
import { LinearGradient } from "expo-linear-gradient";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { AppText } from "./AppText";
import Icon from "./Icon";
import type { IconName } from "@/lib/icons";
import { haptics } from "@/lib/haptics";
import { hintedLabel } from "@/lib/onlineGate";
import { stacksAction } from "@/lib/screenStates";

type Variant = "primary" | "success" | "secondary" | "ghost" | "danger" | "dangerGhost";
type Size = "sm" | "md" | "lg";

type Props = PressableProps & {
  /** False when the handler buzzes something of its own; a toast already has its haptic. */
  haptic?: boolean
  label: string
  variant?: Variant
  size?: Size
  loading?: boolean
  /** Spec `.pillbtn` — small glowing violet gradient pill (header actions). */
  pill?: boolean
  icon?: IconName
  /** A second line under the label, read after it: an online gate's "Needs a connection". */
  hint?: string
  /** How far the label grows with the text size. Lower it for a button pinned over a list. */
  maxFontSizeMultiplier?: number
  onPress?: () => void
}

type VariantStyle = {
  background: ColorToken,
  text: ColorToken,
  border?: ColorToken,
}

type SizeStyle = {
  paddingVertical: number,
  paddingHorizontal: number,
  fontSize: FontSizeToken
}

const variantStyles: Record<Variant, VariantStyle> = {
  primary: { background: "primary", text: "surface" },
  success: { background: "success", text: "surface" },
  secondary: { background: "surface2", text: "ink", border: "line" },
  ghost: { background: "surface2", text: "primary" },
  danger: { background: "danger", text: "surface" },
  // Spec .cta.ghost red variant — glass fill, red text + hairline (detail-sheet Delete)
  dangerGhost: { background: "surface2", text: "danger", border: "danger" }
};

// Uncapped, a full-width button took a third of an SE's screen at the largest text (gaps row
// 318), and a half-width one broke its label inside a word ("Updat / e value"). Held at 1.6x,
// with the side padding halved from the first accessibility size, two buttons side by side
// still fit "Delete" beside its icon.
export const BUTTON_MAX_SCALE = 1.6

const sizeStyles: Record<Size, SizeStyle> = {
  sm: { paddingVertical: spacing.sm, paddingHorizontal: spacing.md, fontSize: "sm" },
  md: { paddingVertical: spacing.lg, paddingHorizontal: spacing.xl, fontSize: "md" },
  lg: { paddingVertical: 20, paddingHorizontal: spacing.xl, fontSize: "lg" }
}

// Spec: primary/confirm actions are a gradient with a glow, never a flat fill.
// primary = violet brand, success = green (positive confirms), danger = red
// (destructive confirm, e.g. Delete Transaction).
const GRADIENT_BY_VARIANT: Partial<Record<Variant, GradientToken>> = {
  primary: "brand",
  success: "health",
  danger: "danger",
};
const GLOW_BY_VARIANT: Partial<Record<Variant, string>> = {
  primary: colors.glow,
  success: colors.successDeep,
  danger: colors.dangerDeep,
};

// Shallower than PressableScale's 0.97: a full-width CTA is large, so the same
// ratio would travel far enough to read as the button shrinking rather than giving.
const PRESSED_SCALE = 0.98;
const SPRING = { damping: 18, stiffness: 320, mass: 0.4 } as const;

// A gradient CTA is the app's heaviest affordance, so it gets the heavier tick.
// A ghost/secondary is usually a Cancel — it should not feel like a commitment.
const FEEL_BY_VARIANT: Record<Variant, () => void> = {
  primary: haptics.press,
  success: haptics.press,
  danger: haptics.press,
  secondary: haptics.tap,
  ghost: haptics.tap,
  dangerGhost: haptics.tap,
};

const Button = ({
  label = "Button",
  variant = "primary",
  size = "md",
  loading = false,
  pill = false,
  icon,
  hint,
  maxFontSizeMultiplier = BUTTON_MAX_SCALE,
  disabled,
  haptic = true,
  onPress,
  ...rest
}: Props) => {

  const v = variantStyles[variant];
  const base = pill
    ? { paddingVertical: 9, paddingHorizontal: spacing.lg, fontSize: "sm" as FontSizeToken }
    : sizeStyles[size];
  const large = stacksAction(useWindowDimensions().fontScale);
  const s = large ? { ...base, paddingHorizontal: Math.min(base.paddingHorizontal, spacing.md) } : base;

  const isDisabled = disabled || loading;
  const gradientToken = GRADIENT_BY_VARIANT[variant];
  const gradient = !!gradientToken;
  const shape = pill ? styles.pill : styles.base;

  // Driven on the UI thread so the squeeze holds steady while the press handler is
  // busy — which for a CTA it almost always is.
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    // The glow lives on this outer layer, not the Pressable: a view can't both
    // clip its content (overflow:hidden, needed to round the gradient) AND cast
    // an outer shadow — so the halo needs its own unclipped, opaque surface.
    // Animated, so the halo scales with the surface instead of detaching from it.
    <Animated.View
      style={[
        pill ? styles.pillWrap : styles.wrap,
        gradient && !isDisabled && {
          ...styles.glow,
          shadowColor: GLOW_BY_VARIANT[variant] ?? colors.glow,
          backgroundColor: colors[v.background],
        },
        isDisabled ? styles.disabled : null,
        pressStyle,
      ]}
    >
      <Pressable
        onPress={onPress}
        onPressIn={() => {
          scale.value = withSpring(PRESSED_SCALE, SPRING);
          if (haptic) FEEL_BY_VARIANT[variant]();
        }}
        onPressOut={() => {
          scale.value = withSpring(1, SPRING);
        }}
        disabled={isDisabled}
        accessibilityRole="button"
        accessibilityLabel={hintedLabel(label, hint)}
        accessibilityState={{ disabled: !!isDisabled, busy: loading }}
        style={[
          shape,
          {
            backgroundColor: gradient ? "transparent" : colors[v.background],
            borderColor: v.border ? colors[v.border] : "transparent",
            borderWidth: v.border ? 1 : 0,
            paddingVertical: s.paddingVertical,
            paddingHorizontal: s.paddingHorizontal,
          },
        ]}
        {...rest}
      >
        {gradientToken && (
          <LinearGradient
            colors={[...gradients[gradientToken]]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.8, y: 1 }}
            style={[StyleSheet.absoluteFill, shape]}
            pointerEvents="none"
          />
        )}
        <View style={styles.content}>
          {loading ? (
            <ActivityIndicator color={colors[v.text]} />
          ) : (
            <>
              {icon && <Icon name={icon} size={pill ? 17 : 21} color={v.text} />}
              <AppText weight="bold" size={s.fontSize} color={v.text} maxFontSizeMultiplier={maxFontSizeMultiplier}>
                {label}
              </AppText>
            </>
          )}
        </View>
        {hint && !loading && (
          <AppText size="xs" weight="semibold" color={v.text} style={styles.hint} maxFontSizeMultiplier={maxFontSizeMultiplier}>
            {hint}
          </AppText>
        )}
      </Pressable>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  // Outer shadow layer — matches the button's corners; opaque bg (set inline)
  // so the halo actually renders. Full-width by default; pill hugs its content.
  wrap: {
    borderRadius: radius.md,
  },
  pillWrap: {
    borderRadius: radius.full,
    alignSelf: "flex-start",
  },
  // Inner clipped surfaces the gradient + content fill.
  base: {
    borderRadius: radius.md,
    overflow: "hidden",
  },
  pill: {
    borderRadius: radius.full,
  },
  disabled: {
    opacity: 0.45,
  },
  // Colored halo under gradient buttons — large + soft so it reads across a
  // full-width CTA, not just a tight FAB (spec: a generous glowing bloom).
  glow: {
    shadowOpacity: 0.6,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 14,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  hint: {
    textAlign: 'center',
    marginTop: 2,
    opacity: 0.8,
  },
})

export default Button;
