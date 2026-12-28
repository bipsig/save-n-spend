import mongoose from "mongoose";
import type { FeedbackKind, FeedbackStatus, ITriageFeedback, TriageFilter, TriageList, TriageUpdateBody } from "@save-n-spend/types";
import Feedback, { type IFeedbackDoc } from "../models/Feedback";
import User from "../models/User";
import { AppError } from "../utils/AppError";
import { MESSAGES } from "../utils/messages";
import { pageOf } from "../utils/paginate";
import { feedbackReply, OPEN_STATUSES } from "./feedbackService";
import { notifyUserId } from "./notificationService";

// Triage: the one place that reads every user's reports. Only accounts on TRIAGE_USER_IDS reach
// it (middleware/userLists requireTriage). The reporter is told about a change by a push and a
// bell row whose words never include what they wrote: people type amounts into titles.

const STATUSES: Record<TriageFilter, FeedbackStatus[] | null> = {
    open: [...OPEN_STATUSES],
    looking: ["looking"],
    closed: ["fixed", "wontDo"],
    all: null,
};

type Lean = IFeedbackDoc & { _id: mongoose.Types.ObjectId };

const withReporters = async (docs: Lean[]): Promise<ITriageFeedback[]> => {
    const ids = [...new Set(docs.map((d) => String(d.userId)))];
    const users = await User.find({ _id: { $in: ids } }).select("name email").lean();
    const byId = new Map(users.map((u) => [String(u._id), { name: u.name, email: u.email }]));
    return docs.map((d) => ({ ...feedbackReply(d), reporter: byId.get(String(d.userId)) ?? null, ticket: d.ticket ?? null }));
};

export const listTriage = async (filter: TriageFilter, kind: FeedbackKind | undefined, page: number, limit: number): Promise<TriageList> => {
    const statuses = STATUSES[filter];
    const query = { ...(statuses ? { status: { $in: statuses } } : {}), ...(kind ? { kind } : {}) };
    // Waiting reports oldest first, so nothing sits at the bottom for ever; answered ones newest first.
    const order = filter === "open" || filter === "looking" ? 1 : -1;
    const [docs, total, open] = await Promise.all([
        Feedback.find(query).sort({ createdAt: order, _id: 1 }).skip((page - 1) * limit).limit(limit).lean<Lean[]>(),
        Feedback.countDocuments(query),
        Feedback.countDocuments({ status: { $in: OPEN_STATUSES } }),
    ]);
    return { ...pageOf(await withReporters(docs), page, limit, total), open };
};

export const getTriage = async (id: string): Promise<ITriageFeedback | null> => {
    const doc = await Feedback.findById(id).lean<Lean>();
    return doc ? (await withReporters([doc]))[0] : null;
};

const NOUN: Record<FeedbackKind, string> = { bug: "bug report", idea: "idea", other: "report" };

/** What the reporter's phone shows. Never the report's own words. */
/** What the reporter's phone shows, or null for nothing to tell. Never the report's own words.
 *  A status of its own (looking, fixed) wins; otherwise a new reply is the news, so going back
 *  to Received with a reply still tells them. */
export const reporterNotice = (kind: FeedbackKind, status: FeedbackStatus, fixedIn: string | null, statusChanged: boolean, newReply: boolean): { title: string; body: string } | null => {
    const noun = NOUN[kind];
    if (statusChanged) {
        if (status === "looking") return { title: `We're looking at your ${noun}`, body: "Open My reports to see it" };
        if (status === "fixed") {
            return kind === "idea"
                ? { title: `Your idea is in ${fixedIn}`, body: "Update from What's new to get it" }
                : { title: `Your ${noun} is fixed in ${fixedIn}`, body: "Update from What's new to get it" };
        }
    }
    if (newReply || (statusChanged && status === "wontDo")) return { title: `Sagnik replied to your ${noun}`, body: "Open My reports to read it" };
    return null;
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

const save = async (c: Change, now: Date): Promise<void> => {
    const statusChangedAt = c.statusChanged ? now : c.doc.statusChangedAt;
    const repliedAt = c.replyChanged ? (c.reply ? now : null) : c.doc.repliedAt;
    await Feedback.updateOne({ _id: c.doc._id }, { $set: { status: c.status, fixedIn: c.fixedIn, reply: c.reply, ticket: c.ticket, statusChangedAt, repliedAt } });
    const notice = reporterNotice(c.doc.kind, c.status, c.fixedIn, c.statusChanged, c.replyChanged && Boolean(c.reply));
    if (!notice) return;
    // After the write: a notification never decides whether the change landed.
    await notifyUserId(c.doc.userId, {
        type: "feedbackUpdate", ...notice,
        dedupeKey: `feedback:${c.doc._id}:${c.status}:${(c.statusChanged ? statusChangedAt : repliedAt)?.getTime()}`,
        link: { screen: "feedback", id: String(c.doc._id) },
    });
};

export const updateTriage = async (id: string, body: TriageUpdateBody, now = new Date()): Promise<ITriageFeedback | null> => {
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

/** A new report: a push to each triage account. The words name the kind only. */
export const tellTriage = async (report: { _id: unknown; kind: FeedbackKind }): Promise<void> => {
    const ids = (process.env.TRIAGE_USER_IDS ?? "").split(",").map((s) => s.trim()).filter((s) => mongoose.isValidObjectId(s));
    const title = `New ${NOUN[report.kind]}`;
    await Promise.all(ids.map((id) => notifyUserId(id, {
        type: "feedbackUpdate", title, body: "Open Triage to read it",
        dedupeKey: `feedback:${report._id}:new`, link: { screen: "triage", id: String(report._id) },
    })));
};
