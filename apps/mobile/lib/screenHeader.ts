import { fitFontSize } from "./fitText";
import type { IconName } from "./icons";

export type HeaderActionKind = "reorder" | "markAllRead" | "export" | "edit" | "list" | "new";

export type HeaderAction = {
  kind: HeaderActionKind;
  /** What VoiceOver says. Name the thing: "New budget", "Edit trip", "Export". */
  label: string;
  onPress: () => void;
  /** Drawn dimmed, e.g. Edit while the record is still loading. */
  disabled?: boolean;
  /** Reorder only: the screen is in reorder mode, so the circle shows a filled tick. */
  selected?: boolean;
};

/** Every header action is one circle this size (mockup 01, D1 C). */
export const HEADER_ACTION_SIZE = 40;
/** Apple's minimum touch target. */
export const MIN_TARGET = 44;
/** A title that doesn't fit shrinks to this share of 30 pt (24 pt) before it ends in "…". */
export const TITLE_MIN_SCALE = 0.8;

/** The most a title grows with the text size (ScreenHeader's cap). */
export const TITLE_MAX_FONT_SCALE = 2;
const TITLE_FIT_SLACK = 0.98;

/**
 * A title's size before the text size multiplies it: 30 pt when it fits, else just small enough,
 * never below 24 pt ON SCREEN (then "…"). `naturalWidth` is measured at the scaled size, so from
 * AX1 the floor is divided by that scale: left at 24 pt before scaling, AX5 drew at least 48 pt
 * and cut "Investments" to "Invest…".
 */
export const titleFontSize = (naturalWidth: number, boxWidth: number, base: number, fontScale = 1): number => {
  const grown = Math.min(Math.max(fontScale, 1), TITLE_MAX_FONT_SCALE);
  // Above the default size, fit into 98% of the box: a title's width isn't exactly linear in its
  // size, and at AX5 "Add transaction" at 19.5 pt drew 295.4 pt in a 295 pt box and got its "…".
  const box = fontScale > 1 ? boxWidth * TITLE_FIT_SLACK : boxWidth;
  return fitFontSize(naturalWidth, box, base, TITLE_MIN_SCALE / grown);
};

// New is last so it always sits at the right edge, whatever else the screen has.
const ORDER: HeaderActionKind[] = ["reorder", "markAllRead", "export", "edit", "list", "new"];

export const orderHeaderActions = (actions: readonly HeaderAction[]): HeaderAction[] =>
  actions
    .map((action, i) => ({ action, i }))
    .sort((a, b) => ORDER.indexOf(a.action.kind) - ORDER.indexOf(b.action.kind) || a.i - b.i)
    .map(({ action }) => action);

const ICONS: Record<HeaderActionKind, IconName> = {
  reorder: "reorder",
  markAllRead: "doneAll",
  export: "download",
  edit: "edit",
  list: "list",
  new: "add",
};

export const headerActionIcon = (action: Pick<HeaderAction, "kind" | "selected">): IconName =>
  action.kind === "reorder" && action.selected ? "check" : ICONS[action.kind];

/** Padding that grows a control of `size` to at least the minimum touch target. */
export const hitSlopFor = (size: number, target = MIN_TARGET): number =>
  Math.max(0, Math.ceil((target - size) / 2));
