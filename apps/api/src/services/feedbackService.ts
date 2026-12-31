import mongoose from "mongoose";
import type { CreateFeedbackBody, FeedbackKind, IFeedback } from "@save-n-spend/types";
import Feedback, { type IFeedbackDoc } from "../models/Feedback";
import Notification from "../models/Notification";
import { notifyUserId } from "./notificationService";
import { AppError } from "../utils/AppError";
import { inTransaction } from "../utils/inTransaction";
import { MESSAGES } from "../utils/messages";
import { paginate } from "../utils/paginate";
import { makeRequestId } from "../utils/requestId";
import { canTriage } from "../middleware/userLists";

/** Reports a user may have waiting (Received or Looking at it) before a new one is refused. */
export const OPEN_CAP = 50;
export const OPEN_STATUSES = ["received", "looking"] as const;
/** Reports an account may send in any 24 hours. */
export const DAILY_LIMIT = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The daily limit's 429; the controller sends `retryAfter` as Retry-After. */
export class DailyLimitReached extends AppError {
    constructor(readonly retryAfter: number) {
        super(429, MESSAGES.rateLimitedFeedback, { code: "rate_limited" });
    }
}

/** Seconds until the account's 5th newest report is a day old, or null if it may send now. */
export const dailyRetryAfter = async (uid: mongoose.Types.ObjectId, now = Date.now()): Promise<number | null> => {
    const recent = await Feedback.find({ userId: uid, createdAt: { $gt: new Date(now - DAY_MS) } })
        .sort({ createdAt: -1 }).limit(DAILY_LIMIT).select("createdAt").lean();
    if (recent.length < DAILY_LIMIT) return null;
    return Math.max(1, Math.ceil((new Date(recent[DAILY_LIMIT - 1].createdAt).getTime() + DAY_MS - now) / 1000));
};

const DUPLICATE_KEY = 11000;

type Stored = Pick<IFeedbackDoc, "_id" | "ref" | "kind" | "title" | "body" | "screen" | "context" | "followsUp" | "crashRef" | "status" | "fixedIn" | "reply" | "repliedAt" | "statusChangedAt" | "createdAt">;

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

/** What the sender sees of a report: never `userId` or `ticket`. */
export const feedbackReply = (f: Stored): IFeedback => ({
    _id: String(f._id),
    ref: f.ref,
    kind: f.kind,
    title: f.title,
    body: f.body ?? "",
    screen: f.screen ?? null,
    context: f.context ?? {},
    followsUp: f.followsUp ? String(f.followsUp) : null,
    crashRef: f.crashRef ?? null,
    status: f.status,
    fixedIn: f.fixedIn ?? null,
    reply: f.reply ?? null,
    repliedAt: iso(f.repliedAt),
    statusChangedAt: iso(f.statusChangedAt),
    createdAt: iso(f.createdAt)!,
});

export const createFeedback = async (userId: string, body: CreateFeedbackBody): Promise<IFeedback> => {
    const uid = new mongoose.Types.ObjectId(userId);

    // shortcut: both limits are counted before the write, so reports sent at the same moment
    // can land one over; harmless at these sizes.
    // Triage accounts are exempt: their test reports and notes to self shouldn't hit them.
    if (!canTriage(userId)) {
        if (await Feedback.countDocuments({ userId: uid, status: { $in: OPEN_STATUSES } }) >= OPEN_CAP) {
            throw AppError.conflict(MESSAGES.feedbackOpenCap);
        }
        const retryAfter = await dailyRetryAfter(uid);
        if (retryAfter !== null) throw new DailyLimitReached(retryAfter);
    }
    if (body.followsUp && !(await Feedback.exists({ _id: body.followsUp, userId: uid }))) {
        throw AppError.invalidReference("followsUp", "The report this adds to", "reports");
    }

    // A ref is random; on the rare clash with an existing one, draw again.
    for (let tries = 0; ; tries += 1) {
        try {
            // In a transaction so a sent Idempotency-Key is recorded with the report (utils/inTransaction).
            const [doc] = await inTransaction((session) => Feedback.create([{
                userId: uid,
                ref: makeRequestId(),
                kind: body.kind,
                title: body.title,
                body: body.body ?? "",
                screen: body.screen ?? null,
                context: body.context ?? {},
                followsUp: body.followsUp ?? null,
                crashRef: body.crashRef ?? null,
            }], { session }));
            return feedbackReply(doc);
        }
        catch (e) {
            const clash = (e as { code?: number; keyPattern?: Record<string, unknown> }).code === DUPLICATE_KEY
                && "ref" in ((e as { keyPattern?: Record<string, unknown> }).keyPattern ?? {});
            if (!clash || tries >= 2) throw e;
        }
    }
};

export const listFeedback = async (userId: string, page: number, limit: number) => {
    const result = await paginate(Feedback, { userId: new mongoose.Types.ObjectId(userId) }, { page, limit, sort: { createdAt: -1 }, lean: true });
    return { ...result, items: result.items.map((f) => feedbackReply(f as Stored)) };
};

export const getFeedback = async (userId: string, id: string): Promise<IFeedback | null> => {
    const f = await Feedback.findOne({ _id: id, userId: new mongoose.Types.ObjectId(userId) }).lean();
    return f ? feedbackReply(f as unknown as Stored) : null;
};

export const REPORT_NOUN: Record<FeedbackKind, string> = { bug: "bug report", idea: "idea", other: "report" };

/** A report joins a triage account's "new report" notice while it is unread and this recent. */
export const TRIAGE_GROUP_MS = 15 * 60 * 1000;

/** The triage notice for `count` reports, the first of them `first`. Pure, for tests. */
export const triageNotice = (count: number, first: { _id: unknown; kind: FeedbackKind }) => (count > 1
    ? { title: `${count} new reports`, body: "Open Triage to read them", link: { screen: "triage" } }
    : { title: `New ${REPORT_NOUN[first.kind]}`, body: "Open Triage to read it", link: { screen: "triage", id: String(first._id) } });

/**
 * Tells each triage account about a new report, by kind only. A burst groups: while an account's
 * last "new report" notice is unread and under TRIAGE_GROUP_MS old, it becomes "N new reports"
 * with no second push. Never throws: the report is already stored.
 * shortcut: two reports at the same moment can each start a notice; harmless.
 */
export const tellTriage = async (report: { _id: unknown; kind: FeedbackKind }): Promise<void> => {
    const ids = (process.env.TRIAGE_USER_IDS ?? "").split(",").map((s) => s.trim()).filter((s) => mongoose.isValidObjectId(s));
    await Promise.all(ids.map(async (id) => {
        try {
            const open = await Notification.findOne({
                userId: id, type: "feedbackUpdate", dedupeKey: /^feedback:new:/, readAt: null,
                createdAt: { $gt: new Date(Date.now() - TRIAGE_GROUP_MS) },
            }).sort({ createdAt: -1 }).select("_id createdAt dedupeKey").lean();
            if (open) {
                // Counted from the report that started the notice, which its key names.
                const started = await Feedback.findById(open.dedupeKey.slice("feedback:new:".length)).select("createdAt").lean();
                const count = await Feedback.countDocuments({ createdAt: { $gte: started?.createdAt ?? open.createdAt } });
                await Notification.updateOne({ _id: open._id }, { $set: triageNotice(count, report) });
                return;
            }
            await notifyUserId(id, { type: "feedbackUpdate", dedupeKey: `feedback:new:${String(report._id)}`, ...triageNotice(1, report) });
        }
        catch (err) {
            console.error(`[feedback] could not tell triage account ${id}`, err);
        }
    }));
};
