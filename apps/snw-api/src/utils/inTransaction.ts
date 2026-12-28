import type { ClientSession } from "mongoose";
import { snwConnection } from "../config/db";

/** Runs `fn` in one transaction on snw-api's own connection (retried on transient errors by the driver). */
export const inTransaction = <T>(fn: (session: ClientSession) => Promise<T>): Promise<T> =>
    snwConnection.transaction((session) => fn(session));
