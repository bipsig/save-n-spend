import { Types } from "mongoose";
import Feedback, { type FeedbackKind, type FeedbackStatus, type IFeedback } from "../models/Feedback";
import User from "../models/User";
import { AppError } from "../utils/AppError";
import { MESSAGES } from "../utils/messages";
import { feedbackReply, OPEN_STATUSES, type ReportDto } from "./feedbackService";

// Triage: the one place that reads every user's reports. Only accounts on SNW_TRIAGE_USER_IDS
// reach it (middleware/userLists requireTriage). Unlike Save n Spend there is no push and no
// bell (m3-design 9 and 17): the reporter sees a change as My reports' dot and More's
// "1 reply", and a triager sees new reports as More's "3 open".

export type TriageFilter = "open" | "looking" | "closed" | "all";

/** Who sent it, as Triage shows it: the first name and whether the account is closed. Never the email. */
export type Reporter = { firstName: string | null; closed: boolean };

export type TriageReportDto = ReportDto & { reporter: Reporter | null; ticket: number | null };

export type TriageUpdateBody = { status?: FeedbackStatus; fixedIn?: string | null; reply?: string | null; ticket?: number | null };

const STATUSES: Record<TriageFilter, FeedbackStatus[] | null> = {
    open: [...OPEN_STATUSES],
    looking: ["looking"],
    closed: ["fixed", "wontDo"],
    all: null,
};

type Lean = IFeedback & { _id: Types.ObjectId };

/** "Asha Rao" → "Asha"; no name → null. */
export const firstName = (name: string | null | undefined): string | null => name?.trim().split(/\s+/)[0] || null;

const withReporters = async (docs: Lean[]): Promise<TriageReportDto[]> => {
    const ids = [...new Set(docs.map((d) => String(d.userId)))];
    const users = await User.find({ _id: { $in: ids } }).select("name deactivatedAt").lean();
    const byId = new Map(users.map((u) => [String(u._id), { firstName: firstName(u.name), closed: !!u.deactivatedAt }]));
    return docs.map((d) => ({ ...feedbackReply(d), reporter: byId.get(String(d.userId)) ?? null, ticket: d.ticket ?? null }));
};

export const listTriage = async (filter: TriageFilter, kind: FeedbackKind | undefined, page: number, limit: number) => {
    const statuses = STATUSES[filter];
    const query = { ...(statuses ? { status: { $in: statuses } } : {}), ...(kind ? { kind } : {}) };
    // Waiting reports oldest first, so nothing sits at the bottom for ever; answered ones newest first.
    const order = filter === "open" || filter === "looking" ? 1 : -1;
    const [docs, total, open] = await Promise.all([
        Feedback.find(query).sort({ createdAt: order, _id: 1 }).skip((page - 1) * limit).limit(limit).lean<Lean[]>(),
        Feedback.countDocuments(query),
        Feedback.countDocuments({ status: { $in: OPEN_STATUSES } }),
    ]);
    return { items: await withReporters(docs), page, limit, hasNextPage: page * limit < total, total, open };
};

export const getTriage = async (id: string): Promise<TriageReportDto | null> => {
    const doc = await Feedback.findById(id).lean<Lean>();
    return doc ? (await withReporters([doc]))[0] : null;
};

const needsVersion = () => new AppError(400, MESSAGES.feedbackFixedNeedsVersion, { code: "invalid_input", issues: [{ path: "fixedIn", message: MESSAGES.feedbackFixedNeedsVersion }] });
const needsReply = () => new AppError(400, MESSAGES.feedbackWontDoNeedsReply, { code: "invalid_input", issues: [{ path: "reply", message: MESSAGES.feedbackWontDoNeedsReply }] });

type Change = { doc: Lean; status: FeedbackStatus; fixedIn: string | null; reply: string | null; ticket: number | null; statusChanged: boolean; replyChanged: boolean };

/** What a PATCH makes of a report, or the refusal. Pure, for tests. */
export const applyTriage = (doc: Lean, body: TriageUpdateBody): Change => {
    const status = body.status ?? doc.status;
    const reply = body.reply === undefined ? doc.reply : (body.reply || null);
    const fixedIn = status === "fixed" ? (body.fixedIn === undefined ? doc.fixedIn : body.fixedIn) : null;
    if (status === "fixed" && !fixedIn) throw needsVersion();
    if (status === "wontDo" && !reply) throw needsReply();
    return {
        doc, status, fixedIn, reply,
        ticket: body.ticket === undefined ? doc.ticket : body.ticket,
        // A new "fixed in" version is news too.
        statusChanged: status !== doc.status || (status === "fixed" && fixedIn !== doc.fixedIn),
        replyChanged: reply !== doc.reply,
    };
};

// The stamps are what My reports' dot compares, so a change the reporter should see moves one.
const save = async (c: Change, now: Date): Promise<void> => {
    const statusChangedAt = c.statusChanged ? now : c.doc.statusChangedAt;
    const repliedAt = c.replyChanged ? (c.reply ? now : null) : c.doc.repliedAt;
    await Feedback.updateOne({ _id: c.doc._id }, { $set: { status: c.status, fixedIn: c.fixedIn, reply: c.reply, ticket: c.ticket, statusChangedAt, repliedAt } });
};

export const updateTriage = async (id: string, body: TriageUpdateBody, now = new Date()): Promise<TriageReportDto | null> => {
    const doc = await Feedback.findById(id).lean<Lean>();
    if (!doc) return null;
    await save(applyTriage(doc, body), now);
    return getTriage(id);
};

/** After a release: every listed report still waiting becomes fixed in `fixedIn`. Reports
 *  already answered are left alone and counted as skipped. */
export const markFixed = async (ids: string[], fixedIn: string, now = new Date()): Promise<{ updated: number; skipped: number }> => {
    const docs = await Feedback.find({ _id: { $in: ids }, status: { $in: OPEN_STATUSES } }).lean<Lean[]>();
    for (const doc of docs) await save(applyTriage(doc, { status: "fixed", fixedIn }), now);
    return { updated: docs.length, skipped: new Set(ids).size - docs.length };
};
