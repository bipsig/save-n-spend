import cron from "node-cron";
import mongoose from "mongoose";
import Account from "../models/Account";
import Bill from "../models/Bill";
import Goal, { LIVE_GOAL } from "../models/Goal";
import Transaction from "../models/Transaction";
import User from "../models/User";
import { billState, daysUntilDue, withBillDays } from "../services/billService";
import { withDeadlineDay } from "../utils/calendarDays";
import { getRecurringSuggestions, keysSignature } from "../services/recurringService";
import { notify, wantsNotification, type NotifiableUser } from "../services/notificationService";
import { summaryTotals, type SummaryGroup } from "../services/transactionFilter";
import { entryStages, tripRule, TRIPS_CATEGORY } from "../services/tripEntries";
import { categoryBreakdown } from "../controllers/insightsController";
import { formatAmount } from "../utils/money";
import { log } from "../utils/logger";
import {
    addDaysInZone,
    addMonthsInZone,
    dayKeyInZone,
    monthLabelInZone,
    normalizeZone,
    partsInZone,
    startOfDayInZone,
    startOfMonthInZone,
    startOfWeekInZone,
} from "../utils/timezone";
import { shortDay } from "../utils/dateLabel";
import { duePhrase } from "../utils/duePhrase";

// The scheduled half of notifications: the nudges nobody's action triggers — a bill due on
// Friday, a goal deadline next week, yesterday's spending, last month's wrap-up.
//
// The tick is hourly, and every decision inside it is made against each user's OWN wall clock
// via `prefs.timeZone`, so one schedule delivers 6pm in Delhi and 6pm in Berlin.

/**
 * No reminder is sent before 6pm local. Evening rather than morning is a hosting constraint:
 * Render's free tier spins an idle instance down and takes 50s+ to return, longer than any free
 * pinger holds a request open — so a pinger keeps the service awake but cannot wake it, making
 * mornings the least reliable hour to promise anything. These four constants are all that need
 * to change if the API leaves the free tier.
 */
const SEND_HOUR = 18;

/**
 * Each digest gets its own hour, because the 1st can be a Monday — all three periods close on
 * the same evening, and sent together they look like a bug. Floors, not exact times: the
 * `hour >=` comparison below means a server down all day still delivers all three on the first
 * tick it manages, and 8pm leaves three hours of slack before the uptime window closes.
 */
const DAILY_HOUR = 18;
const WEEKLY_HOUR = 19;
const MONTHLY_HOUR = 20;
/** The revalue-investments nudge, on the user's own chosen day of month. Same evening slot
 *  as the monthly digest — a different type and dedupe key, so if a user's reminder day is
 *  the 1st the two are distinct nudges, not a collision. */
const REVALUE_HOUR = 20;

/** How far ahead a goal deadline starts being mentioned. */
const DEADLINE_WINDOW_DAYS = 7;

const plural = (count: number, word: string): string =>
    `${count} ${word}${count === 1 ? "" : "s"}`;

/** "12 Sep", read in the user's zone — the date they'd see on the bill itself. */
const dateLabel = shortDay;

/** The lean projection every reminder below works from. */
type ReminderUser = {
    _id: mongoose.Types.ObjectId;
    pushToken?: string;
    prefs?: {
        timeZone?: string;
        notifications?: {
            enabled?: boolean;
            billReminderLead?: number;
            budgetAlerts?: boolean;
            goalMilestones?: boolean;
            dailySummary?: boolean;
            weeklySummary?: boolean;
            monthlySummary?: boolean;
            investmentReminder?: boolean;
            investmentReminderDay?: number;
        };
    };
};

/** The money that moved in a closed period, and how many times. Transfers and adjustments
 *  are excluded exactly as insights excludes them. Each closed trip is one expense on its close
 *  day (2.8.6); `tripExpense` is that part of `expense`. */
type PeriodFlows = { income: number; expense: number; tripExpense: number; count: number };

export const flowsBetween = async (
    userId: mongoose.Types.ObjectId,
    start: Date,
    end: Date,
    zone: string,
): Promise<PeriodFlows> => {
    const rows = await Transaction.aggregate<SummaryGroup & { count: number }>([
        ...entryStages({ userId, type: { $in: ["income", "expense"] }, occurredAt: { $gte: start, $lt: end } }, zone),
        { $group: { _id: { type: "$type", trip: { $gt: ["$tripId", null] } }, total: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]);
    const totals = summaryTotals(rows, undefined);

    return {
        income: totals.income,
        expense: totals.expenses,
        tripExpense: totals.tripExpenses,
        count: rows.reduce((sum, row) => sum + row.count, 0),
    };
};

/** The one sentence all three digests end with, so they read consistently. "Spent" includes
 *  each closed trip as one expense, as every total does. */
export const flowLine = (flows: PeriodFlows): string => {
    const net = flows.income - flows.expense;
    return `Spent ${formatAmount(flows.expense)}, earned ${formatAmount(flows.income)}`
        + (net >= 0
            ? ` — ${formatAmount(net)} put aside.`
            : ` — ${formatAmount(-net)} more than you earned.`);
};

const remindBills = async (user: ReminderUser, zone: string, now: Date): Promise<void> => {
    // A paid one-off has nothing left to remind. A recurring bill's due date rolls forward when
    // paid, so its nudges follow the next due date, and one still in a past period is overdue.
    const bills = (await Bill.find({ userId: user._id, status: { $ne: "paid" } }).lean()).map((b) => withBillDays(b, zone));

    for (const bill of bills) {
        const state = billState(bill, now, zone, user.prefs?.notifications?.billReminderLead);
        // Settled means nothing is due inside the lead, so there is nothing to say; anything this
        // sends about is payable from the bills screen (gaps row 230).
        if (state.paused || state.settled) continue;
        const days = state.daysUntilDue;
        const amount = formatAmount(bill.amount);
        // Keyed by the DUE DATE, not by today: one nudge per occasion, and a recurring
        // bill's next period is a new key without any state to reset.
        const due = dayKeyInZone(bill.dueDate, zone);
        const lead = bill.reminderDays ?? user.prefs?.notifications?.billReminderLead ?? 3;
        // A SIP bill funds an investment — the nudge reads as investing, not paying a bill.
        const sip = !!bill.toInvestment;

        if (days < 0) {
            await notify(user as NotifiableUser, {
                type: "billOverdue",
                title: sip ? `${bill.name} — SIP overdue` : `${bill.name} is overdue`,
                body: sip ? `${amount} to invest, ${duePhrase(days)}.` : `${amount}, ${duePhrase(days)}.`,
                dedupeKey: `bill:${String(bill._id)}:overdue:${due}`,
                link: { screen: "bills", id: String(bill._id) },
            });
            continue;
        }

        if (days === 0) {
            // Its own key, so someone reminded three days early still hears about it on the day.
            await notify(user as NotifiableUser, {
                type: "billReminder",
                title: sip ? `Time to invest — ${bill.name}` : `${bill.name} is due today`,
                body: sip ? `${amount} to invest today.` : `${amount} due today.`,
                dedupeKey: `bill:${String(bill._id)}:today:${due}`,
                link: { screen: "bills", id: String(bill._id) },
            });
            continue;
        }

        if (days <= lead) {
            await notify(user as NotifiableUser, {
                type: "billReminder",
                title: sip ? `${bill.name} · ${duePhrase(days)}` : `${bill.name} ${duePhrase(days)}`,
                body: sip ? `${amount} to invest on ${dateLabel(bill.dueDate, zone)}.` : `${amount} due on ${dateLabel(bill.dueDate, zone)}.`,
                dedupeKey: `bill:${String(bill._id)}:due:${due}`,
                link: { screen: "bills", id: String(bill._id) },
            });
        }
    }
};

const remindGoalDeadlines = async (user: ReminderUser, zone: string, now: Date): Promise<void> => {
    if (!wantsNotification(user.prefs?.notifications, "goalDeadline")) return;

    const goals = (await Goal.find({
        userId: user._id,
        ...LIVE_GOAL,
        deadline: { $exists: true, $ne: null },
    }).lean()).map((g) => withDeadlineDay(g, zone));

    for (const goal of goals) {
        // Nothing to warn about on a goal that is already funded.
        if (!goal.deadline || goal.saved >= goal.target) continue;

        const days = daysUntilDue(goal.deadline, now, zone);
        if (days < 0 || days > DEADLINE_WINDOW_DAYS) continue;

        const short = formatAmount(goal.target - goal.saved);

        await notify(user as NotifiableUser, {
            type: "goalDeadline",
            title: `${goal.name} is ${duePhrase(days)}`,
            body: `${short} still to go.`,
            dedupeKey: `goal:${String(goal._id)}:deadline:${dayKeyInZone(goal.deadline, zone)}`,
            link: { screen: "goals", id: String(goal._id) },
        });
    }
};

const sendDailySummary = async (user: ReminderUser, zone: string, now: Date): Promise<void> => {
    if (!wantsNotification(user.prefs?.notifications, "dailySummary")) return;

    // Zone-local midnight bounds, never "the last 24 hours", which would leak most of a day of
    // today's spending into yesterday's digest.
    const end = startOfDayInZone(now, zone);
    const start = addDaysInZone(end, zone, -1);

    const flows = await flowsBetween(user._id, start, end, zone);

    // An empty day is the most common day there is; silence is the correct digest.
    if (flows.count === 0) return;

    await notify(user as NotifiableUser, {
        type: "dailySummary",
        // The date, not "Yesterday", which stops being true if the push is read late.
        title: `${dateLabel(start, zone)} in review`,
        body: `${flowLine(flows)} ${plural(flows.count, "transaction")}.`,
        // Keyed by the day COVERED, not today, so a re-run lands on the same key.
        dedupeKey: `daily:${dayKeyInZone(start, zone)}`,
        link: { screen: "insights" },
    });
};

const sendWeeklySummary = async (user: ReminderUser, zone: string, now: Date): Promise<void> => {
    if (!wantsNotification(user.prefs?.notifications, "weeklySummary")) return;

    // The week that just ended, bounded by the two zone-local Mondays.
    const end = startOfWeekInZone(now, zone);
    const start = addDaysInZone(end, zone, -7);

    const flows = await flowsBetween(user._id, start, end, zone);

    if (flows.count === 0) return;

    await notify(user as NotifiableUser, {
        type: "weeklySummary",
        title: "Your week in review",
        body: flowLine(flows),
        dedupeKey: `weekly:${dayKeyInZone(end, zone)}`,
        link: { screen: "insights" },
    });
};

/** Where the most of it went: the top slice the Insights screen this opens shows (a parent
 *  category, or Trips), and its biggest sub-category (gaps row 177). */
export const topSpendCategory = async (
    userId: mongoose.Types.ObjectId,
    start: Date,
    end: Date,
    zone: string,
): Promise<{ name: string; total: number; mostly: string | null } | null> => {
    const { slices } = await categoryBreakdown(userId, start, end, tripRule("entries", zone));
    const top = slices[0];
    if (!top) return null;
    // A trip isn't a sub-category, so Trips has no "mostly".
    const child = top.categoryId === TRIPS_CATEGORY ? undefined : top.children?.[0];
    return { name: top.name, total: top.total, mostly: child?.name ?? null };
};

/** " Most went to Bills & Utilities — ₹33,250.00, mostly Rent." */
export const topCategoryLine = (top: { name: string; total: number; mostly: string | null } | null): string =>
    top ? ` Most went to ${top.name} — ${formatAmount(top.total)}${top.mostly ? `, mostly ${top.mostly}` : ""}.` : "";

const sendMonthlySummary = async (user: ReminderUser, zone: string, now: Date): Promise<void> => {
    if (!wantsNotification(user.prefs?.notifications, "monthlySummary")) return;

    // The two zone-local month starts, not day arithmetic, so February needs no special case.
    const end = startOfMonthInZone(now, zone);
    const start = addMonthsInZone(end, zone, -1);

    const [flows, top] = await Promise.all([
        flowsBetween(user._id, start, end, zone),
        topSpendCategory(user._id, start, end, zone),
    ]);

    if (flows.count === 0) return;

    const monthName = new Intl.DateTimeFormat("en-IN", { timeZone: zone, month: "long" }).format(start);

    await notify(user as NotifiableUser, {
        type: "monthlySummary",
        title: `${monthName} in review`,
        body: flowLine(flows) + topCategoryLine(top),
        // The label carries the year, so this cannot collide with the same month next year.
        dedupeKey: `monthly:${monthLabelInZone(start, zone)}`,
        link: { screen: "insights" },
    });
};

const sendRevalueReminder = async (user: ReminderUser, zone: string, now: Date): Promise<void> => {
    if (!wantsNotification(user.prefs?.notifications, "revalueInvestments")) return;

    // Nothing to revalue → no nudge. Cheap count, and it keeps the reminder honest for
    // someone who turned it on but hasn't added an investment yet.
    const count = await Account.countDocuments({ userId: user._id, type: "investment", isArchived: false });
    if (count === 0) return;

    await notify(user as NotifiableUser, {
        type: "revalueInvestments",
        title: "Time to update your investments",
        body: `Update what your ${plural(count, "investment")} ${count === 1 ? "is" : "are"} worth today to keep your net worth and returns accurate.`,
        // Month-scoped, so it fires at most once in a given month however many ticks run.
        dedupeKey: `revalue:${monthLabelInZone(now, zone)}`,
        // `id: "revalue"` is the sentinel routeFor reads to open the hub with its revalue
        // sheet already up — the nudge's whole point is to prompt the update, not just land
        // on the screen. A plain investments link (e.g. a future milestone push) omits it.
        link: { screen: "investments", id: "revalue" },
    });
};

/** New repeating payments that aren't bills yet. Keyed by the set of suggestions, so it
 *  fires once per new find — not every evening the same ones are still there. */
const remindRecurring = async (user: ReminderUser, zone: string, now: Date): Promise<void> => {
    if (!wantsNotification(user.prefs?.notifications, "recurringFound")) return;

    const { expenses } = await getRecurringSuggestions(user._id, zone, now);
    if (expenses.length === 0) return;

    const top = expenses[0];
    await notify(user as NotifiableUser, {
        type: "recurringFound",
        title: expenses.length === 1
            ? `${top.title} looks like a monthly payment`
            : `${plural(expenses.length, "payment")} look like they repeat`,
        body: `Turn ${expenses.length === 1 ? "it" : "them"} into ${expenses.length === 1 ? "a bill" : "bills"} to get reminded before ${expenses.length === 1 ? "it's" : "they're"} due.`,
        dedupeKey: `recurring:${keysSignature(expenses.map((p) => p.key))}`,
        link: { screen: "bills", id: "suggestions" },
    });
};

/**
 * One pass over every live user, notifications switched off included: that switch silences
 * push only, and the bell still gets the rows (gaps row 17). `now` is a parameter so a
 * script or test can drive this at an arbitrary instant — nothing inside reads the clock. A full
 * scan is fine at this size; the shape to move to is a query per zone-offset bucket.
 */
export const runReminders = async (now: Date = new Date()): Promise<void> => {
    // `deactivatedAt: null` matches a live account and one written before the field existed.
    // A deleted account must stop hearing from us even though its data is still there.
    const users = await User.find({ deactivatedAt: null })
        .select("pushToken prefs.timeZone prefs.notifications")
        .lean();

    for (const user of users) {
        try {
            const zone = normalizeZone(user.prefs?.timeZone);
            const { hour, weekday, day } = partsInZone(now, zone);

            // `>=` rather than `===` for catch-up: a restart can swallow the 6 o'clock hour,
            // and late beats never. Dedupe keys prevent the double send.
            if (hour < SEND_HOUR) continue;

            await remindBills(user as ReminderUser, zone, now);
            await remindGoalDeadlines(user as ReminderUser, zone, now);
            await remindRecurring(user as ReminderUser, zone, now);

            if (hour >= DAILY_HOUR) {
                await sendDailySummary(user as ReminderUser, zone, now);
            }

            // Monday, where the user is.
            if (weekday === 1 && hour >= WEEKLY_HOUR) {
                await sendWeeklySummary(user as ReminderUser, zone, now);
            }

            if (day === 1 && hour >= MONTHLY_HOUR) {
                await sendMonthlySummary(user as ReminderUser, zone, now);
            }

            // On the user's own chosen day of month (default 1, capped at 28 on the way in).
            if (day === (user.prefs?.notifications?.investmentReminderDay ?? 1) && hour >= REVALUE_HOUR) {
                await sendRevalueReminder(user as ReminderUser, zone, now);
            }
        }
        catch (err) {
            // One user's bad data must not stop the other users' reminders.
            log({ source: "job", route: "reminders", userId: String(user._id), message: `failed: ${(err as Error).message}`, stack: (err as Error).stack ?? null });
        }
    }
};

/** Starts the hourly tick, once, after the DB connection is up. Hourly rather than daily
 *  because "6pm" is twenty-something different instants across the zone database. */
export const startReminderJob = (): void => {
    // Set on any machine sharing the real database, or a dev server sends production
    // reminders from a laptop.
    if (process.env.DISABLE_REMINDERS === "true") {
        console.log("Reminder job disabled (DISABLE_REMINDERS=true)");
        return;
    }

    cron.schedule("0 * * * *", () => {
        void runReminders().catch((err) => {
            console.error("[reminders] tick failed", err);
        });
    });

    console.log("Reminder job scheduled (hourly)");
};
