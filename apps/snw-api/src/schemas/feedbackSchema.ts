import { z } from "./z";
import { objectId, timeZone } from "./fields";
import { MESSAGES } from "../utils/messages";
import { isRequestId } from "../utils/requestId";

// Report a problem (SNW-49), Save n Spend's feedbackSchema with Snack n Sweat's screens.

export const TITLE_MIN = 3;
export const TITLE_MAX = 100;
export const BODY_MAX = 2000;
/** A bug needs a description; an idea or "other" may be the title alone. */
export const BUG_BODY_MIN = 10;

export const FEEDBACK_KINDS = ["bug", "idea", "other"] as const;

/** The screens a report can be about (the app's lib/feedback.ts SCREENS has the same keys). */
export const FEEDBACK_SCREENS = [
    "today", "food", "progress", "more", "addMeal", "dishPicker", "workout", "weight", "goals", "account", "signIn", "elsewhere",
] as const;
export type FeedbackScreen = (typeof FEEDBACK_SCREENS)[number];

/** Length without invisible format characters (zero-width spaces, joiners, BOM), trimmed. */
export const visibleLength = (v: string): number => v.replace(/\p{Cf}/gu, "").trim().length;

/** Trimmed, at most `max` characters, and at least `min` of them ones you can see. */
const text = (max: number, min = 0, maxMessage?: string) => z.string().trim().max(max, maxMessage).superRefine((v, ctx) => {
    if (visibleLength(v) < min) ctx.addIssue({ code: "too_small", origin: "string", minimum: min, inclusive: true, input: v });
});

/** Control characters dropped (line breaks kept). */
export const dropControl = (v: unknown): unknown =>
    typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "") : v;

/** Text a person typed: control characters dropped, then trimmed. */
const typed = (max: number, min = 0, maxMessage?: string) => z.preprocess(dropControl, text(max, min, maxMessage));

/** Line breaks and control characters become a space. */
const oneLine = (v: unknown): unknown =>
    typeof v === "string" ? v.replace(/[\u0000-\u001F\u007F\u0085\u2028\u2029]+/g, " ") : v;

/** A device detail: kept on one line, so it can't start a heading where triage prints it. */
const short = (max: number) => z.preprocess(oneLine, text(max)).optional();

const context = z.object({
    appVersion: short(20),
    build: short(10),
    os: short(20),
    model: short(40),
    timeZone: timeZone.optional(),
    deviceTimeZone: timeZone.optional(),
    // A route pattern, as the crash report's screen is: no spaces, `?` or `=`.
    fromScreen: z.string().max(120).regex(/^[\w/\-[\]():.]*$/, "That screen name isn't valid").optional(),
    recentRefs: z.array(z.string().refine(isRequestId, "That reference isn't valid")).max(3).optional(),
    privacyMode: z.boolean().optional(),
    offline: z.boolean().optional(),
}).strict();

export const createFeedbackSchemas = {
    body: z.object({
        kind: z.enum(FEEDBACK_KINDS, { error: MESSAGES.feedbackBadKind }),
        title: typed(TITLE_MAX, TITLE_MIN),
        // Its own sentence: "at most 2000" reads as a figure to the message rules.
        body: typed(BODY_MAX, 0, "Description can be at most 2,000 characters").default(""),
        screen: z.enum(FEEDBACK_SCREENS, { error: MESSAGES.feedbackBadScreen }).nullable().optional(),
        context: context.optional(),
        // A well-formed id that isn't one of the sender's reports is the service's invalid_reference.
        followsUp: z.string({ error: MESSAGES.feedbackBadFollowsUp }).regex(/^[a-f0-9]{24}$/i, MESSAGES.feedbackBadFollowsUp).nullable().optional(),
        crashRef: z.string({ error: MESSAGES.feedbackBadCrashRef }).refine(isRequestId, MESSAGES.feedbackBadCrashRef).nullable().optional(),
    }).strict().superRefine((v, ctx) => {
        if (v.kind === "bug" && visibleLength(v.body) < BUG_BODY_MIN) {
            ctx.addIssue({ code: "too_small", origin: "string", minimum: BUG_BODY_MIN, inclusive: true, path: ["body"], input: v.body });
        }
    }),
};

export const page = z.coerce.number().int().min(1).max(10_000).default(1);

export const listFeedbackSchemas = {
    query: z.object({ page, limit: z.coerce.number().int().min(1).max(50).default(50) }),
};

export const feedbackIdSchemas = { params: z.object({ id: objectId }) };
