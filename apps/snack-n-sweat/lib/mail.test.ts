import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

fake("react-native", { AccessibilityInfo: { announceForAccessibility: () => {} }, Linking: { openURL: async () => {} } });
fake("expo-haptics", { impactAsync: async () => {}, selectionAsync: async () => {}, notificationAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} });
const { mailUs } = require("./mail") as typeof import("./mail");
const { DATA_REQUEST_EMAIL } = require("./notice") as typeof import("./notice");
const { useToast } = require("@/store/toast") as typeof import("@/store/toast");

test("a mail app that opens gets the address and subject, and no toast shows", async () => {
  useToast.getState().dismiss();
  const opened: string[] = [];
  await mailUs("Snack n Sweat data request", async (url) => { opened.push(url); });
  assert.deepEqual(opened, [`mailto:${DATA_REQUEST_EMAIL}?subject=Snack%20n%20Sweat%20data%20request`]);
  assert.equal(useToast.getState().current, null);
});

test("with no mail app, a toast names the address instead of nothing happening", async () => {
  useToast.getState().dismiss();
  await mailUs("Snack n Sweat password", async () => { throw new Error("Unable to open URL"); });
  const shown = useToast.getState().current;
  assert.equal(shown?.tone, "error");
  assert.equal(shown?.message, `No mail app opened. Write to ${DATA_REQUEST_EMAIL}`);
  useToast.getState().dismiss();
});
