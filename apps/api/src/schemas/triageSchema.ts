import { z } from "./z";
import { limit, objectId, page } from "./fields";

export const REPLY_MAX = 1000;
export const BULK_MAX = 50;

/** A release the app shipped as: "2.9.1". */
const version = z.string().trim().regex(/^\d{1,2}\.\d{1,3}\.\d{1,3}$/);

const reply = z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "") : v),
    z.string().trim().max(REPLY_MAX, "Reply can be at most 1,000 characters"),
);

export const triageListSchemas = {
    query: z.object({
        status: z.enum(["open", "looking", "closed", "all"]).default("open"),
        kind: z.enum(["bug", "idea", "other"]).optional(),
        page,
        limit: limit(100, 50),
    }),
};

export const triageIdSchemas = { params: z.object({ id: objectId("Report") }) };

// Strict: triage can't change who sent a report or what they wrote.
export const triageUpdateSchemas = {
    params: z.object({ id: objectId("Report") }),
    body: z.object({
        status: z.enum(["received", "looking", "fixed", "wontDo"]).optional(),
        fixedIn: version.nullable().optional(),
        reply: reply.nullable().optional(),
        ticket: z.number().int().positive().max(99_999).nullable().optional(),
    }).strict(),
};

export const triageFixedSchemas = {
    body: z.object({
        ids: z.array(objectId("A report")).min(1).max(BULK_MAX),
        fixedIn: version,
    }).strict(),
};
