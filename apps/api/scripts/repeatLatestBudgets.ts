/**
 * 2.9.0 decision 4.2 (a): each category's latest budget, if it is for last month or this month
 * (in the user's own zone), repeats from its month. Older budgets stay one-month budgets.
 *
 *   node -r ts-node/register scripts/repeatLatestBudgets.ts                          dev, dry run
 *   ... -- --apply                                                                 dev, write
 *   ... -- --db save-n-spend-prod --prod-approved                                  prod, dry run (read-only)
 *   ... -- --db save-n-spend-prod --prod-approved --apply                          prod, write (Sagnik's go-ahead first)
 *
 * Run from a laptop after the 2.9.0 API is deployed, never inside the deployed service: it
 * refuses NODE_ENV=production. The only write is `repeat: true, endMonth: null` on at most one
 * row per category; no limit, month or timestamp changes. A category that already has a
 * repeating budget is left alone, so a second run finds nothing to do. Exit 0: done (or
 * nothing to do); 2: error.
 */
import path from "path";
import dotenv from "dotenv";
import { MongoClient, type ObjectId } from "mongodb";
import { buildUri } from "../src/config/db";
import { normalizeZone, monthLabelInZone } from "../src/utils/timezone";
import { shiftMonth } from "../src/services/budgetMath";
import { parseArgs } from "./guards/lib";
import { DEV_DB, pickDb } from "./buildCategoryIndex";

dotenv.config({ path: path.resolve(__dirname, "../.env") });

export type Row = { _id: ObjectId | string; category: ObjectId | string; month: string; limit: number; repeat?: boolean | null };

/** The rows to make repeating for one user whose month is `now`. */
export const planMoves = <T extends Row>(rows: T[], now: string): T[] => {
    const prev = shiftMonth(now, -1);
    const byCategory = new Map<string, T[]>();
    for (const r of rows) byCategory.set(String(r.category), [...(byCategory.get(String(r.category)) ?? []), r]);
    const moves: T[] = [];
    for (const list of byCategory.values()) {
        if (list.some((r) => r.repeat === true)) continue;
        const latest = [...list].sort((a, b) => (a.month < b.month ? 1 : -1))[0];
        if (latest && (latest.month === now || latest.month === prev)) moves.push(latest);
    }
    return moves;
};

export const refuseProduction = (env: NodeJS.ProcessEnv = process.env): void => {
    if (env.NODE_ENV === "production") throw new Error("Refusing to run with NODE_ENV=production: run it from a laptop, not the deployed service");
};

const main = async (): Promise<number> => {
    refuseProduction();
    const { args } = parseArgs();
    const dbName = pickDb({ db: typeof args.db === "string" ? args.db : undefined, prodApproved: args["prod-approved"] === true });
    const apply = args.apply === true;
    const at = typeof args["as-of"] === "string" ? new Date(args["as-of"]) : new Date();
    if (Number.isNaN(at.getTime())) throw new Error("--as-of must be an ISO time");

    const client = new MongoClient(buildUri(), { readPreference: "primary", appName: "repeatLatestBudgets" });
    await client.connect();
    try {
        const db = client.db(dbName);
        console.log(`Database: ${dbName}${dbName === DEV_DB ? "" : " (approved)"}. Mode: ${apply ? "apply" : "dry run (reads only)"}. As of ${at.toISOString()}.`);
        const users = await db.collection("users").find({}, { projection: { email: 1, "prefs.timeZone": 1 } }).toArray();
        let total = 0;
        for (const user of users) {
            const zone = normalizeZone(user.prefs?.timeZone);
            const now = monthLabelInZone(at, zone);
            const rows = await db.collection<Row>("budgets").find({ userId: user._id }).toArray();
            const moves = planMoves(rows, now);
            if (!moves.length) continue;
            const names = new Map((await db.collection("categories").find({ _id: { $in: moves.map((m) => m.category) as never[] } }, { projection: { name: 1 } }).toArray()).map((c) => [String(c._id), String(c.name)]));
            for (const m of moves) {
                console.log(`${user.email}: ${names.get(String(m.category)) ?? String(m.category)} ${m.month} (${m.limit} paise) repeats from ${m.month}`);
                if (apply) await db.collection("budgets").updateOne({ _id: m._id as never, repeat: { $ne: true } }, { $set: { repeat: true, endMonth: null } });
            }
            total += moves.length;
        }
        console.log(total ? `${apply ? "Made" : "Would make"} ${total} budget${total === 1 ? "" : "s"} repeating.` : "Nothing to do: every category's latest budget is older than last month or already repeats.");
        return 0;
    }
    finally {
        await client.close();
    }
};

if (require.main === module) {
    main().then((code) => process.exit(code)).catch((e) => {
        console.error(`repeatLatestBudgets: ${(e as Error).message.replace(/mongodb:\/\/[^@]+@/, "mongodb://***@")}`);
        process.exit(2);
    });
}
