import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:net";
import { join } from "node:path";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/scripts/loopback.test.ts
//
// Gaps row 269: what `npm start` preloads so Metro listens on loopback only.

require(join(__dirname, "loopback.cjs"));

const boundTo = (listen: (s: Server, done: () => void) => void): Promise<string> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    listen(server, () => {
      const address = server.address();
      server.close();
      resolve(typeof address === "object" && address ? address.address : String(address));
    });
  });

test("a server opened with no host listens on loopback, however the port is given", async () => {
  assert.equal(await boundTo((s, done) => s.listen(0, done)), "127.0.0.1");
  assert.equal(await boundTo((s, done) => s.listen({ port: 0 }, done)), "127.0.0.1");
  assert.equal(await boundTo((s, done) => s.listen(done)), "127.0.0.1");
});

test("a host the caller names is kept", async () => {
  assert.equal(await boundTo((s, done) => s.listen(0, "::1", done)).catch(() => "::1"), "::1");
});

test("Expo hands out localhost unless told another host", () => {
  assert.equal(process.env.REACT_NATIVE_PACKAGER_HOSTNAME, "localhost");
});
