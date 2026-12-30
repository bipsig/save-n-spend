import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LibraryExercise } from "@snack-n-sweat/types";
import { EXERCISE_TABLE, LIBRARY_KEY, libraryNameFor } from "./exercises";
import { normalizeName } from "./findFood";

const versions = readdirSync(__dirname)
    .map((f) => /^exercises\.v(\d+)\.json$/.exec(f))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ n: Number(m[1]), list: (JSON.parse(readFileSync(join(__dirname, m[0]), "utf8")) as { exercises: LibraryExercise[] }).exercises }))
    .sort((a, b) => a.n - b.n);

test("the list: 73 exercises, keys well formed and unique, names and aliases unique after normalising", () => {
    const list = EXERCISE_TABLE.exercises;
    assert.equal(list.length, 73);
    assert.equal(new Set(list.map((e) => e.key)).size, list.length);
    const seen = new Map<string, string>();
    for (const e of list) {
        assert.match(e.key, LIBRARY_KEY, e.key);
        assert.ok(["reps", "weight", "time"].includes(e.measure), e.key);
        assert.ok(!(e.measure === "weight" && e.bodyweight), `${e.key}: weighted can't be bodyweight`);
        for (const n of [e.name, ...e.aliases]) {
            const k = normalizeName(n);
            assert.ok(k, `${e.key}: empty name`);
            assert.ok(!seen.has(k), `"${n}" (${e.key}) is also ${seen.get(k)}`);
            seen.set(k, e.key);
        }
    }
    assert.equal(libraryNameFor("Dand"), "Hindu push-ups");
    assert.equal(libraryNameFor("lat pull-down"), "Lat pulldown");
    assert.equal(libraryNameFor("archer push-up"), undefined);
});

/** Keys of `older` that `newer` dropped or counts another way. */
const lost = (older: LibraryExercise[], newer: LibraryExercise[]): string[] => {
    const now = new Map(newer.map((e) => [e.key, e.measure]));
    return older.filter((e) => now.get(e.key) !== e.measure).map((e) => e.key);
};

test("every key of every version stays, with its measure, in every later version", () => {
    assert.ok(versions.length >= 1 && versions[versions.length - 1].n === EXERCISE_TABLE.version);
    for (let i = 1; i < versions.length; i++) {
        for (let j = 0; j < i; j++) assert.deepEqual(lost(versions[j].list, versions[i].list), [], `v${versions[j].n} → v${versions[i].n}`);
    }
    // The check itself, on a made-up next version that drops one key and recounts another.
    const v1 = versions[0].list;
    const bad = v1.filter((e) => e.key !== "push_up").map((e) => (e.key === "plank" ? { ...e, measure: "reps" as const } : e));
    assert.deepEqual(lost(v1, bad).sort(), ["plank", "push_up"]);
});
