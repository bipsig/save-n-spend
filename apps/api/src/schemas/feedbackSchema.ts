import type { FeedbackScreen } from "@save-n-spend/types";
import { z } from "./z";
import { limit, objectId, page, timeZone } from "./fields";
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

/** Text a person typed: control characters dropped (line breaks kept), then trimmed. */
const typed = (max: number, min = 0, maxMessage?: string) => z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "") : v),
    z.string().trim().min(min).max(max, maxMessage),
);

const short = (max: number) => typed(max).optional();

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
        screen: z.enum(FEEDBACK_SCREENS).nullable().optional(),
        context: context.optional(),
        followsUp: objectId("The report this adds to", "reports").nullable().optional(),
        crashRef: z.string().refine(isRequestId).nullable().optional(),
    }).strict().superRefine((v, ctx) => {
        if (v.kind === "bug" && v.body.length < BUG_BODY_MIN) {
            ctx.addIssue({ code: "too_small", origin: "string", minimum: BUG_BODY_MIN, inclusive: true, path: ["body"], input: v.body });
        }
    }),
};

export const listFeedbackSchemas = { query: z.object({ page, limit: limit(50) }) };

export const feedbackIdSchemas = { params: z.object({ id: objectId("Report") }) };
