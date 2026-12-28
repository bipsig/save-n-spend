import type { Server } from "http";
import mongoose from "mongoose";
import { log } from "./logger";

const CLOSE_TIMEOUT_MS = 5_000;

type Deps = {
    server: () => Server | undefined;
    closeDb?: () => Promise<unknown>;
    exit?: (code: number) => void;
    timeoutMs?: number;
};

/** A rejection's reason can be anything, not only an Error. */
const describeReason = (reason: unknown): { message: string; stack: string | null } =>
    reason instanceof Error
        ? { message: `${reason.name}: ${reason.message}`, stack: reason.stack ?? null }
        : { message: `non-error reason: ${String(reason)}`, stack: null };

const closeServer = (server: Server | undefined): Promise<void> =>
    new Promise((resolve) => (server ? server.close(() => resolve()) : resolve()));

export const crashHandlers = ({
    server,
    closeDb = () => mongoose.connection.close(),
    exit = (code) => process.exit(code),
    timeoutMs = CLOSE_TIMEOUT_MS,
}: Deps) => {
    let exiting = false;

    // One request's forgotten promise is no reason to drop everyone else's.
    const onRejection = (reason: unknown): void => {
        log({ source: "api", route: "process:unhandledRejection", status: 500, ...describeReason(reason) });
    };

    // After a throw nobody caught, the process's state can't be trusted: stop taking requests
    // and exit, and Render starts a fresh instance.
    const onException = (err: unknown): void => {
        log({ source: "api", route: "process:uncaughtException", status: 500, ...describeReason(err) });
        if (exiting) return;
        exiting = true;
        const timer = setTimeout(() => exit(1), timeoutMs);
        void Promise.allSettled([closeServer(server()), closeDb()]).then(() => {
            clearTimeout(timer);
            exit(1);
        });
    };

    return { onRejection, onException };
};

export const registerCrashHandlers = (server: () => Server | undefined): void => {
    const { onRejection, onException } = crashHandlers({ server });
    process.on("unhandledRejection", onRejection);
    process.on("uncaughtException", onException);
};
