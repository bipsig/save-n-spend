import { test } from "node:test";
import assert from "node:assert/strict";
import type { ExerciseMeasure, ExerciseSet } from "@snack-n-sweat/types";
import { bestOf, volumeOf } from "./exerciseMath";
import cases from "./exercises.cases.json";

test("best set and volume per measure, from the cases the app shares", () => {
    for (const c of cases.cases) {
        const measure = c.measure as ExerciseMeasure;
        const sets = c.sets as ExerciseSet[];
        assert.deepEqual(bestOf(measure, sets), c.best, c.name);
        assert.equal(volumeOf(measure, sets), c.volume, c.name);
    }
    assert.ok(cases.cases.length >= 10);
});
