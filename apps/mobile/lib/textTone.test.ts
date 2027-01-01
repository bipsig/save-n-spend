import { test } from "node:test";
import assert from "node:assert/strict";
import { textToneFor } from "../theme/gradients";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/textTone.test.ts

test("a goal's stored colour becomes a text colour token, never none (SNS-358)", () => {
  assert.equal(textToneFor("success"), "success", "a colour token stays");
  assert.equal(textToneFor("teal"), "teal");
  assert.equal(textToneFor("green"), "success", "a tint name reads as its token, not default black");
  assert.equal(textToneFor("blue"), "info");
  assert.equal(textToneFor("violet"), "accent");
  assert.equal(textToneFor(undefined), "accent", "no colour: the chip's violet");
  assert.equal(textToneFor("#123456"), "accent", "anything else: violet");
  assert.equal(textToneFor("toString"), "accent", "an inherited key is not a token");
});
