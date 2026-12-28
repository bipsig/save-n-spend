import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import "../test/node";

const { colors } = require("@/theme/colors") as typeof import("@/theme/colors");

const rgb = (value: string): number[] => {
  const n = parseInt(value.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const luminance = (value: string): number => {
  const [r, g, b] = rgb(value).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test("every token is a #RRGGBB or an rgba() colour", () => {
  for (const [token, value] of Object.entries(colors)) {
    assert.match(value, /^(#[0-9A-F]{6}|rgba\(\d+,\d+,\d+,(0|1|0?\.\d+)\))$/, token);
  }
});

test("text reads on the ground and on cards (WCAG AA)", () => {
  for (const ground of [colors.bg, colors.card]) {
    assert.ok(contrast(colors.ink, ground) >= 4.5, "ink");
    assert.ok(contrast(colors.primary, ground) >= 4.5, "primary");
  }
});

test("white on the brand gradient's deep stop passes for bold CTA text (3:1)", () => {
  assert.ok(contrast(colors.onBrand, colors.brandDeep) >= 3);
});

test("dark only, like Save n Spend: the app never follows the phone's appearance", () => {
  const app = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "app.json"), "utf8")).expo;
  assert.equal(app.userInterfaceStyle, "dark");
  assert.equal(app.splash.dark, undefined, "one splash");
  assert.equal(app.splash.backgroundColor, colors.bg);
  const root = path.join(__dirname, "..");
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) && !e.name.endsWith(".test.ts") ? [path.join(dir, e.name)] : []);
  const following = ["app", "components", "lib", "store", "theme"].flatMap((d) => files(path.join(root, d)))
    .filter((f) => /useColorScheme|\bAppearance\b/.test(fs.readFileSync(f, "utf8")))
    .map((f) => path.relative(root, f));
  assert.deepEqual(following, []);
});
