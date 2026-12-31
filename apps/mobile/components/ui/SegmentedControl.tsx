import { useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { FadeIn } from "react-native-reanimated";
import { AppText } from "./AppText";
import { haptics } from "@/lib/haptics";
import { segmentsFit } from "@/lib/fitText";
import { fontSize, gradients, touchTarget, colors } from "@/theme";

type Segment<T extends string> = {
  key: T;
  label: string;
  /** What VoiceOver says when the label is an abbreviation ("6M" → "6 months"). */
  accessibilityLabel?: string;
};

type Props<T extends string> = {
  segments: Segment<T>[];
  value: T;
  onChange: (key: T) => void;
  /** `sm` for a range or a pair of tabs inside a screen (Trends' 6M / 1Y / All time). */
  size?: "md" | "sm";
  /** Names the whole control for VoiceOver, e.g. "Range". */
  accessibilityLabel?: string;
};

// Segment heights before the slop: md 9 + 18 + 9, sm 6 + 16 + 6. The slop makes each 44.
const SIZE = {
  md: { padV: 9, text: "sm" as const, slop: (touchTarget - 36) / 2 },
  sm: { padV: 6, text: "xs" as const, slop: (touchTarget - 28) / 2 },
};

// Labels hold at twice their size. When even that doesn't fit equal segments (four types on an SE),
// the segments wrap onto more rows, each label whole, rather than being cut to "Overv…".
const MAX_SCALE = 2;
// Track padding and border, both sides, then the gaps. A label needs no inset of its own to fit,
// as the width estimate already errs wide; a wrapped segment is padded instead.
const chromeOf = (n: number) => 2 * 4 + 2 + 4 * (n - 1);
const LABEL_INSET = 12;

// Spec segmented control — one glass track; the selected segment carries the
// violet gradient + glow, the rest stay quiet inkDim labels on a single line.
// The pick-one-of-up-to-four control (D5 A); longer or scrolling sets are Chips.
const SegmentedControl = <T extends string>({ segments, value, onChange, size = "md", accessibilityLabel }: Props<T>) => {
  const s = SIZE[size];
  const { fontScale } = useWindowDimensions();
  const [trackWidth, setTrackWidth] = useState(0);
  const px = fontSize[s.text] * Math.min(Math.max(fontScale, 1), MAX_SCALE);
  const wraps = !segmentsFit(segments.map((g) => g.label), trackWidth, px, chromeOf(segments.length), 0);
  return (
    <View
      style={[styles.track, wraps && styles.trackWrapped]}
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
    >
      {segments.map((segment) => {
        const selected = segment.key === value;
        return (
          <Pressable
            key={segment.key}
            onPress={() => {
              if (selected) return; // re-picking the current segment changes nothing, so it says nothing
              haptics.select();
              onChange(segment.key);
            }}
            hitSlop={{ top: s.slop, bottom: s.slop }}
            accessibilityRole="tab"
            accessibilityLabel={segment.accessibilityLabel ?? segment.label}
            accessibilityState={{ selected }}
            style={[styles.segment, wraps && styles.segmentWrapped, { paddingVertical: s.padV }, selected && styles.segmentOn]}
          >
            {selected && (
              // Fades in on the segment it moved to rather than hard-cutting. Not a
              // sliding pill: the track is laid out by flex, so a slider would need
              // measured positions to stay honest at any label length.
              <Animated.View entering={FadeIn.duration(160)} style={styles.fill}>
                <LinearGradient
                  colors={[...gradients.brand]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0.9, y: 1 }}
                  style={styles.fill}
                />
              </Animated.View>
            )}
            <AppText
              size={s.text}
              weight={selected || size === "sm" ? "bold" : "semibold"}
              color={selected ? "surface" : "inkDim"}
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_SCALE}
            >
              {segment.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.05)",
    borderWidth: 1,
    borderColor: colors.line,
    gap: 4,
  },
  trackWrapped: {
    flexWrap: "wrap",
    borderRadius: 24,
  },
  segment: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
  },
  segmentWrapped: {
    flex: 0,
    flexGrow: 1,
    paddingHorizontal: LABEL_INSET,
  },
  segmentOn: {
    shadowColor: colors.glow,
    shadowOpacity: 0.45,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  fill: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 999,
  },
});

export default SegmentedControl;
