import { test } from "node:test";
import assert from "node:assert/strict";
import { errorRoom, focusScrollBy } from "./sheetFocus";
import { spacing } from "../theme/spacing";
import { fontSize } from "../theme/typography";

// An iPhone SE with the decimal pad and its Done strip up, under a one-button footer.
const keyboardTop = 407;
const footerHeight = 80;
const limit = keyboardTop - footerHeight - spacing.md;

test("SNS-297: a focused box lifts far enough that its error line ends above the footer, at default text and AX5", () => {
  for (const fontScale of [1, 3.571]) {
    const errorLine = spacing.sm + fontSize.xs * fontScale * 1.2;
    // Just above the footer: the box alone fits, its error line would not.
    for (const boxBottom of [limit - 1, limit, limit + 120]) {
      const by = focusScrollBy({ boxBottom, keyboardTop, footerHeight, fontScale });
      assert.ok(boxBottom - by + errorLine <= limit, `scale ${fontScale}, box at ${boxBottom}: scrolled ${by}`);
    }
  }
});

test("SNS-297: a box with room for its error line under it doesn't scroll", () => {
  assert.equal(focusScrollBy({ boxBottom: 200, keyboardTop, footerHeight, fontScale: 1 }), 0);
  assert.equal(focusScrollBy({ boxBottom: limit - errorRoom(1), keyboardTop, footerHeight, fontScale: 1 }), 0);
});

test("SNS-297: the room for an error line grows with the text size and never shrinks below default", () => {
  assert.ok(errorRoom(3.571) > errorRoom(1));
  assert.equal(errorRoom(0.8), errorRoom(1));
});
