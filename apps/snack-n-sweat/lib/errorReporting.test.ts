import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

const keychain = new Map<string, string>();
fake("expo-secure-store", {
  getItemAsync: async (k: string) => keychain.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void keychain.set(k, v),
  deleteItemAsync: async (k: string) => void keychain.delete(k),
});
fake("expo-file-system/legacy", {
  documentDirectory: "/docs/",
  readAsStringAsync: async () => { throw new Error("missing"); },
  writeAsStringAsync: async () => {},
  deleteAsync: async () => {},
  getInfoAsync: async () => ({ exists: false }),
  makeDirectoryAsync: async () => {},
});
fake("expo-constants", { __esModule: true, default: { expoConfig: { version: "0.1.1", ios: { buildNumber: "2" } } } });

const er = require("@/lib/errorReporting") as typeof import("@/lib/errorReporting");
const { useSession } = require("@/store/session") as typeof import("@/store/session");

test("quoted values never leave the phone, and the message is cut at 300", () => {
  assert.equal(er.scrubMessage("Cannot read properties of undefined (reading 'paneer tikka')"), 'Cannot read properties of undefined (reading "·")');
  assert.equal(er.scrubMessage('Unexpected token "dal makhani" in `aloo`'), 'Unexpected token "·" in "·"');
  assert.equal(er.scrubMessage("can't find 'x' and don't retry"), "can't find \"·\" and don't retry");
  assert.equal(er.scrubMessage("a".repeat(400)).length, 300);
});

test("the screen is the route pattern, groups dropped", () => {
  assert.equal(er.screenPattern(["(app)", "(tabs)", "food"]), "/food");
  assert.equal(er.screenPattern(["(app)", "whats-new", "[version]"]), "/whats-new/[version]");
  assert.equal(er.screenPattern([]), "/");
});

test("a crash boundary names its own screen from the route name, and leaves groups to the root", () => {
  assert.equal(er.routeScreen("crash-test"), "/crash-test");
  assert.equal(er.routeScreen("whats-new/[version]"), "/whats-new/[version]");
  assert.equal(er.routeScreen("whats-new/index"), "/whats-new");
  assert.equal(er.routeScreen("(auth)"), undefined);
});

test("the body carries only the listed fields, scrubbed, with this build's version", () => {
  const err = new Error("reading 'masala dosa'");
  const body = er.clientErrorBody(err, "/food-entry", "7K2QXB");
  assert.deepEqual(Object.keys(body).sort(), ["appVersion", "message", "requestId", "screen", "stack"]);
  assert.deepEqual([body.message, body.screen, body.requestId, body.appVersion], ['reading "·"', "/food-entry", "7K2QXB", "0.1.1"]);
  assert.equal(er.clientErrorBody("plain", "/", "7K2QXB").message, "plain");
  assert.equal(er.APP_VERSION_LABEL, "0.1.1 (2)");
});

test("the stack is scrubbed too: Hermes repeats the message on its first line", () => {
  const err = new Error('tab throw near "paneer tikka" on purpose');
  err.stack = 'Error: tab throw near "paneer tikka" on purpose\n    at Progress (http://127.0.0.1:8082/index.bundle:1:2)';
  const body = er.clientErrorBody(err, "/progress", "7K2QXB");
  assert.equal(body.message, 'tab throw near "·" on purpose');
  assert.equal(body.stack, 'Error: tab throw near "·" on purpose\n    at Progress (http://127.0.0.1:8082/index.bundle:1:2)');
  assert.ok(!JSON.stringify(body).includes("paneer"));
  assert.equal(er.scrubStack("x".repeat(5000)).length, 4000);
});

test("curly quotes and quotes that span a line are scrubbed too", () => {
  assert.equal(er.scrubMessage("near “paneer tikka” here"), 'near "·" here');
  assert.equal(er.scrubMessage("can’t find ‘Sagnik’s paneer tikka’ today"), 'can’t find "·" today');
  assert.equal(er.scrubMessage('near "paneer\ntikka" here'), 'near "·" here');
  assert.equal(
    er.scrubStack("Error: near “paneer tikka”\n    at Progress (http://127.0.0.1:8082/index.bundle:1:2)"),
    'Error: near "·"\n    at Progress (http://127.0.0.1:8082/index.bundle:1:2)',
  );
});

test("reporting returns its Ref at once, sends the token when signed in, and never throws", async () => {
  await useSession.getState().signIn({ accessToken: "h.e30.s", refreshToken: "r", user: { _id: "u1" } as never, consentCurrent: true });
  er.setCurrentScreen("/progress");
  const calls: { url: string; init: RequestInit }[] = [];
  let resolve!: () => void;
  const pending = new Promise<Response>((r) => { resolve = () => r(new Response("{}")); });
  const ref = er.reportError(new Error("boom"), { send: ((url: string, init: RequestInit) => { calls.push({ url, init }); return pending; }) as typeof fetch });
  assert.match(ref, /^[2-9A-HJKMNP-Z]{6}$/);
  assert.equal(calls.length, 1, "sent before the reply");
  const headers = calls[0].init.headers as Record<string, string>;
  assert.match(calls[0].url, /\/diagnostics\/client-errors$/);
  assert.deepEqual([headers["X-Request-Id"], headers.Authorization], [ref, "Bearer h.e30.s"]);
  assert.equal(JSON.parse(String(calls[0].init.body)).screen, "/progress");
  resolve();

  // The crash screen makes its Ref first and names its own screen.
  const send = ((url: string, init: RequestInit) => { calls.push({ url, init }); return Promise.resolve(new Response("{}")); }) as typeof fetch;
  assert.equal(er.reportError(new Error("boom"), { screen: "/crash-test", requestId: "ABC234", send }), "ABC234");
  assert.equal((calls[1].init.headers as Record<string, string>)["X-Request-Id"], "ABC234");
  assert.equal(JSON.parse(String(calls[1].init.body)).screen, "/crash-test");

  assert.doesNotThrow(() => er.reportError(new Error("x"), { send: (() => Promise.reject(new TypeError("offline"))) as typeof fetch }));
  assert.doesNotThrow(() => er.reportError(new Error("x"), { send: (() => { throw new Error("sync"); }) as typeof fetch }));
  await new Promise((r) => setTimeout(r, 0));
});

test("the global handler reports, then hands the error on", () => {
  const seen: unknown[] = [];
  let handler: (e: Error, fatal?: boolean) => void = () => {};
  const utils = { getGlobalHandler: () => (e: Error, fatal?: boolean) => seen.push([e.message, fatal]), setGlobalHandler: (h: typeof handler) => { handler = h; } };
  globalThis.fetch = (() => Promise.resolve(new Response("{}"))) as typeof fetch;
  er.installGlobalErrorHandler(utils);
  handler(new Error("late"), true);
  assert.deepEqual(seen, [["late", true]]);
});
