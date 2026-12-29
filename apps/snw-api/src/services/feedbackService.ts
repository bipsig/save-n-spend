import { Types } from "mongoose";
import type { Page } from "@snack-n-sweat/types";
import Feedback, { type FeedbackContext, type FeedbackKind, type FeedbackStatus, type IFeedback } from "../models/Feedback";
import type { FeedbackScreen } from "../schemas/feedbackSchema";
import { canTriage } from "../middleware/userLists";
import { AppError } from "../utils/AppError";
import { inTransaction } from "../utils/inTransaction";
import { MESSAGES } from "../utils/messages";
import { makeRequestId } from "../utils/requestId";

// Report a problem (SNW-49): Save n Spend's feedbackService on snw-api's connection.
// Report text is never logged here: snw_requestlogs keeps the route, status and time, not bodies.

/** Reports a user may have waiting (Received or Looking at it) before a new one is refused. */
export const OPEN_CAP = 50;
export const OPEN_STATUSES: FeedbackStatus[] = ["received", "looking"];

const DUPLICATE_KEY = 11000;

/** A report as its sender sees it (the app's lib/api/contract.ts `Report`). */
export type ReportDto = {
    _id: string;
    ref: string;
    kind: FeedbackKind;
    title: string;
    body: string;
    screen: string | null;
    context: FeedbackContext;
    followsUp: string | null;
    crashRef: string | null;
    status: FeedbackStatus;
    fixedIn: string | null;
    reply: string | null;
    repliedAt: string | null;
    statusChangedAt: string | null;
    createdAt: string;
};

export type CreateReportBody = {
    kind: FeedbackKind;
    title: string;
    body: string;
    screen?: FeedbackScreen | null;
    context?: FeedbackContext;
    followsUp?: string | null;
    crashRef?: string | null;
};

type Stored = Pick<IFeedback, "ref" | "kind" | "title" | "body" | "screen" | "context" | "followsUp" | "crashRef" | "status" | "fixedIn" | "reply" | "repliedAt" | "statusChangedAt" | "createdAt"> & { _id: unknown };

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

/** What the sender sees of a report: never `userId` or `ticket`. */
export const feedbackReply = (f: Stored): ReportDto => ({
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

export const createFeedback = async (userId: string, body: CreateReportBody): Promise<ReportDto> => {
    const uid = new Types.ObjectId(userId);

    // shortcut: counted before the write, so two reports sent at the same moment can land one
    // over the cap; harmless at 50.
    // Triage accounts are exempt: their test reports and notes to self shouldn't hit it.
    if (!canTriage(userId) && await Feedback.countDocuments({ userId: uid, status: { $in: OPEN_STATUSES } }) >= OPEN_CAP) {
        throw AppError.limitReached(MESSAGES.feedbackOpenCap);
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
                followsUp: body.followsUp ? new Types.ObjectId(body.followsUp) : null,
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

export const listFeedback = async (userId: string, page: number, limit: number): Promise<Page<ReportDto>> => {
    const filter = { userId: new Types.ObjectId(userId) };
    const [rows, total] = await Promise.all([
        Feedback.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
        Feedback.countDocuments(filter),
    ]);
    return { items: rows.map(feedbackReply), page, limit, hasNextPage: page * limit < total, total };
};

export const getFeedback = async (userId: string, id: string): Promise<ReportDto | null> => {
    const f = await Feedback.findOne({ _id: id, userId: new Types.ObjectId(userId) }).lean();
    return f ? feedbackReply(f) : null;
};
