import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, Fragment, type ReactElement } from "react";
import { useKeyboardDoneId } from "./keyboardDone";

// react-dom comes in with expo-router (a peer of @expo/metro-runtime) and has no types here.
const { renderToStaticMarkup } = require("react-dom/server") as { renderToStaticMarkup: (node: ReactElement) => string };

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/keyboardDone.test.ts

test("every field on a screen gets its own Done bar id (SNS-258)", () => {
  const ids: string[] = [];
  const Field = () => {
    ids.push(useKeyboardDoneId());
    return null;
  };
  // A form like AccountPicker's: two fields side by side, and one nested deeper.
  renderToStaticMarkup(
    createElement(Fragment, null, createElement(Field), createElement(Field), createElement("div", null, createElement(Field))),
  );

  assert.equal(ids.length, 3);
  assert.equal(new Set(ids).size, 3, `ids repeat: ${ids.join(", ")}`);
  for (const id of ids) assert.match(id, /^sns-keyboard-done-.+/);
});
