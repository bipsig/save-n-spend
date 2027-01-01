import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BADGE_MAX_FONT_SCALE,
  badgeText,
  HEADER_ACTION_SIZE,
  MIN_TARGET,
  TITLE_MIN_SCALE,
  headerActionIcon,
  hitSlopFor,
  orderHeaderActions,
  titleFontSize,
  type HeaderAction,
} from "./screenHeader";
import { appItems, moneyItems, screenTitles } from "../data/menu";

const noop = () => {};
const act = (kind: HeaderAction["kind"], label: string = kind): HeaderAction => ({ kind, label, onPress: noop });

test("New sits last at the right edge, whatever order the screen passes", () => {
  const kinds = (list: HeaderAction[]) => orderHeaderActions(list).map((a) => a.kind);
  assert.deepEqual(kinds([act("new"), act("export")]), ["export", "new"]);
  assert.deepEqual(kinds([act("edit"), act("export")]), ["export", "edit"]);
  assert.deepEqual(kinds([act("new"), act("reorder")]), ["reorder", "new"]);
  assert.deepEqual(kinds([act("new"), act("edit"), act("markAllRead"), act("export")]), ["markAllRead", "export", "edit", "new"]);
});

test("ordering keeps same-kind actions in the order given and doesn't touch the input", () => {
  const input = [act("new", "b"), act("export", "x"), act("new", "a")];
  assert.deepEqual(orderHeaderActions(input).map((a) => a.label), ["x", "b", "a"]);
  assert.deepEqual(input.map((a) => a.label), ["b", "x", "a"]);
  assert.deepEqual(orderHeaderActions([]), []);
});

test("each kind has one glyph; reorder shows a tick while the mode is on", () => {
  assert.equal(headerActionIcon({ kind: "new" }), "add");
  assert.equal(headerActionIcon({ kind: "export" }), "download");
  assert.equal(headerActionIcon({ kind: "edit" }), "edit");
  assert.equal(headerActionIcon({ kind: "reorder" }), "reorder");
  assert.equal(headerActionIcon({ kind: "markAllRead" }), "doneAll");
  assert.equal(headerActionIcon({ kind: "reorder", selected: true }), "check");
  assert.equal(headerActionIcon({ kind: "edit", selected: true }), "edit");
});

test("every header control reaches the 44 pt touch target", () => {
  assert.equal(HEADER_ACTION_SIZE + 2 * hitSlopFor(HEADER_ACTION_SIZE) >= MIN_TARGET, true);
  assert.equal(hitSlopFor(40), 2);
  assert.equal(hitSlopFor(36), 4);
  assert.equal(hitSlopFor(35), 5);
  assert.equal(hitSlopFor(44), 0);
  assert.equal(hitSlopFor(60), 0);
});

test("titles shrink from 30 pt to 24 pt before they end in an ellipsis", () => {
  assert.equal(Math.round(30 * TITLE_MIN_SCALE), 24);
});

test("a title keeps 30 pt when it fits, shrinks just enough, and stops at 24 pt", () => {
  assert.equal(titleFontSize(0, 300, 30), 30, "not measured yet");
  assert.equal(titleFontSize(200, 0, 30), 30, "box not measured yet");
  assert.equal(titleFontSize(300, 300, 30), 30);
  assert.equal(titleFontSize(330, 300, 30), 27, "27.27 rounds down to 27");
  assert.equal(titleFontSize(310, 300, 30), 29);
  assert.equal(titleFontSize(360, 300, 30), 25);
  assert.equal(titleFontSize(375, 300, 30), 24);
  assert.equal(titleFontSize(900, 300, 30), 24, "a long name stops at 24 pt and is truncated");
});

test("from AX1 a title may shrink to 24 pt on screen, not 24 pt before the text size (SNS-356)", () => {
  // "Investments" measured at the 2x cap: 440 pt wide in a 190 pt box.
  const size = titleFontSize(440, 190, 30, 3.1);
  assert.equal(size, 12.5, "fits: 12.5 pt, drawn at 2x = 25 pt");
  assert.ok(size * 2 * (440 / 60) <= 190, "the drawn title fits its box, so no ellipsis");
  assert.equal(titleFontSize(2000, 190, 30, 3.1), 12, "a very long title stops at 24 pt on screen (12 x 2)");
  assert.equal(titleFontSize(375, 300, 30, 1), 24, "default text size: unchanged");
  assert.equal(titleFontSize(375, 300, 30, 0.8), 24, "below default: unchanged");
  // Measured on the iPhone SE sim at AX5: "Add transaction" is 450.05 pt at 30 pt in a 295 pt
  // box, and at 19.5 pt it drew 295.39 pt, so 19.5 got "…". With the slack it is 19.
  assert.equal(titleFontSize(450.05, 295, 30, 3.571), 19, "AX5: a little room so the drawn title isn't cut");
  assert.equal(titleFontSize(300, 295, 30, 1), 29.5, "default text size: exact fit, as on main");
});

test("menu rows use the screens' own short names (D3)", () => {
  const labels = Object.fromEntries([...moneyItems, ...appItems].map((i) => [i.key, i.label]));
  assert.deepEqual(labels, {
    budget: "Budget",
    bills: "Bills",
    cashflow: "Cash flow",
    goals: "Goals",
    investments: "Investments",
    trips: "Trips",
    cover: "Warranties & returns",
    reviews: "Reviews",
    settings: "Settings",
    help: "Help & FAQ",
    feedback: "Report a problem",
  });
  assert.equal(screenTitles.activity, "Activity");
  assert.equal(screenTitles.accounts, "Accounts");
  assert.equal(screenTitles.categories, "Categories");
});

test("Highlights sits just left of Export, with the sparkles glyph (SNS-376)", () => {
  const kinds = (list: HeaderAction[]) => orderHeaderActions(list).map((a) => a.kind);
  assert.deepEqual(kinds([act("export"), act("highlights")]), ["highlights", "export"]);
  assert.deepEqual(kinds([act("new"), act("export"), act("highlights")]), ["highlights", "export", "new"]);
  assert.equal(headerActionIcon({ kind: "highlights" }), "sparkles");
});

test("a header badge reads nothing at 0 and stops at 9+ (SNS-376)", () => {
  assert.equal(badgeText(0), null);
  assert.equal(badgeText(-1), null);
  assert.equal(badgeText(1), "1");
  assert.equal(badgeText(4), "4");
  assert.equal(badgeText(9), "9");
  assert.equal(badgeText(10), "9+");
  // Capped so the badge's digits still fit its 18 pt circle at the largest text size.
  assert.equal(11 * BADGE_MAX_FONT_SCALE <= 15, true);
});
