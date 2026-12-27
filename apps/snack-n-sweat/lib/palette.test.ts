import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

fake("react-native", { useColorScheme: () => "light" });
const { palettes, schemeOf } = require("@/theme/colors") as typeof import("@/theme/colors");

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

test("Daylight and Night carry the same tokens", () => {
  assert.deepEqual(Object.keys(palettes.night).sort(), Object.keys(palettes.day).sort());
});

test("every token is a #RRGGBB or an rgba() colour", () => {
  for (const palette of Object.values(palettes)) {
    for (const [token, value] of Object.entries(palette)) {
      assert.match(value, /^(#[0-9A-F]{6}|rgba\(\d+,\d+,\d+,(0|1|0?\.\d+)\))$/, token);
    }
  }
});

test("text reads on the ground and on cards in both palettes (WCAG AA)", () => {
  for (const [name, p] of Object.entries(palettes)) {
    for (const ground of [p.bg, p.card]) {
      assert.ok(contrast(p.ink, ground) >= 4.5, `${name} ink`);
      assert.ok(contrast(p.primary, ground) >= 4.5, `${name} primary`);
    }
  }
});

test("white on the brand gradient's deep stop passes for bold CTA text (3:1)", () => {
  assert.ok(contrast(palettes.day.onBrand, palettes.day.brandDeep) >= 3);
});

test("the phone's dark appearance picks Night, anything else Daylight", () => {
  assert.equal(schemeOf("dark"), "night");
  assert.equal(schemeOf("light"), "day");
  assert.equal(schemeOf(null), "day");
});
