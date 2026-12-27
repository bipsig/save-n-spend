import type { ClientSession } from "mongoose";
import { snwConnection } from "../config/db";
import { currentScope, markCommitted } from "./idempotencyScope";

/**
 * Runs `fn` in one transaction on snw-api's own connection and returns what it returns. The
 * driver retries on a transient error, so load every document you change inside `fn`, with
 * `{ session }`, and prefer conditional writes.
 *
 * In a request sent with an `Idempotency-Key`, the key's record is marked committed as the last
 * write of the same transaction.
 */
export const inTransaction = <T>(fn: (session: ClientSession) => Promise<T>): Promise<T> => {
    const scope = currentScope();
    if (!scope) return snwConnection.transaction(fn);
    return snwConnection.transaction(async (session) => {
        const result = await fn(session);
        await markCommitted(scope, session);
        return result;
    }).then((result) => {
        scope.committed = true;
        return result;
    });
};
