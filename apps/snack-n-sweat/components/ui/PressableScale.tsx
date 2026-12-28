import { useCallback } from "react";
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { haptics } from "@/lib/haptics";

type Props = Omit<PressableProps, "style"> & {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** How far in to squeeze. Smaller targets need a deeper dip to read as movement. */
  scaleTo?: number;
  /** Fire the light "pressed" tick. Off where the action's own haptic would double up. */
  haptic?: boolean;
};

// Spring, not timing: a press decelerates into place and settles, damped so release doesn't
// bounce visibly.
const SPRING = { damping: 18, stiffness: 320, mass: 0.4 } as const;

// One node: the caller's `style` and the scale land on the same box, so a `flex: 1` handed in
// sizes the touchable itself.
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// The app's press affordance, ported from Save n Spend: everything tappable that isn't a Button
// gives slightly under the finger with a light tick. The scale runs on the UI thread, so it
// stays smooth while the JS thread is busy.
const PressableScale = ({
  children,
  style,
  scaleTo = 0.97,
  haptic = true,
  onPressIn,
  onPressOut,
  disabled,
  accessibilityState,
  ...rest
}: Props) => {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const handlePressIn = useCallback<NonNullable<PressableProps["onPressIn"]>>(
    (event) => {
      scale.value = withSpring(scaleTo, SPRING);
      // On press-in: the tick confirms the touch before the action's own result arrives.
      if (haptic) haptics.tap();
      onPressIn?.(event);
    },
    [scale, scaleTo, haptic, onPressIn]
  );

  const handlePressOut = useCallback<NonNullable<PressableProps["onPressOut"]>>(
    (event) => {
      scale.value = withSpring(1, SPRING);
      onPressOut?.(event);
    },
    [scale, onPressOut]
  );

  return (
    <AnimatedPressable
      onPressIn={disabled ? undefined : handlePressIn}
      onPressOut={disabled ? undefined : handlePressOut}
      disabled={disabled}
      // "Button" unless the caller says otherwise. Something with no visible text must also
      // pass an accessibilityLabel.
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, ...accessibilityState }}
      style={[style, animatedStyle]}
      {...rest}
    >
      {children}
    </AnimatedPressable>
  );
};

export default PressableScale;
