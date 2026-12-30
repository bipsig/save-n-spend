import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../../test/node";
import type { Activity, ActivityTable } from "@snack-n-sweat/types";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
const { activityFor, burnedKcal, burnedPreview, effortDoesNotChange } = require("./burned") as typeof import("./burned");

const a = (code: string, met10: number, description: string, kind: Activity["kind"], sport: Activity["sport"], effort: Activity["effort"]): Activity => ({ code, met10, description, kind, sport, effort });

// Rows from design 11.3 (2024 Adult Compendium values).
const table: ActivityTable = {
  version: 1,
  activities: [
    a("15030", 55, "Badminton, social singles and doubles, general", "sport", "badminton", "easy"),
    a("15020", 70, "Badminton, competitive", "sport", "badminton", "moderate"),
    a("15025", 90, "Badminton, competitive, match play", "sport", "badminton", "hard"),
    a("15150", 48, "Cricket, batting, bowling, fielding", "sport", "cricket", "easy"),
    a("15150", 48, "Cricket, batting, bowling, fielding", "sport", "cricket", "moderate"),
    a("15150", 48, "Cricket, batting, bowling, fielding", "sport", "cricket", "hard"),
    a("12020", 75, "Jogging, general, self-selected pace", "run", null, "easy"),
  ],
};
const base = { table, kind: "sport" as const, sport: "badminton" as const, effort: "easy" as const, minutes: 45, weightG: 71400, weightDay: "2026-12-28", today: "2026-12-28", masked: false };

test("45 minutes of social badminton at 71.4 kg is about 290 kcal (design 11.1)", () => {
  assert.equal(burnedKcal(55, 71400, 45), 290);
  const p = burnedPreview(base);
  assert.equal(p.kind, "estimate");
  if (p.kind !== "estimate") return;
  assert.equal(p.line, "About 290 kcal burned");
  assert.equal(p.under, "From your weight (71.4 kg) and the Compendium's value for badminton, social singles and doubles, general (5.5 MET)");
});

test("no weight: no estimate and no default weight", () => {
  assert.deepEqual(burnedPreview({ ...base, weightG: null, weightDay: null }), { kind: "needs-weight", line: "Add your weight to see calories burned" });
});

test("Other has no estimate; a sport needs picking first", () => {
  assert.equal(burnedPreview({ ...base, kind: "other", sport: null }).line, "No estimate for Other");
  assert.equal(burnedPreview({ ...base, sport: null }).kind, "none");
});

test("effort picks a different activity, except where the Compendium has one value", () => {
  assert.equal(activityFor(table, "sport", "badminton", "hard")?.code, "15025");
  assert.equal(activityFor(table, "run", null, "easy")?.code, "12020");
  assert.equal(effortDoesNotChange(table, "sport", "cricket"), true);
  assert.equal(effortDoesNotChange(table, "sport", "badminton"), false);
});

test("a weight older than 90 days is still used, and the line says so; privacy mode masks the figures", () => {
  const old = burnedPreview({ ...base, weightDay: "2026-08-12" });
  assert.equal(old.kind === "estimate" && old.under.startsWith("From your weight from 12 Aug"), true);
  const masked = burnedPreview({ ...base, masked: true });
  assert.equal(masked.kind === "estimate" && masked.line, "About ••• kcal burned");
  assert.equal(masked.kind === "estimate" && masked.under.includes("71.4"), false);
});

test("a Gym workout of only bodyweight exercises previews the calisthenics row, as the server saves it", () => {
  const gym: ActivityTable = {
    version: 2,
    activities: [
      a("02061", 50, "Health club exercise classes, general, gym/weight training combined in one visit", "gym", null, "moderate"),
      { ...a("02022", 38, "Calisthenics (e.g., pushups, sit ups, pull-ups, lunges), moderate effort", "gym", null, "moderate"), variant: "bodyweight" },
    ],
  };
  const g = { ...base, table: gym, kind: "gym" as const, sport: null, effort: "moderate" as const, minutes: 40, weightG: 70000 };
  const line = (exercises?: { bodyweight: boolean }[]) => { const p = burnedPreview({ ...g, exercises }); return p.kind === "estimate" ? p.under : p.line; };
  assert.match(line([{ bodyweight: true }, { bodyweight: true }]), /calisthenics.*\(3\.8 MET\)/);
  assert.match(line([{ bodyweight: true }, { bodyweight: false }]), /health club.*\(5\.0 MET\)/);
  assert.match(line([]), /health club/, "no exercises: today's Gym row");
  assert.match(line(undefined), /health club/);
  assert.equal(activityFor(gym, "gym", null, "moderate")?.code, "02061", "the plain row without asking for the variant");
  // Only Gym: a Yoga workout with bodyweight exercises keeps its own row.
  assert.equal(burnedPreview({ ...g, kind: "yoga", exercises: [{ bodyweight: true }] }).kind, "none");
});
