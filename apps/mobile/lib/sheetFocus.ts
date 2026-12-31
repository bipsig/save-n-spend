import { spacing } from "../theme/spacing";
import { fontSize } from "../theme/typography";

// System text's line box is about 1.2× its size; a little over, so the line is never clipped.
const LINE = 1.25;

// Room under a focused box for the one-line error its field (components/ui/Input) can show while
// typing: the field's gap, then a line of xs text at the user's text size. Reserved at focus,
// since a line that appears later brings on no scroll of its own.
export const errorRoom = (fontScale: number): number =>
  spacing.sm + Math.ceil(fontSize.xs * Math.max(fontScale, 1) * LINE);

/** How far a sheet's body scrolls so a focused box and its error line end above the footer
 * sitting on the keyboard, with a margin. 0 when they already do. Window coordinates. */
export const focusScrollBy = ({
  boxBottom,
  keyboardTop,
  footerHeight,
  fontScale,
}: {
  boxBottom: number;
  keyboardTop: number;
  footerHeight: number;
  fontScale: number;
}): number => Math.max(0, boxBottom + errorRoom(fontScale) - (keyboardTop - footerHeight - spacing.md));
