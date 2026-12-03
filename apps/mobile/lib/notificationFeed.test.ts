import { test } from "node:test";
import assert from "node:assert/strict";
import type { INotification } from "@save-n-spend/types";
import { freshAlerts, writeMayNotify } from "./notifications";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/notificationFeed.test.ts
//
// Which bell rows the phone turns into a banner when they arrive (gaps row 87), and which writes
// reload the bell (gaps row 86).

const row = (id: string, type: INotification["type"], readAt: string | null = null): INotification =>
  ({ _id: id, userId: "u", type, title: `${type} ${id}`, body: "₹1.00", readAt, createdAt: "2026-11-16T05:00:00.000Z" });

test("the first load of a session only records what is there", () => {
  assert.deepEqual(freshAlerts(null, [row("a", "budgetExceeded")]), []);
});

test("a budget alert new since the last load is bannered once; read ones and other kinds are not", () => {
  const known = new Set(["a"]);
  const items = [row("c", "budgetWarning"), row("d", "budgetExceeded", "2026-11-16T05:01:00.000Z"), row("e", "billReminder"), row("f", "goalMilestone"), row("a", "budgetExceeded")];
  assert.deepEqual(freshAlerts(known, items).map((n) => n._id), ["c"]);
  assert.deepEqual(freshAlerts(new Set(items.map((n) => n._id)), items), []);
});

test("spending, paying a bill and contributing to a goal reload the bell; other writes don't", () => {
  for (const p of ["/transactions", "/transactions/abc", "/bills/abc/pay", "/goals/abc/contribute"]) assert.equal(writeMayNotify(p), true, p);
  for (const p of ["/notifications/read-all", "/users/me", "/accounts/abc", "/budgets", "/transactionsx"]) assert.equal(writeMayNotify(p), false, p);
});
