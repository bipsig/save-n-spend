import mongoose from "mongoose";

// Snack n Sweat's own connection. Every snw-api model is built on it (`snwConnection.model`),
// never on mongoose's default connection, which belongs to Save n Spend when the two share a
// process. Created empty at import so models can bind to it; `connectSnwDB` opens it.
export const snwConnection = mongoose.createConnection();

export const SNW_DEV_DB = "snack-n-sweat-dev";
export const SNW_PROD_DB = "snack-n-sweat-prod";
const TEST_DB = /^snack-n-sweat-test-[a-z0-9-]{1,40}$/;

/** `SNW_DB_NAME` wins; else prod in production and dev everywhere else (as `resolveDbName` does for Save n Spend). */
export const resolveSnwDbName = (env: NodeJS.ProcessEnv = process.env): string => {
    if (env.SNW_DB_NAME) return env.SNW_DB_NAME;
    return env.NODE_ENV === "production" ? SNW_PROD_DB : SNW_DEV_DB;
};

/**
 * The permanent name guard: null when snw-api may use this database, else why not. Only
 * `snack-n-sweat-dev`, `snack-n-sweat-prod` with NODE_ENV=production, and
 * `snack-n-sweat-test-*`. Anything else (a Save n Spend database, a typo, `snack-n-sweat-prod`
 * on a laptop) is refused before a connection is opened.
 */
export const snwDbNameProblem = (name: string, env: NodeJS.ProcessEnv = process.env): string | null => {
    if (name === SNW_DEV_DB || TEST_DB.test(name)) return null;
    if (name === SNW_PROD_DB) return env.NODE_ENV === "production" ? null : `${SNW_PROD_DB} is only used with NODE_ENV=production`;
    return `"${name}" is not a Snack n Sweat database`;
};

export const isLoopbackUri = (uri: string): boolean => /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?[/,?]/.test(`${uri}/`);

/**
 * `SNW_MONGO_URI` when set, and only when it points at this machine (a local mongod for dev
 * and tests). Otherwise the Atlas cluster, signed in as Snack n Sweat's own database user.
 */
export const resolveSnwUri = (env: NodeJS.ProcessEnv = process.env): string => {
    if (env.SNW_MONGO_URI) {
        if (!isLoopbackUri(env.SNW_MONGO_URI)) throw new Error("SNW_MONGO_URI must be a mongodb:// address on 127.0.0.1 or localhost");
        return env.SNW_MONGO_URI;
    }
    if (!env.SNW_DB_USERNAME || !env.SNW_DB_PASSWORD) throw new Error("SNW_DB_USERNAME and SNW_DB_PASSWORD are not set");
    const user = encodeURIComponent(env.SNW_DB_USERNAME);
    const pass = encodeURIComponent(env.SNW_DB_PASSWORD);
    return `mongodb://${user}:${pass}@ac-ubakita-shard-00-00.fhe4x2y.mongodb.net:27017,ac-ubakita-shard-00-01.fhe4x2y.mongodb.net:27017,ac-ubakita-shard-00-02.fhe4x2y.mongodb.net:27017/?ssl=true&replicaSet=atlas-sbadk3-shard-0&authSource=admin&appName=SnackNSweat`;
};

/** Throws when the name or address would be refused; the host calls it before mounting. */
export const assertSnwDbConfig = (env: NodeJS.ProcessEnv = process.env): { dbName: string; uri: string } => {
    const dbName = resolveSnwDbName(env);
    const problem = snwDbNameProblem(dbName, env);
    if (problem) throw new Error(`Refusing database: ${problem}`);
    return { dbName, uri: resolveSnwUri(env) };
};

export const isSnwReady = (): boolean => snwConnection.readyState === 1;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const FIRST_RETRY_MS = 2_000;
const MAX_RETRY_MS = 30_000;

/**
 * Opens `snwConnection`. `retryForever` is for the servers: it never rejects, it retries until
 * the database answers, and a refused name or address is logged and left closed (the gate keeps
 * answering 503). Scripts and tests take the default and get a rejection they can fail on.
 *
 * After connecting it checks the name the server reports, so the guard holds even if a URI
 * carried a database of its own.
 */
export const connectSnwDB = async ({ retryForever = false, env = process.env }: { retryForever?: boolean; env?: NodeJS.ProcessEnv } = {}): Promise<void> => {
    let config: { dbName: string; uri: string };
    try {
        config = assertSnwDbConfig(env);
    }
    catch (err) {
        if (!retryForever) throw err;
        console.error(`Snack n Sweat database not opened: ${(err as Error).message}`);
        return;
    }

    let delay = FIRST_RETRY_MS;
    for (let attempt = 1; ; attempt += 1) {
        try {
            await snwConnection.openUri(config.uri, { dbName: config.dbName, maxPoolSize: 5, minPoolSize: 0, writeConcern: { w: "majority" } });
            break;
        }
        catch (err) {
            if (!retryForever) throw new Error(`Snack n Sweat database connection failed: ${(err as Error).message}`);
            console.error(`Snack n Sweat database attempt ${attempt} failed, retrying in ${delay / 1000}s: ${(err as Error).message}`);
            await wait(delay);
            delay = Math.min(delay * 2, MAX_RETRY_MS);
        }
    }

    const actual = snwConnection.db?.databaseName;
    if (actual !== config.dbName || snwDbNameProblem(actual, env)) {
        await snwConnection.close();
        const message = `Refusing database: connected to "${actual}", expected "${config.dbName}"`;
        if (!retryForever) throw new Error(message);
        console.error(`Snack n Sweat database closed. ${message}`);
        return;
    }
    console.log(`Snack n Sweat database connected (db: ${actual})`);
};

export const closeSnwDB = (): Promise<void> => snwConnection.close();
