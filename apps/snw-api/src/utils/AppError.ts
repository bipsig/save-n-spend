import type { ApiErrorCode, ApiIssue } from "@snack-n-sweat/types";
import { duplicate, invalidReference } from "./messages";

/** The contract's codes plus `forbidden` (403: this account may not do this, the report block list).
 *  shortcut: `forbidden` lives here and in the app's lib/api/contract.ts until packages/snw-types takes it. */
export type ErrorCode = ApiErrorCode | "forbidden";

/** An error the API answers on purpose. `code` defaults from the status (errorHandler `defaultCode`). */
export class AppError extends Error {
    readonly code?: ErrorCode;
    readonly issues?: ApiIssue[];

    constructor(public statusCode: number, message: string, options: { code?: ErrorCode; issues?: ApiIssue[] } = {}) {
        super(message);
        this.name = "AppError";
        this.code = options.code;
        this.issues = options.issues;
    }

    static badRequest(message: string) { return new AppError(400, message); }
    static unauthenticated(message: string) { return new AppError(401, message, { code: "unauthenticated" }); }
    static forbidden(message: string) { return new AppError(403, message, { code: "forbidden" }); }
    static notFound(message: string) { return new AppError(404, message); }
    static conflict(message: string) { return new AppError(409, message); }
    static limitReached(message: string) { return new AppError(409, message, { code: "limit_reached" }); }
    static duplicate(thing: string) { return new AppError(409, duplicate(thing), { code: "duplicate" }); }

    static invalidReference(path: string, label: string, things?: string) {
        const message = invalidReference(label, things);
        return new AppError(400, message, { code: "invalid_reference", issues: [{ path, message }] });
    }
}
