import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import GlowBackground from "./GlowBackground";
import { useScreenRefresh } from "./ScreenRefresh";
import ScreenHeader, { type HeaderAction } from "./ScreenHeader";
import { spacing, colors } from "@/theme";

type Props = {
  title?: string;
  subtitle?: string;
  /** `true` or "back" for the chevron, "close" on a modal. */
  back?: boolean | "back" | "close";
  onBack?: () => void;
  actions?: readonly HeaderAction[];
  /** Hide the privacy eye on a screen that shows no figures. */
  peek?: boolean;
  /** For controls not yet moved onto `actions`. */
  headerRight?: React.ReactNode;
  /** Replaces the standard header entirely (Today's AppHeader). Must include `PeekButton` itself. */
  header?: React.ReactNode;
  scroll?: boolean;
  /** Off while a row is being dragged, so the drag doesn't scroll the screen under it. */
  scrollEnabled?: boolean;
  /** The one strip under the header (Snack n Sweat's StatusStrip). Save n Spend picks its strip
   *  from a `states` prop; Snack n Sweat's paused and offline logic lives in StatusStrip. */
  strip?: React.ReactNode;
  /** Pull-to-refresh; the spinner runs until its promise settles. Only on the scaffold's own
   *  scroll view: a screen with its own list uses `useScreenRefresh`. */
  onRefresh?: () => unknown;
  /** Only for screens that still hold their own pull state. */
  refreshing?: boolean;
  /** Rendered above the scroll content, pinned to the screen (e.g. the FAB). */
  floating?: React.ReactNode;
  /** Pinned under the scroll and above the keyboard: a form screen's CTA. Snack n Sweat only;
   *  Save n Spend's forms are sheets with AppSheet's `footer`. */
  footer?: React.ReactNode;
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
  strip,
  onRefresh,
  refreshing = false,
  floating,
  footer,
  children,
}: Props) => {
  const { top, bottom } = useSafeAreaInsets();
  const refreshControl = useScreenRefresh(scroll ? onRefresh : undefined, refreshing);

  return (
    // Full-bleed ground and glow, no padding here, so the glow reaches the screen edges.
    <LinearGradient colors={[colors.bgDeep, colors.bg]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.fill}>
      <GlowBackground />
      <KeyboardAvoidingView style={styles.fill} behavior={footer ? "padding" : undefined} enabled={!!footer}>
        <View style={[styles.inner, { paddingTop: top, paddingBottom: footer ? spacing.md : bottom }]}>
          {header ?? (
            <ScreenHeader title={title} subtitle={subtitle} back={back} onBack={onBack} actions={actions} peek={peek}>
              {headerRight}
            </ScreenHeader>
          )}
          {strip}
          {scroll ? (
            <ScrollView
              style={styles.scroll}
              scrollEnabled={scrollEnabled}
              contentContainerStyle={styles.content}
              showsVerticalScrollIndicator={false}
              keyboardDismissMode="on-drag"
              keyboardShouldPersistTaps="handled"
              refreshControl={refreshControl}
            >
              {children}
            </ScrollView>
          ) : (
            children
          )}
          {footer && <View style={[styles.footer, { paddingBottom: bottom }]}>{footer}</View>}
        </View>
      </KeyboardAvoidingView>
      {floating}
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
  inner: {
    flex: 1,
    paddingHorizontal: 20,
    gap: spacing.lg,
  },
  scroll: { flex: 1 },
  content: {
    // Fills the view on short content, so a pull that starts below it still refreshes.
    flexGrow: 1,
    gap: spacing.lg,
    paddingBottom: spacing.xl,
  },
  footer: { gap: spacing.sm },
});

export default ScreenScaffold;
