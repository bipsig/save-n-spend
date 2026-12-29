import { test } from "node:test";
import assert from "node:assert/strict";
import "../test/node";

const w = require("@/lib/whatsNew") as typeof import("@/lib/whatsNew");
const { showsSheet } = require("@/lib/whatsNewGate") as typeof import("@/lib/whatsNewGate");
type Release = import("@/data/releaseNotes").Release;

const rel = (version: string, over: Partial<Release> = {}): Release => ({
  version, build: 1, date: "2026-12-28", headline: `Headline ${version}`,
  notes: [{ kind: "new", title: `New in ${version}.` }, { kind: "fixed", title: "A fix." }], ...over,
});
const R = [rel("0.3.0"), rel("0.2.1", { quiet: true }), rel("0.2.0", { headline: "The new look" }), rel("0.1.0")];

test("compareVersions orders by number, not text", () => {
  assert.ok(w.compareVersions("0.10.0", "0.9.0") > 0);
  assert.equal(w.compareVersions("0.1", "0.1.0"), 0);
  assert.ok(w.compareVersions("0.1.0", "0.1.1") < 0);
});

test("notes written ahead of a bump stay hidden", () => {
  assert.deepEqual(w.shippedFor("0.2.0", R).map((r) => r.version), ["0.2.0", "0.1.0"]);
});

test("previousRelease finds the version before, quiet ones included, listed or not", () => {
  assert.equal(w.previousRelease("0.3.0", R)?.version, "0.2.1");
  assert.equal(w.previousRelease("0.2.5", R)?.version, "0.2.1");
  assert.equal(w.previousRelease("0.1.0", R), undefined);
});

test("the post-update sheet: never on a fresh install or a quiet release, once per version, naming skipped ones", () => {
  assert.equal(w.sheetFor({ current: "0.3.0", lastSeen: "0.3.0", freshInstall: true }, R), null);
  assert.equal(w.sheetFor({ current: "0.2.1", lastSeen: "0.2.0", freshInstall: false }, R), null);
  assert.equal(w.sheetFor({ current: "0.3.0", lastSeen: "0.3.0", freshInstall: false }, R), null);
  assert.equal(w.sheetFor({ current: "0.9.0", lastSeen: "0.3.0", freshInstall: false }, R), null);
  const sheet = w.sheetFor({ current: "0.3.0", lastSeen: "0.1.0", freshInstall: false }, R);
  assert.equal(sheet?.release.version, "0.3.0");
  assert.deepEqual(sheet?.alsoNew.map((r) => r.version), ["0.2.0"]);
  assert.equal(w.alsoNewLine("0.1.0", sheet!.alsoNew), "Also new since 0.1.0: 0.2.0, the new look.");
  assert.deepEqual(w.sheetFor({ current: "0.3.0", lastSeen: null, freshInstall: false }, R)?.alsoNew, []);
});

test("the NEW tag shows until the current version is seen", () => {
  assert.equal(w.showsNewTag("0.3.0", "0.2.0", R), true);
  assert.equal(w.showsNewTag("0.3.0", "0.3.0", R), false);
  assert.equal(w.showsNewTag("0.2.1", "0.2.0", R), false);
});

test("highlights: the marked ones, else the new ones, at most three", () => {
  const many = rel("1.0.0", { notes: [1, 2, 3, 4].map((i) => ({ kind: "new" as const, title: `N${i}.` })) });
  assert.equal(w.highlightsOf(many).length, 3);
  const marked = rel("1.0.0", { notes: [{ kind: "fixed", title: "F.", highlight: true }, { kind: "new", title: "N." }] });
  assert.deepEqual(w.highlightsOf(marked).map((n) => n.title), ["F."]);
  assert.deepEqual(w.highlightsOf(rel("1.0.0", { quiet: true })), []);
});

test("sections, folding, counts, dates and months", () => {
  assert.deepEqual(w.sectionsOf(R[0]).map((s) => s.kind), ["new", "fixed"]);
  const seven = Array.from({ length: 7 }, (_, i) => ({ kind: "new" as const, title: `N${i}.` }));
  assert.deepEqual([w.foldNotes(seven, false).shown.length, w.foldNotes(seven, false).hidden], [5, 2]);
  assert.equal(w.foldNotes(seven.slice(0, 6), false).hidden, 0);
  assert.equal(w.countsLine(R[0]), "1 new · 1 fixed");
  assert.equal(w.formatReleaseDate("2026-12-29"), "29 Dec 2026");
  const groups = w.monthGroups([rel("0.2.0", { date: "2027-01-12" }), rel("0.1.1", { date: "2026-12-29" }), rel("0.1.0", { date: "2026-12-28" })]);
  assert.deepEqual(groups.map((g) => [g.label, g.releases.length]), [["January 2027", 1], ["December 2026", 2]]);
  assert.equal(w.sinceLine([rel("0.1.1", { date: "2026-12-29" }), rel("0.1.0")]), "2 versions since December 2026");
});

test("seven quick taps switch Diagnostics; a pause starts the count again", () => {
  let state = { count: 0, last: 0 };
  let t = 10_000;
  const lefts: number[] = [];
  let toggled = false;
  for (let i = 0; i < 7; i++) {
    t += 300;
    const r = w.nextTap(state.count, state.last, t);
    state = { count: r.count, last: t };
    if (r.toggle) toggled = true;
    else lefts.push(r.left);
  }
  assert.equal(toggled, true);
  assert.deepEqual(lefts, [6, 5, 4, 3, 2, 1]);
  assert.equal(w.nextTap(5, 0, 10_000).count, 1);
});

test("the sheet waits for sign-in, the notice, the wake gate, the tabs and the lock", () => {
  const ok = { hasSheet: true, signedIn: true, consentCurrent: true, awake: true, onTabs: true, unlocked: true };
  assert.equal(showsSheet(ok), true);
  for (const k of Object.keys(ok) as (keyof typeof ok)[]) assert.equal(showsSheet({ ...ok, [k]: false }), false, k);
});
