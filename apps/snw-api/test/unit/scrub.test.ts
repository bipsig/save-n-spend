import { test } from "node:test";
import assert from "node:assert/strict";
import { scrubQuotes } from "../../src/utils/scrub";

test("straight, backtick and curly quotes are scrubbed; an apostrophe in a word is not a quote", () => {
    assert.equal(scrubQuotes(`near "paneer tikka", 'paneer tikka' and \`paneer tikka\``), 'near "·", "·" and "·"');
    assert.equal(scrubQuotes("near “paneer tikka” here"), 'near "·" here');
    assert.equal(scrubQuotes("can’t find ‘Sagnik’s paneer tikka’ today"), 'can’t find "·" today');
    assert.equal(scrubQuotes("can't find it and don't retry"), "can't find it and don't retry");
});

test("a quote that spans a line is scrubbed, and the stack frames after it are kept", () => {
    assert.equal(scrubQuotes('near "paneer\ntikka" here'), 'near "·" here');
    assert.equal(
        scrubQuotes("Error: near “paneer\ntikka”\n    at Progress (http://127.0.0.1:8082/index.bundle:1:2)"),
        'Error: near "·"\n    at Progress (http://127.0.0.1:8082/index.bundle:1:2)',
    );
});
