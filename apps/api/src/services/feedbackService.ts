import mongoose from "mongoose";
import type { CreateFeedbackBody, IFeedback } from "@save-n-spend/types";
import Feedback, { type IFeedbackDoc } from "../models/Feedback";
import { AppError } from "../utils/AppError";
import { inTransaction } from "../utils/inTransaction";
import { MESSAGES } from "../utils/messages";
import { paginate } from "../utils/paginate";
import { makeRequestId } from "../utils/requestId";
import { canTriage } from "../middleware/userLists";

/** Reports a user may have waiting (Received or Looking at it) before a new one is refused. */
export const OPEN_CAP = 50;
export const OPEN_STATUSES = ["received", "looking"] as const;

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

    // shortcut: counted before the write, so two reports sent at the same moment can land one
    // over the cap; harmless at 50.
    // Triage accounts are exempt: their test reports and notes to self shouldn't hit it.
    if (!canTriage(userId) && await Feedback.countDocuments({ userId: uid, status: { $in: OPEN_STATUSES } }) >= OPEN_CAP) {
        throw AppError.conflict(MESSAGES.feedbackOpenCap);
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
