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
import { tripRule, TRIPS_CATEGORY } from "../services/tripEntries";
import { flowTotals } from "../services/figures";
import { categoryBreakdown } from "../services/insightsService";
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
import { MONTHS, MONTHS_LONG, shortDay } from "../utils/dateLabel";
import { coverReminders } from "../services/coverMath";
import {
    billNotice, dailyNotice, goalDeadlineNotice, investmentNotice, monthlyNotice, recurringNotice, returnNotice, warrantyNotice, weeklyNotice,
    type Notice, type TopCategory,
} from "../utils/notificationCopy";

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
            cover?: boolean;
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
): Promise<PeriodFlows> => flowTotals(userId, { start, end }, tripRule("entries", zone));

/** A notice as the bell stores it: amounts in, as the in-app feed masks them itself. */
const said = (notice: Notice): { title: string; body: string } => ({ title: notice.title, body: notice.body });

const remindBills = async (user: ReminderUser, zone: string, now: Date): Promise<void> => {
    // A paid one-off has nothing left to remind. A recurring bill's due date rolls forward when
    // paid, so its nudges follow the next due date, and one still in a past period is overdue.
    const bills = (await Bill.find({ userId: user._id, status: { $ne: "paid" } }).lean()).map((b) => withBillDays(b, zone));

    for (const bill of bills) {
        const state = billState(bill, now, zone, user.prefs?.notifications?.billReminderLead);
        // Settled means nothing is due inside the lead, so there is nothing to say; anything this
        // sends about is payable from the bills screen (gaps row 230).
        if (state.paused || state.settled) continue;
        // Keyed by the DUE DATE, not by today: one nudge per occasion, and a recurring
        // bill's next period is a new key without any state to reset.
        const due = dayKeyInZone(bill.dueDate, zone);
        const lead = bill.reminderDays ?? user.prefs?.notifications?.billReminderLead ?? 3;
        // Its own key per stage, so someone reminded three days early still hears on the day.
        const notice = billNotice({
            name: bill.name,
            amount: bill.amount,
            sip: !!bill.toInvestment,
            days: state.daysUntilDue,
            lead,
            on: dateLabel(bill.dueDate, zone),
        });
        if (!notice) continue;
        await notify(user as NotifiableUser, {
            type: notice.when === "overdue" ? "billOverdue" : "billReminder",
            ...said(notice),
            dedupeKey: `bill:${String(bill._id)}:${notice.when}:${due}`,
            link: { screen: "bills", id: String(bill._id) },
        });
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

        await notify(user as NotifiableUser, {
            type: "goalDeadline",
            ...said(goalDeadlineNotice(goal.name, days, goal.target - goal.saved)),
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
        ...said(dailyNotice(dateLabel(start, zone), { income: flows.income, expenses: flows.expense })!),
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
        ...said(weeklyNotice(dateLabel(start, zone), dateLabel(addDaysInZone(end, zone, -1), zone), { income: flows.income, expenses: flows.expense })),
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
): Promise<TopCategory | null> => {
    const { slices } = await categoryBreakdown(userId, start, end, tripRule("entries", zone));
    const top = slices[0];
    if (!top) return null;
    // A trip isn't a sub-category, so Trips has no "mostly".
    const child = top.categoryId === TRIPS_CATEGORY ? undefined : top.children?.[0];
    return { name: top.name, total: top.total, mostly: child?.name ?? null };
};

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

    const { year, month } = partsInZone(start, zone);

    await notify(user as NotifiableUser, {
        type: "monthlySummary",
        ...said(monthlyNotice(`${MONTHS_LONG[month - 1]} ${year}`, { income: flows.income, expenses: flows.expense }, top)),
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
        ...said(investmentNotice(count)),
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

    await notify(user as NotifiableUser, {
        type: "recurringFound",
        ...said(recurringNotice(expenses.map((p) => p.title))),
        dedupeKey: `recurring:${keysSignature(expenses.map((p) => p.key))}`,
        link: { screen: "bills", id: "suggestions" },
    });
};

/** "Mon, 7 Dec" from a calendar day, never shifted by a zone. */
const weekdayDay = (day: string): string => {
    const at = new Date(`${day}T00:00:00Z`);
    return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][at.getUTCDay()]}, ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
};

/** Returns and warranties (2.9.0, W-2/W-3): two days before a return window closes, on its last
 *  day, and 30 days before a warranty ends. No amounts in the copy. */
export const remindCover = async (user: ReminderUser, zone: string, now: Date): Promise<void> => {
    if (user.prefs?.notifications?.cover === false) return;
    const today = dayKeyInZone(now, zone);
    const rows = await Transaction.find({
        userId: user._id,
        type: "expense",
        returnedOn: null,
        $or: [{ returnBy: { $type: "string", $gte: today } }, { warrantyUntil: { $type: "string", $gte: today } }],
    }).select("title returnBy warrantyUntil returnedOn").lean();

    for (const row of rows) {
        for (const due of coverReminders(String(row._id), row, today)) {
            const title = row.title ?? "A purchase";
            const notice = due.occasion === "warranty30d" ? warrantyNotice(title, due.daysLeft, weekdayDay(due.day)) : returnNotice(title, due.daysLeft, weekdayDay(due.day));
            await notify(user as NotifiableUser, {
                type: due.occasion === "warranty30d" ? "warrantyEnding" : "returnWindow",
                ...said(notice),
                dedupeKey: due.dedupeKey,
                link: { screen: "transaction", id: String(row._id) },
            });
        }
    }
};

/** Users whose reminders run at the same time. Each user's own steps stay in order. */
export const REMINDER_BATCH = 8;

/** Runs `fn` over `items`, at most `size` at a time, one batch after another. */
export const inBatches = async <T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> => {
    for (let i = 0; i < items.length; i += size) {
        await Promise.all(items.slice(i, i + size).map(fn));
    }
};

/**
 * The live users it is at least SEND_HOUR for, where they are. Read from the zones in use, so a
 * tick before 6pm everywhere loads nobody. A zone the server can't read counts as the default
 * zone, as everywhere else, and so does a user with none stored.
 */
const usersDue = async (now: Date): Promise<ReminderUser[]> => {
    // `deactivatedAt: null` matches a live account and one written before the field existed.
    // A deleted account must stop hearing from us even though its data is still there.
    const live = { deactivatedAt: null };
    const zones = (await User.distinct("prefs.timeZone", live)) as (string | null)[];
    const due: (string | null)[] = zones.filter((z) => partsInZone(now, normalizeZone(z)).hour >= SEND_HOUR);
    // `null` in `$in` also matches a user with no zone stored.
    if (partsInZone(now, normalizeZone(null)).hour >= SEND_HOUR) due.push(null);
    if (!due.length) return [];
    return User.find({ ...live, "prefs.timeZone": { $in: due } })
        .select("pushToken prefs.timeZone prefs.notifications")
        .lean() as Promise<ReminderUser[]>;
};

/** How long a running pass keeps the next one out. Under the hourly tick, so a pass that hangs
 *  (a push or a database read with no timeout) costs one hour's reminders, not every later one. */
export const PASS_HOLD_MS = 50 * 60_000;

/** The pass in flight, by the instant it ran for. */
let running: { at: number } | null = null;

/**
 * One pass over every live user it is evening for, notifications switched off included: that
 * switch silences push only, and the bell still gets the rows (gaps row 17). `now` is a
 * parameter so a script or test can drive this at an arbitrary instant — nothing inside reads
 * the clock. Users run REMINDER_BATCH at a time, and a pass that starts while one started less
 * than PASS_HOLD_MS before is skipped (gaps row 137): dedupe keys stop a double send, but two
 * passes would still double the reads.
 *
 * shortcut: the overlap guard is this process's own; a second API instance would run its own
 * pass, still deduped. Move it to a lease document in the database if the API ever runs twice.
 */
export const runReminders = async (now: Date = new Date()): Promise<{ ran: boolean; users: number }> => {
    if (running && now.getTime() - running.at < PASS_HOLD_MS) {
        log({ source: "job", route: "reminders", message: "skipped: the previous pass is still running" });
        return { ran: false, users: 0 };
    }
    if (running) {
        log({ source: "job", route: "reminders", message: "the previous pass is still running after its hold; starting anyway" });
    }
    const mine = { at: now.getTime() };
    running = mine;
    try {
        const users = await usersDue(now);
        await inBatches(users, REMINDER_BATCH, (user) => remindOne(user, now));
        return { ran: true, users: users.length };
    }
    finally {
        // A hung pass that finishes after a newer one started must not clear the newer one.
        if (running === mine) running = null;
    }
};

const remindOne = async (user: ReminderUser, now: Date): Promise<void> => {
    try {
        const zone = normalizeZone(user.prefs?.timeZone);
        const { hour, weekday, day } = partsInZone(now, zone);

        // `>=` rather than `===` for catch-up: a restart can swallow the 6 o'clock hour,
        // and late beats never. Dedupe keys prevent the double send.
        if (hour < SEND_HOUR) return;

        await remindBills(user, zone, now);
        await remindGoalDeadlines(user, zone, now);
        await remindRecurring(user, zone, now);
        await remindCover(user, zone, now);

        if (hour >= DAILY_HOUR) {
            await sendDailySummary(user, zone, now);
        }

        // Monday, where the user is.
        if (weekday === 1 && hour >= WEEKLY_HOUR) {
            await sendWeeklySummary(user, zone, now);
        }

        if (day === 1 && hour >= MONTHLY_HOUR) {
            await sendMonthlySummary(user, zone, now);
        }

        // On the user's own chosen day of month (default 1, capped at 28 on the way in).
        if (day === (user.prefs?.notifications?.investmentReminderDay ?? 1) && hour >= REVALUE_HOUR) {
            await sendRevalueReminder(user, zone, now);
        }
    }
    catch (err) {
        // One user's bad data must not stop the other users' reminders.
        log({ source: "job", route: "reminders", userId: String(user._id), message: `failed: ${(err as Error).message}`, stack: (err as Error).stack ?? null });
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
