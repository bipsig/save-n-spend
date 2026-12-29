import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { createElement, Fragment, type ReactElement } from "react";
import { focusNextFrame, useKeyboardDoneId } from "./keyboardDone";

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

test("a field with a Done bar is focused a frame after mounting, never at once (SNS-258)", () => {
  const queued: (() => void)[] = [];
  const cancelled: number[] = [];
  const frames = { request: (cb: () => void) => queued.push(cb) - 1, cancel: (id: number) => cancelled.push(id) };
  let focused = 0;

  const cancel = focusNextFrame(() => { focused += 1; }, frames);
  assert.equal(focused, 0, "not focused in the same frame the field and its bar mount");
  queued[0]();
  assert.equal(focused, 1, "focused on the next frame");

  // Unmounted before the frame: the focus is dropped.
  focusNextFrame(() => { focused += 1; }, frames)();
  assert.deepEqual(cancelled, [1]);
  cancel();
});

test("no field uses native autoFocus; Input turns it into a focus after the bar (SNS-258)", () => {
  const root = join(__dirname, "..");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name) && !name.endsWith(".test.ts")) files.push(path);
    }
  };
  walk(join(root, "app"));
  walk(join(root, "components"));

  const uses = files.filter((f) => /\bautoFocus\b/.test(readFileSync(f, "utf8"))).map((f) => relative(root, f));
  assert.deepEqual(uses, [join("components", "ui", "Input.tsx")]);
});
