import { randomBytes } from "crypto";
// Loads apps/snw-api/.env first, so whatever it holds is removed below rather than added after.
import "../src/config/env";

// Imported before the app by every test. No Atlas settings survive: the harness points
// SNW_MONGO_URI at the in-memory replica set and names a snack-n-sweat-test-* database.
delete process.env.SNW_DB_USERNAME;
delete process.env.SNW_DB_PASSWORD;
delete process.env.SNW_DB_NAME;
delete process.env.SNW_MONGO_URI;
delete process.env.HOST;
delete process.env.RENDER;
process.env.NODE_ENV = "test";
process.env.SNW_JWT_SECRET = `test-${randomBytes(24).toString("hex")}`;
delete process.env.JWT_SECRET;
// bcrypt's cost, down from 12: sign-up and sign-in stay real, at a few ms each.
process.env.SNW_SALT_ROUNDS = "4";

// The request log lines, hidden unless TEST_LOGS=1.
if (process.env.TEST_LOGS !== "1") {
    for (const level of ["log", "warn", "error"] as const) {
        const write = console[level].bind(console);
        console[level] = (...args: unknown[]) => { if (!(typeof args[0] === "string" && args[0].startsWith('{"t":'))) write(...args); };
    }
}
