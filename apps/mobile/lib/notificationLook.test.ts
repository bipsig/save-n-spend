import { test } from "node:test";
import assert from "node:assert/strict";

test("a notification kind newer than the app gets a plain bell look (gaps row 319)", async () => {
  const { lookFor, LOOK } = await import("./notifications");
  assert.deepEqual(lookFor("billReminder"), LOOK.billReminder);
  assert.deepEqual(lookFor("someKindFrom2030"), { icon: "bell", tint: "violet" });
  assert.deepEqual(lookFor("toString"), { icon: "bell", tint: "violet" });
});
