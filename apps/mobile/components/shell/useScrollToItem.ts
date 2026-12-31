import { useEffect, useRef } from "react";
import type { ScrollView, View } from "react-native";
import { router } from "expo-router";
import { spacing } from "@/theme";

/**
 * Scrolls a ScreenScaffold screen to the row a notification named (gaps row 174): Bills and
 * Goals take `?focus=<id>`. The row with that id is measured against the scroll content once it
 * is laid out, the scroll lands with it a little below the top, and the param is cleared so
 * coming back doesn't jump again. A focus whose row isn't on the screen does nothing.
 */
export const useScrollToItem = (focus: string | undefined) => {
  const scrollRef = useRef<ScrollView>(null);
  const row = useRef<View>(null);
  const done = useRef<string | null>(null);

  const scrollToRow = () => {
    // getInnerViewRef is on ScrollView in RN 0.81 but missing from its .d.ts. The typed
    // getInnerViewNode returns a node number, which the new architecture's measureLayout refuses.
    const inner = (scrollRef.current as unknown as { getInnerViewRef(): View | null } | null)?.getInnerViewRef();
    if (!focus || done.current === focus || !row.current || !inner) return;
    done.current = focus;
    row.current.measureLayout(inner, (_x, y) => {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - spacing.lg), animated: true });
      router.setParams({ focus: undefined });
    }, () => {});
  };

  // A tap for this same screen sets a new focus on rows already laid out, so no onLayout comes.
  useEffect(scrollToRow, [focus]);

  return {
    scrollRef,
    /** Spread on each row's outer view; only the focused row takes them. */
    rowProps: (id: string) => (id === focus ? { ref: row, onLayout: scrollToRow } : {}),
  };
};
