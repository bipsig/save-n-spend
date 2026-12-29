import { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import type { ViewProps } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { colors, radius } from "@/theme";

type Props = ViewProps & {
  children: ReactNode
  padded?: boolean
}

// Glass card, as in Save n Spend: a translucent warm-white gradient fill, a hairline border and a
// lit top edge, so the ambient glow behind the screen shows through. No BlurView: iOS blur
// materials carry a dark plate that reads as a solid tile.
const Card = ({ children, padded = true, style, ...rest }: Props) => (
  <View style={[styles.card, padded && styles.padded, style]} {...rest}>
    <LinearGradient
      colors={[colors.line, "rgba(255,220,200,0.035)"]}
      start={{ x: 0, y: 0 }}
      end={{ x: 0.6, y: 1 }}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    />
    <View style={styles.topEdge} pointerEvents="none" />
    {children}
  </View>
);

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  topEdge: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: colors.glassBorder,
  },
  padded: {
    padding: 18,
  },
});

export default Card;
