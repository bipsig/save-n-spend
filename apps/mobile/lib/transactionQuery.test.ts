import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQuery, feedFilters, summaryPath, uniqueById } from "./transactionQuery";

const RANGE = { startDate: "2026-11-01", endDate: "2026-11-30" };

test("with no filters the card asks for the range alone under the trips rule", () => {
  assert.equal(summaryPath(RANGE), "/transactions/summary?startDate=2026-11-01&endDate=2026-11-30&trips=entries");
  assert.equal(summaryPath({}), "/transactions/summary?trips=entries");
  assert.equal(summaryPath({ ...RANGE, category: [], account: [], search: "" }), summaryPath(RANGE));
});

test("every list filter reaches the card's request", () => {
  const path = summaryPath({ ...RANGE, category: ["c1", "c2"], account: ["a1"], type: "expense", search: "big basket" });
  assert.equal(path, "/transactions/summary?startDate=2026-11-01&endDate=2026-11-30&category=c1%2Cc2&account=a1&type=expense&search=big%20basket&trips=entries");
});

test("the card and the list send the same filters", () => {
  const params = { ...RANGE, category: ["c1"], account: ["a1", "a2"], type: "income" as const, search: "rent" };
  assert.equal(summaryPath(params), `/transactions/summary${buildQuery(feedFilters(params))}`);
  const list = new URLSearchParams(buildQuery({ page: 1, limit: 20, ...feedFilters(params) }));
  const card = new URLSearchParams(summaryPath(params).split("?")[1]);
  list.delete("page");
  list.delete("limit");
  assert.deepEqual([...card.entries()], [...list.entries()]);
});

test("each filter change is a different request and a different cache entry", () => {
  const variants = [
    RANGE,
    { ...RANGE, category: ["c1"] },
    { ...RANGE, category: ["c1", "c2"] },
    { ...RANGE, account: ["a1"] },
    { ...RANGE, type: "expense" as const },
    { ...RANGE, type: "transfer" as const },
    { ...RANGE, search: "a" },
    { ...RANGE, search: "ab" },
    { startDate: "2026-10-01", endDate: "2026-10-31" },
  ];
  assert.equal(new Set(variants.map(summaryPath)).size, variants.length);
});

test("a row repeated across two pages shows once, where it first came (gaps row 57)", () => {
  const page1 = [{ _id: "a" }, { _id: "b" }, { _id: "c" }];
  const page2 = [{ _id: "c" }, { _id: "d" }];
  assert.deepEqual(uniqueById([...page1, ...page2]).map((r) => r._id), ["a", "b", "c", "d"]);
  assert.deepEqual(uniqueById([]), []);
});
