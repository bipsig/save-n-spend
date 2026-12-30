// The checked-in food table, read once: GET /foods serves it and the meal service works
// nutrients out from it (SNW-67 design 3.4), so the server holds one parsed copy. Loaded on
// the first request that needs it, not at boot (ruling Q15), so a cold start that serves no
// meal stays fast.

import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import zlib from "zlib";
import type { ApiOk, Food, FoodTable } from "@snack-n-sweat/types";

export const FOOD_TABLE_VERSION = 2;

// src/data and dist/data sit at the same depth, so this finds the checked-in table from ts-node
// and from the build alike (tsc copies no JSON it isn't asked to import, and importing 2 MB of
// JSON would make tsc type it).
export const FOOD_TABLE_FILE = path.resolve(__dirname, `../../src/data/foods.v${FOOD_TABLE_VERSION}.json`);

export interface LoadedFoodTable {
    version: number;
    etag: string;
    /** The GET /foods envelope as JSON, and gzipped. */
    body: string;
    gzipped: Buffer;
    byId: Map<string, Food>;
}

const gzip = promisify(zlib.gzip);
let loading: Promise<LoadedFoodTable> | null = null;

export const foodTable = (): Promise<LoadedFoodTable> => {
    if (!loading) {
        loading = fs.promises.readFile(FOOD_TABLE_FILE, "utf8").then(async (text) => {
            const file = JSON.parse(text) as FoodTable;
            const data: FoodTable = { version: file.version, nutrients: file.nutrients, foods: file.foods, aliases: file.aliases, portions: file.portions };
            const envelope: ApiOk<FoodTable> = { success: true, statusCode: 200, message: "Success", data };
            const body = JSON.stringify(envelope);
            return {
                version: file.version,
                // The content, not only the version: a value fixed inside v2 reaches phones that hold v2.
                etag: `"foods-v${file.version}-${createHash("sha256").update(body).digest("hex").slice(0, 16)}"`,
                body,
                gzipped: await gzip(body),
                byId: new Map(file.foods.map((f) => [f.id, f])),
            };
        });
        loading.catch(() => { loading = null; });
    }
    return loading;
};
