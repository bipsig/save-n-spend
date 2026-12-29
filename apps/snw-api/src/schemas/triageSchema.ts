import { z } from "./z";
import { objectId } from "./fields";
import { dropControl, FEEDBACK_KINDS, page } from "./feedbackSchema";

// Triage (SNW-49): Save n Spend's triageSchema.

export const REPLY_MAX = 1000;
export const BULK_MAX = 50;

/** A release the app shipped as: "0.2.1". */
const version = z.string().trim().regex(/^\d{1,2}\.\d{1,3}\.\d{1,3}$/, "Fixed in needs a version like 0.2.1");

const reply = z.preprocess(dropControl, z.string().trim().max(REPLY_MAX, "Reply can be at most 1,000 characters"));

export const triageListSchemas = {
    query: z.object({
        status: z.enum(["open", "looking", "closed", "all"]).default("open"),
        kind: z.enum(FEEDBACK_KINDS).optional(),
        page,
        limit: z.coerce.number().int().min(1).max(100).default(50),
    }),
};

export const triageIdSchemas = { params: z.object({ id: objectId }) };

// Strict: triage can't change who sent a report or what they wrote.
export const triageUpdateSchemas = {
    params: z.object({ id: objectId }),
    body: z.object({
        status: z.enum(["received", "looking", "fixed", "wontDo"]).optional(),
        fixedIn: version.nullable().optional(),
        reply: reply.nullable().optional(),
        ticket: z.number().int().positive().max(99_999).nullable().optional(),
    }).strict(),
};

export const triageFixedSchemas = {
    body: z.object({
        ids: z.array(objectId).min(1, "Pick at least one report").max(BULK_MAX),
        fixedIn: version,
    }).strict(),
};
