import { isValidObjectId } from "mongoose";
import { isSnwReady } from "../config/db";
import RequestLog, { type LogSource } from "../models/RequestLog";

// One JSON line per entry on stdout (tagged `app: "snack-n-sweat"`, since Render's log view is
// shared with Save n Spend), and the same entry saved to snw-api's own `snw_requestlogs`. Nothing here
// throws or slows a request: a log that can't be written is dropped.

export type LogEntry = {
    /** Default `api`. */
    source?: LogSource;
    route: string;
    requestId?: string | null;
    userId?: string | null;
    status?: number | null;
    durationMs?: number | null;
    message?: string | null;
    stack?: string | null;
    appVersion?: string | null;
};

const cap = (text: string | null | undefined, max: number): string | null => (text ? text.slice(0, max) : null);

export const log = (entry: LogEntry): void => {
    const clean = { ...entry, message: cap(entry.message, 300), stack: cap(entry.stack?.split("\n").slice(0, 6).join("\n"), 1200) };
    const level = clean.stack || (entry.status ?? 0) >= 500 ? "error" : (entry.status ?? 0) >= 400 ? "warn" : "info";
    try {
        const line = JSON.stringify({ t: new Date().toISOString(), level, app: "snack-n-sweat", source: "api", ...clean });
        if (level === "error") console.error(line);
        else console.log(line);
    }
    catch {
        // Not worth failing over.
    }
    if (!isSnwReady()) return;
    void RequestLog.create({
        source: clean.source ?? "api",
        route: clean.route,
        requestId: clean.requestId ?? null,
        userId: clean.userId && isValidObjectId(clean.userId) ? clean.userId : null,
        status: clean.status ?? null,
        durationMs: clean.durationMs ?? null,
        message: clean.message,
        stack: clean.stack,
        appVersion: clean.appVersion ?? null,
    }).catch(() => undefined);
};
