import { test } from "node:test";
import assert from "node:assert/strict";

test("a notification kind newer than the app gets a plain bell look (gaps row 319)", async () => {
  const { lookFor, LOOK } = await import("./notifications");
  assert.deepEqual(lookFor("billReminder"), LOOK.billReminder);
  assert.deepEqual(lookFor("someKindFrom2030"), { icon: "bell", tint: "violet" });
  assert.deepEqual(lookFor("toString"), { icon: "bell", tint: "violet" });
});

test("a burst of arriving notifications reads the feed once (gaps row 314)", async (t) => {
  const { trailing } = await import("./notifications");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let reads = 0;
  const reload = trailing(() => { reads += 1; }, 400);
  for (let i = 0; i < 10; i += 1) { reload.call(); t.mock.timers.tick(30); }
  assert.equal(reads, 0);
  t.mock.timers.tick(400);
  assert.equal(reads, 1);
  reload.call();
  reload.cancel();
  t.mock.timers.tick(1000);
  assert.equal(reads, 1);
});
