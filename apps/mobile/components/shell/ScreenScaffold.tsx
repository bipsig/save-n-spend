import { useRef } from "react";
import { ScrollView, StyleSheet, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { nearEnd } from "@/lib/listEnd";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import GlowBackground from "./GlowBackground";
import ScreenStrip, { type ScreenStripInput } from "./ScreenStrip";
import { useScreenRefresh } from "./ScreenRefresh";
import ScreenHeader, { type HeaderAction } from "./ScreenHeader";
import { FAB_CLEARANCE } from "@/components/ui/Fab";
import { spacing, colors } from "@/theme";

type Props = {
  title?: string;
  subtitle?: string;
  /** `true` or "back" for the chevron, "close" on a modal. */
  back?: boolean | "back" | "close";
  onBack?: () => void;
  actions?: readonly HeaderAction[];
  /** Hide the privacy eye on a screen that shows no amounts. */
  peek?: boolean;
  /** For screens not yet moved onto `actions`. */
  headerRight?: React.ReactNode;
  /** Replaces the standard header entirely (Home's greeting row). Must include `PeekButton` itself. */
  header?: React.ReactNode;
  scroll?: boolean;
  /** Off while a row is being dragged, so the drag doesn't scroll the screen under it. */
  scrollEnabled?: boolean;
  /** The screen's fetch state: picks the strip under the header (offline with this data's
   *  age, the server starting up, or "Couldn't refresh"), and `refetch` becomes pull-to-refresh. */
  states?: ScreenStripInput;
  /** False on a screen that draws `ScreenStrip` itself, inside its own scroll (Add transaction). */
  pinStrip?: boolean;
  /** Pull-to-refresh, defaulting to `states.refetch`; the spinner runs until its promise settles.
   *  Only on the scaffold's own scroll view: a screen with its own list uses `useScreenRefresh`. */
  onRefresh?: () => unknown;
  /** Only for screens that still hold their own pull state. */
  refreshing?: boolean;
  /** Rendered above the scroll content, pinned to the screen (e.g. the FAB). */
  floating?: React.ReactNode;
  /** A paged list in the scaffold's own scroll: called as the scroll nears the bottom, and when
   *  the content is shorter than the screen (lib/listEnd). The caller ignores it at the end. */
  onEndReached?: () => void;
  /** The scaffold's own scroll view, for a screen that scrolls to an item (useScrollToItem). */
  scrollRef?: React.Ref<ScrollView>;
  children: React.ReactNode;
};

const ScreenScaffold = ({
  title,
  subtitle,
  back,
  onBack,
  actions,
  peek,
  headerRight,
  header,
  scroll = true,
  scrollEnabled = true,
  states,
  pinStrip = true,
  onRefresh = states?.refetch,
  refreshing = false,
  floating,
  onEndReached,
  scrollRef,
  children,
}: Props) => {
  const { top, bottom } = useSafeAreaInsets();
  const refreshControl = useScreenRefresh(scroll ? onRefresh : undefined, refreshing);
  const viewport = useRef(0);

  return (
    // Full-bleed dark ground + glow — no padding here, so the glow reaches the
    // screen edges. Padding lives on the inner content wrapper.
    <LinearGradient
      colors={[colors.bgDeep, colors.bg]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.fill}
    >
      <GlowBackground />
      <View style={[styles.inner, { paddingTop: top, paddingBottom: bottom }]}>
        {header ?? (
          <ScreenHeader title={title} subtitle={subtitle} back={back} onBack={onBack} actions={actions} peek={peek}>
            {headerRight}
          </ScreenHeader>
        )}
        {/* One strip at most, nothing while all is well. Every scaffold screen gets it. */}
        {pinStrip && <ScreenStrip states={states} />}
        {scroll ? (
          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            scrollEnabled={scrollEnabled}
            // With a FAB the end clears it, as Activity's list does: on Home the last card
            // stayed under the button even at the end of the scroll.
            contentContainerStyle={[styles.content, !!floating && { paddingBottom: FAB_CLEARANCE }]}
            showsVerticalScrollIndicator={false}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            // Insets for the keyboard, so a box low on the screen can be scrolled up to (gaps row 316).
            automaticallyAdjustKeyboardInsets
            refreshControl={refreshControl}
            {...(onEndReached && {
              scrollEventThrottle: 200,
              onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { if (nearEnd(e.nativeEvent)) onEndReached(); },
              onContentSizeChange: (_w: number, h: number) => { if (viewport.current > 0 && h <= viewport.current * 2) onEndReached(); },
              onLayout: (e: LayoutChangeEvent) => { viewport.current = e.nativeEvent.layout.height; },
            })}
          >
            {children}
          </ScrollView>
        ) : (
          children
        )}
      </View>
      {floating}
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  inner: {
    flex: 1,
    paddingHorizontal: 20, // spec 15px screen padding × device scale
    gap: spacing.lg,
  },
  scroll: {
    flex: 1,
  },
  content: {
    // Fills the view on short content, so a pull that starts below it still refreshes.
    flexGrow: 1,
    gap: spacing.lg, // spec .ui-stack 12px rhythm × device scale
    paddingBottom: spacing.xl,
  },
});

export default ScreenScaffold;
