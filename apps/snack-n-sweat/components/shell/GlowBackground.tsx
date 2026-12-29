import { StyleSheet } from "react-native";
import Svg, { Defs, RadialGradient, Stop, Rect } from "react-native-svg";
import { colors } from "@/theme";

// Ambient glow, Save n Spend's blob geometry in Snack n Sweat's hues: a coral bloom at the top
// left, an amber bloom on the right edge at about a third of the height (behind the first cards,
// so the glass has light to show through) and a faint coral floor.
const GlowBackground = () => (
  <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
    <Defs>
      <RadialGradient id="glowBrand" cx="20%" cy="10%" r="60%">
        <Stop offset="0%" stopColor={colors.glowDeep} stopOpacity={0.5} />
        <Stop offset="55%" stopColor={colors.glowDeep} stopOpacity={0.16} />
        <Stop offset="100%" stopColor={colors.glowDeep} stopOpacity={0} />
      </RadialGradient>
      <RadialGradient id="glowAccent" cx="88%" cy="34%" r="52%">
        <Stop offset="0%" stopColor={colors.glowAccent} stopOpacity={0.34} />
        <Stop offset="55%" stopColor={colors.glowAccent} stopOpacity={0.11} />
        <Stop offset="100%" stopColor={colors.glowAccent} stopOpacity={0} />
      </RadialGradient>
      <RadialGradient id="glowFloor" cx="45%" cy="105%" r="55%">
        <Stop offset="0%" stopColor={colors.glowDeep} stopOpacity={0.2} />
        <Stop offset="100%" stopColor={colors.glowDeep} stopOpacity={0} />
      </RadialGradient>
    </Defs>
    <Rect width="100%" height="100%" fill="url(#glowBrand)" />
    <Rect width="100%" height="100%" fill="url(#glowAccent)" />
    <Rect width="100%" height="100%" fill="url(#glowFloor)" />
  </Svg>
);

export default GlowBackground;
