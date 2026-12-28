import os from "os";
import path from "path";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";

/** The same mongod Save n Spend's tests use, from the same cache: offline after the first run. */
export const MONGOD_VERSION = process.env.MONGOMS_VERSION ?? "8.0.37";
export const MONGOD_CACHE = process.env.MONGOMS_DOWNLOAD_DIR ?? path.join(os.homedir(), ".cache", "mongodb-binaries");

/** Set by globalSetup.cjs for every test file it runs. */
export const URI_ENV = "SNW_TEST_MONGO_URI";

/** A one-member replica set on 127.0.0.1 (so transactions work), its data in a temp directory. */
export const startReplSet = (): Promise<MongoMemoryReplSet> =>
    MongoMemoryReplSet.create({
        binary: { version: MONGOD_VERSION, downloadDir: MONGOD_CACHE },
        replSet: { count: 1, storageEngine: "wiredTiger", ip: "127.0.0.1" },
    });
