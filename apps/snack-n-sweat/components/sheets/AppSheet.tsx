import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Keyboard, PixelRatio, StyleSheet, TextInput, View } from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import {
  BottomSheetModal,
  BottomSheetView,
  BottomSheetScrollView,
  BottomSheetBackdrop,
  BottomSheetFooter,
} from "@gorhom/bottom-sheet";
import type {
  BottomSheetBackdropProps,
  BottomSheetBackgroundProps,
  BottomSheetFooterProps,
} from "@gorhom/bottom-sheet";
import { spacing, colors } from "@/theme";
import { focusScrollBy } from "@/lib/sheetFocus";

type Props = {
  children: React.ReactNode;
  /** Fires after the sheet finishes dismissing (swipe, backdrop tap, or programmatic). */
  onDismiss?: () => void;
  /** Long content (e.g. a long list of units) — scroll inside the sheet once it
   * hits its max height, so nothing at the bottom gets clipped. */
  scrollable?: boolean;
  /** Fixed heights (e.g. ["78%"]), so the sheet reads as nested over whatever opened it
   * instead of growing to near-full-height. When set, dynamic sizing is off. */
  snapPoints?: Array<string | number>;
  /** Pinned to the bottom, above the scroll and the keyboard — for CTAs that
   * must stay reachable while the body scrolls. */
  footer?: React.ReactNode;
  /** Change this to send the body back to the top. Only needed by sheets that swap content
   * in place, since the scroll offset survives a change of children. Reopening is already
   * handled. */
  scrollResetKey?: string | number;
};

// An elevated warm plate (not glass: a form needs legibility). gorhom fills this
// with the sheet's rounded container; we paint the gradient and lit top edge into it.
const SheetBackground = ({ style }: BottomSheetBackgroundProps) => (
  <View style={[style, styles.bgClip]}>
    <LinearGradient
      colors={[colors.sheetTop, colors.sheetBottom]}
      start={{ x: 0, y: 0 }}
      end={{ x: 0, y: 1 }}
      style={StyleSheet.absoluteFill}
    />
    <View style={styles.topEdge} pointerEvents="none" />
  </View>
);

// A sheet mounts on the next frame and then springs in, so for a moment after the tap
// nothing acknowledges it and taps land again — and gorhom drops a re-`present()` of a
// sheet its queue already holds, leaving it registered at a stale position it can surface
// from later. So presenting is idempotent: ignored while this sheet is up, and for the
// length of its close animation.
//
// Timed from the moment the close STARTS, so it expires as the sheet finishes leaving.
// Stamped at the end instead — which is where `onDismiss` lands — it would run on past a
// sheet that is already gone, and the next tap on the row that opened it would do nothing.
const CLOSING_GUARD_MS = 350;

const AppSheet = forwardRef<BottomSheetModal, Props>(({ children, onDismiss, scrollable, snapPoints, footer, scrollResetKey }, ref) => {
  const { top, bottom } = useSafeAreaInsets();
  const [footerHeight, setFooterHeight] = useState(0);

  const modalRef = useRef<BottomSheetModal>(null);
  const scrollRef = useRef<ScrollView>(null);
  const presented = useRef(false);
  const closedAt = useRef(0);

  // Never animated: the content has just changed or is off-screen, so a smooth scroll
  // would either race the new layout or be a slide nobody is watching.
  const resetScroll = useCallback(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, []);

  // Content swapped in place. Runs on mount too, which is a no-op.
  useEffect(resetScroll, [scrollResetKey, resetScroll]);

  // The keyboard and the footer above it cover the lower part of the sheet, and the body doesn't
  // follow focus by itself, so a box low in a long form would be typed into unseen. iOS sends
  // didShow on every move of focus too, so a box focused with the keyboard already up is covered.
  // Room for the box's error line is kept too, since that line appears while typing. When it
  // does, the body grows and the box is brought up again: at the end of the form the first scroll
  // stops short, as there was no more body to scroll (SNW-96).
  const scrollY = useRef(0);
  const keyboardTop = useRef<number | null>(null);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
  }, []);
  const followFocus = useCallback(() => {
    const input = TextInput.State.currentlyFocusedInput();
    const top = keyboardTop.current;
    if (!presented.current || !input || top === null) return;
    input.measureInWindow((_x, y, _w, h) => {
      const over = focusScrollBy({ boxBottom: y + h, keyboardTop: top, footerHeight, fontScale: PixelRatio.getFontScale() });
      if (over > 0) scrollRef.current?.scrollTo({ y: scrollY.current + over, animated: true });
    });
  }, [footerHeight]);
  useEffect(() => {
    if (!scrollable) return;
    const shown = Keyboard.addListener("keyboardDidShow", (e) => {
      keyboardTop.current = e.endCoordinates.screenY;
      followFocus();
    });
    const hidden = Keyboard.addListener("keyboardDidHide", () => {
      keyboardTop.current = null;
    });
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [scrollable, followFocus]);

  const present = useCallback<BottomSheetModal["present"]>((data) => {
    if (presented.current || Date.now() - closedAt.current < CLOSING_GUARD_MS) return;
    presented.current = true;
    modalRef.current?.present(data);
  }, []);

  // Fires as an animation begins, so a close is known about at its start. This is what
  // lifts the gate: `onDismiss` lands only once the sheet has finished leaving, and the
  // force-close behind `dismiss()` can skip its completion callback altogether — either
  // way the gate would outlive the sheet and eat the tap meant to reopen it.
  const handleAnimate = useCallback((_from: number, to: number) => {
    if (to !== -1) return;
    presented.current = false;
    closedAt.current = Date.now();
  }, []);

  // Every dismissal funnels through here, whatever closed it.
  const handleDismiss = useCallback(() => {
    presented.current = false;
    // A dismissed sheet stays mounted in gorhom's queue, so its ScrollView keeps the offset
    // it was left at and reopens part-way down. Reset here rather than on present, since
    // this fires after the close animation where the jump can't be seen.
    resetScroll();
    onDismiss?.();
  }, [onDismiss, resetScroll]);

  // Owners get this handle, not gorhom's — `present` is the gated one above.
  useImperativeHandle(ref, () => ({
    present,
    // Only a sheet that is up. After a backdrop tap or a swipe the owner hears `onDismiss` and
    // closes its state, and usePresented then calls this on a sheet gorhom has already
    // unmounted; gorhom marks that sheet dismissing and drops every later present() (SNW-63).
    dismiss: (config) => {
      if (presented.current) modalRef.current?.dismiss(config);
    },
    snapToIndex: (index, config) => modalRef.current?.snapToIndex(index, config),
    snapToPosition: (position, config) => modalRef.current?.snapToPosition(position, config),
    expand: (config) => modalRef.current?.expand(config),
    collapse: (config) => modalRef.current?.collapse(config),
    close: (config) => modalRef.current?.close(config),
    forceClose: (config) => modalRef.current?.forceClose(config),
  }), [present]);

  const renderBackdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <BottomSheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={0.55}
        style={[props.style, styles.scrim]}
      />
    ),
    []
  );

  // Its own opaque bar, so scrolled content passes cleanly behind it; the scroll body pads
  // itself by the measured height.
  const renderFooter = useCallback(
    (props: BottomSheetFooterProps) => (
      <BottomSheetFooter {...props}>
        <View
          onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
          style={[styles.footer, { paddingBottom: bottom + spacing.md }]}
        >
          {footer}
        </View>
      </BottomSheetFooter>
    ),
    [footer, bottom]
  );

  // With a footer the body has to clear the bar; without one it clears the home indicator,
  // since a dynamically sized sheet ends at the bottom of the screen.
  const bodyPad = footer
    ? { paddingBottom: footerHeight + spacing.lg }
    : { paddingBottom: Math.max(bottom, spacing["2xl"]) };

  return (
    <BottomSheetModal
      ref={modalRef}
      onDismiss={handleDismiss}
      onAnimate={handleAnimate}
      // gorhom makes the sheet one accessible element by default, which hides every row in it
      // from VoiceOver.
      accessible={false}
      stackBehavior="push"
      enableDynamicSizing={!snapPoints}
      snapPoints={snapPoints}
      // A keyboard lifting a tall sheet stops at the status bar instead of passing under it.
      topInset={top}
      backdropComponent={renderBackdrop}
      backgroundComponent={SheetBackground}
      footerComponent={footer ? renderFooter : undefined}
      handleIndicatorStyle={styles.grabber}
      handleStyle={styles.handle}
      // keyboard-aware: the sheet lifts with the keyboard and restores on blur
      keyboardBehavior="interactive"
      keyboardBlurBehavior="restore"
      android_keyboardInputMode="adjustResize"
      // A drag that starts with the keyboard up closes the keyboard and is measured from
      // the un-lifted position, so a short swipe down puts the keyboard away and lets the
      // sheet settle back where it was. Without it the same swipe travels the height of
      // the keyboard and dismisses the whole form.
      enableBlurKeyboardOnGesture
    >
      {scrollable ? (
        <BottomSheetScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.content, bodyPad]}
          showsVerticalScrollIndicator={false}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          onScroll={onScroll}
          onContentSizeChange={followFocus}
        >
          {children}
        </BottomSheetScrollView>
      ) : (
        <BottomSheetView style={[styles.content, bodyPad]}>{children}</BottomSheetView>
      )}
    </BottomSheetModal>
  );
});

AppSheet.displayName = "AppSheet";

const styles = StyleSheet.create({
  bgClip: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    overflow: "hidden",
  },
  topEdge: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: "rgba(255,255,255,0.30)",
  },
  scrim: {
    backgroundColor: colors.scrim,
  },
  handle: {
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  grabber: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: "rgba(255,255,255,0.28)",
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xs,
    paddingBottom: spacing["2xl"],
    gap: spacing.lg,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.sheetBottom,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
});

export default AppSheet;
