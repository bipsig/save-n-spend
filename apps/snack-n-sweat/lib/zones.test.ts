import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} });
fake("expo-file-system/legacy", { cacheDirectory: "/cache/", documentDirectory: "/docs/" });
fake("expo-constants", { default: { expoConfig: {} } });
fake("expo-sharing", { isAvailableAsync: async () => true, shareAsync: async () => {} });
fake("expo-print", { printToFileAsync: async () => ({ uri: "/cache/print.pdf" }) });
const { allZones, cityOf, offsetLabel, searchZones } = require("./zones") as typeof import("./zones");
const { exportFileName } = require("./exportData") as typeof import("./exportData");

test("the zone list has Kolkata and UTC, and a search reads underscores as spaces", () => {
  const zones = allZones();
  assert.ok(zones.includes("Asia/Kolkata"));
  assert.ok(zones.includes("UTC"));
  assert.deepEqual(searchZones("new york", ["America/New_York", "Asia/Kolkata"]), ["America/New_York"]);
  assert.deepEqual(searchZones("KOLK", ["America/New_York", "Asia/Kolkata"]), ["Asia/Kolkata"]);
  assert.equal(searchZones("  ", ["UTC"]).length, 1);
});

test("offsets and city names read as people say them", () => {
  const winter = new Date("2026-12-28T12:00:00Z");
  assert.equal(offsetLabel("Asia/Kolkata", winter), "UTC+5:30");
  assert.equal(offsetLabel("America/New_York", winter), "UTC−5");
  assert.equal(offsetLabel("UTC", winter), "UTC");
  assert.equal(cityOf("America/Argentina/Buenos_Aires"), "Buenos Aires");
});

test("the export keeps the server's file name, or makes one from today", () => {
  assert.equal(exportFileName('attachment; filename="snack-n-sweat-2026-12-28.json"', "json", "2026-12-01"), "snack-n-sweat-2026-12-28.json");
  assert.equal(exportFileName(null, "csv", "2026-12-28"), "snack-n-sweat-2026-12-28.csv");
  assert.equal(exportFileName('attachment; filename="../../x.json"', "json", "2026-12-28"), "snack-n-sweat-2026-12-28.json", "a path in the name is never used");
});

test("an engine's old zone names show under today's, once", () => {
  const zones = allZones();
  assert.equal(zones.includes("Asia/Calcutta"), false);
  assert.equal(zones.filter((z) => z === "Asia/Kolkata").length, 1);
});
