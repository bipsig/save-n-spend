import { describe, it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "http";
import { crashHandlers } from "./crashHandlers";

const captureErrors = (t: TestContext): (() => Record<string, unknown>[]) => {
    const lines: string[] = [];
    t.mock.method(console, "error", (line: string) => lines.push(line));
    return () => lines.map((line) => JSON.parse(line));
};

const fakeServer = (closeAfterMs = 0) => {
    let closed = 0;
    const server = { close: (cb: () => void) => { closed += 1; setTimeout(cb, closeAfterMs); } } as unknown as Server;
    return { server, closed: () => closed };
};

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

describe("crashHandlers: unhandledRejection", () => {
    it("logs the error and keeps serving", async (t) => {
        const logged = captureErrors(t);
        const { server, closed } = fakeServer();
        const exits: number[] = [];
        let dbClosed = 0;
        const { onRejection } = crashHandlers({ server: () => server, closeDb: async () => { dbClosed += 1; }, exit: (code) => exits.push(code) });

        onRejection(new TypeError("boom"));
        await tick(10);

        const [entry] = logged();
        assert.equal(entry.level, "error");
        assert.equal(entry.route, "process:unhandledRejection");
        assert.equal(entry.message, "TypeError: boom");
        assert.match(String(entry.stack), /TypeError: boom\n\s+at /);
        assert.deepEqual(exits, []);
        assert.equal(closed(), 0);
        assert.equal(dbClosed, 0);
    });

    it("logs a reason that isn't an Error", (t) => {
        const logged = captureErrors(t);
        const { onRejection } = crashHandlers({ server: () => undefined, exit: () => assert.fail("exited") });

        onRejection("plain string");
        onRejection(undefined);

        assert.deepEqual(logged().map((e) => [e.level, e.message, e.stack]), [
            ["error", "non-error reason: plain string", null],
            ["error", "non-error reason: undefined", null],
        ]);
    });
});

describe("crashHandlers: uncaughtException", () => {
    it("logs, closes the server and the database, then exits 1", async (t) => {
        const logged = captureErrors(t);
        const { server, closed } = fakeServer();
        const exits: number[] = [];
        let dbClosed = 0;
        const { onException } = crashHandlers({ server: () => server, closeDb: async () => { dbClosed += 1; }, exit: (code) => exits.push(code) });

        onException(new Error("thrown"));
        assert.deepEqual(exits, [], "waits for the closes");
        await tick(10);

        assert.equal(logged()[0].route, "process:uncaughtException");
        assert.equal(logged()[0].message, "Error: thrown");
        assert.equal(closed(), 1);
        assert.equal(dbClosed, 1);
        assert.deepEqual(exits, [1]);
    });

    it("exits 1 anyway when a close hangs or fails", async (t) => {
        captureErrors(t);
        const hung = fakeServer(300);
        const exits: number[] = [];
        const { onException } = crashHandlers({ server: () => hung.server, closeDb: () => Promise.reject(new Error("db")), exit: (code) => exits.push(code), timeoutMs: 20 });

        onException(new Error("thrown"));
        await tick(5);
        assert.deepEqual(exits, []);
        await tick(40);
        assert.deepEqual(exits, [1]);
    });

    it("logs a second throw while closing without closing again", async (t) => {
        const logged = captureErrors(t);
        const { server, closed } = fakeServer(5);
        const exits: number[] = [];
        const { onException } = crashHandlers({ server: () => server, closeDb: async () => undefined, exit: (code) => exits.push(code) });

        onException(new Error("first"));
        onException(new Error("second"));
        await tick(20);

        assert.deepEqual(logged().map((e) => e.message), ["Error: first", "Error: second"]);
        assert.equal(closed(), 1);
        assert.deepEqual(exits, [1]);
    });

    it("exits when the server never started listening", async (t) => {
        captureErrors(t);
        const exits: number[] = [];
        const { onException } = crashHandlers({ server: () => undefined, closeDb: async () => undefined, exit: (code) => exits.push(code) });

        onException(new Error("during boot"));
        await tick(5);
        assert.deepEqual(exits, [1]);
    });
});
