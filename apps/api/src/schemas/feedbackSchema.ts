import type { FeedbackScreen } from "@save-n-spend/types";
import { z } from "./z";
import { OBJECT_ID, limit, objectId, oneLine, page, timeZone } from "./fields";
import { MESSAGES } from "../utils/messages";
import { isRequestId } from "../utils/requestId";

export const TITLE_MIN = 3;
export const TITLE_MAX = 100;
export const BODY_MAX = 2000;
/** A bug needs a description; an idea or "other" may be the title alone. */
export const BUG_BODY_MIN = 10;

export const FEEDBACK_SCREENS = [
    "home", "activity", "insights", "budget", "bills", "cashFlow", "goals", "investments", "trips", "cover",
    "reviews", "accounts", "categories", "settings", "addTransaction", "signIn", "elsewhere",
] as const satisfies readonly FeedbackScreen[];
// Fails the typecheck when packages/types gains a screen this list lacks.
const _everyScreen: Exclude<FeedbackScreen, (typeof FEEDBACK_SCREENS)[number]> extends never ? true : never = true;
void _everyScreen;

/** Length without invisible format characters (zero-width spaces, joiners, BOM), trimmed. */
const visibleLength = (v: string): number => v.replace(/\p{Cf}/gu, "").trim().length;

/** Trimmed, at most `max` characters, and at least `min` of them ones you can see. */
const text = (max: number, min = 0, maxMessage?: string) => z.string().trim().max(max, maxMessage).superRefine((v, ctx) => {
    if (visibleLength(v) < min) ctx.addIssue({ code: "too_small", origin: "string", minimum: min, inclusive: true, input: v });
});

/** Text a person typed: control characters dropped (line breaks kept), then trimmed. */
const typed = (max: number, min = 0, maxMessage?: string) => z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "") : v),
    text(max, min, maxMessage),
);

/** A device detail: kept on one line, so it can't start a heading where triage prints it. */
const short = (max: number) => z.preprocess(oneLine, text(max)).optional();

const context = z.object({
    appVersion: short(20),
    build: short(10),
    os: short(20),
    model: short(40),
    timeZone: timeZone.optional(),
    deviceTimeZone: timeZone.optional(),
    fromScreen: short(120),
    recentRefs: z.array(z.string().refine(isRequestId)).max(3).optional(),
    privacyMode: z.boolean().optional(),
    offline: z.boolean().optional(),
}).strict();

export const createFeedbackSchemas = {
    body: z.object({
        kind: z.enum(["bug", "idea", "other"]),
        title: typed(TITLE_MAX, TITLE_MIN),
        // Its own sentence: the error map's "at most 2000" reads as an amount to the message rules.
        body: typed(BODY_MAX, 0, "Description can be at most 2,000 characters").default(""),
        // Own messages: the error map labels `screen` and `crashRef` "Report" for client errors.
        screen: z.enum(FEEDBACK_SCREENS, { error: MESSAGES.feedbackBadScreen }).nullable().optional(),
        context: context.optional(),
        // A well-formed id that isn't one of the sender's reports is the service's invalid_reference.
        followsUp: z.string({ error: MESSAGES.feedbackBadFollowsUp }).regex(OBJECT_ID, MESSAGES.feedbackBadFollowsUp).nullable().optional(),
        crashRef: z.string({ error: MESSAGES.feedbackBadCrashRef }).refine(isRequestId, MESSAGES.feedbackBadCrashRef).nullable().optional(),
    }).strict().superRefine((v, ctx) => {
        if (v.kind === "bug" && visibleLength(v.body) < BUG_BODY_MIN) {
            ctx.addIssue({ code: "too_small", origin: "string", minimum: BUG_BODY_MIN, inclusive: true, path: ["body"], input: v.body });
        }
    }),
};

export const listFeedbackSchemas = { query: z.object({ page, limit: limit(50) }) };

export const feedbackIdSchemas = { params: z.object({ id: objectId("Report") }) };
