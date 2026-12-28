import type { ApiErrorCode, ApiIssue } from "@snack-n-sweat/types";
import { duplicate, invalidReference } from "./messages";

/** An error the API answers on purpose. `code` defaults from the status (errorHandler `defaultCode`). */
export class AppError extends Error {
    readonly code?: ApiErrorCode;
    readonly issues?: ApiIssue[];

    constructor(public statusCode: number, message: string, options: { code?: ApiErrorCode; issues?: ApiIssue[] } = {}) {
        super(message);
        this.name = "AppError";
        this.code = options.code;
        this.issues = options.issues;
    }

    static badRequest(message: string) { return new AppError(400, message); }
    static unauthenticated(message: string) { return new AppError(401, message, { code: "unauthenticated" }); }
    static notFound(message: string) { return new AppError(404, message); }
    static conflict(message: string) { return new AppError(409, message); }
    static limitReached(message: string) { return new AppError(409, message, { code: "limit_reached" }); }
    static duplicate(thing: string) { return new AppError(409, duplicate(thing), { code: "duplicate" }); }

    static invalidReference(path: string, label: string, things?: string) {
        const message = invalidReference(label, things);
        return new AppError(400, message, { code: "invalid_reference", issues: [{ path, message }] });
    }
}
