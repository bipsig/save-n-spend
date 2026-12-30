import { MESSAGES } from "../utils/messages";

// Every zod issue becomes a labelled plain sentence. A message a schema writes itself
// (`.max(20, "A meal can have up to 20 items")`) always wins; this replaces zod's own text,
// which must never reach a person. Passed per parse (schemas/z.ts `parseOptions`).

/** What a field is called in the app. Dotted paths without list indexes win over plain keys. */
const LABELS: Record<string, string> = {
    email: "Email", password: "Password", currentPassword: "Your current password", newPassword: "The new password",
    name: "Name", timeZone: "Time zone", refreshToken: "Your session", useModel: "Read meals with Apple Intelligence",
    consent: "Consent", "consent.noticeVersion": "The notice version", "consent.adult": "The 18 or older box", "consent.agree": "The agree box",
    noticeVersion: "The notice version", adult: "The 18 or older box", agree: "The agree box",
    kcalTarget: "Daily calories", workoutsPerWeek: "Workouts a week", targetWeightG: "Target weight", waterGlasses: "Glasses of water",
    clientId: "The entry's id", eatenAt: "When you ate", slot: "Meal", text: "What you ate", parser: "How the meal was read",
    items: "The items", "items.name": "An item's name", "items.foodId": "An item's dish", "items.source": "An item's source",
    "items.qty": "An item's quantity", "items.unit": "An item's unit", "items.grams": "An item's grams", "items.kcal": "An item's calories",
    usualMealId: "The usual meal", fromMealId: "The meal", routineId: "The routine", fromWorkoutId: "The workout",
    label: "Dish name", unit: "Unit", grams: "Grams", kcalPerUnit: "Calories",
    at: "When", kind: "Kind of workout", sport: "Sport", minutes: "Minutes", effort: "Effort", note: "Note",
    weightG: "Weight", glasses: "Glasses", date: "Date", day: "Date", from: "Start date", to: "End date", range: "Range",
    page: "Page", limit: "Page size", format: "Format",
    // Report a problem and Triage. `kind` and `screen` carry their own messages in feedbackSchema.
    title: "Title", body: "Description", reply: "Reply", fixedIn: "Fixed in", ticket: "Ticket", ids: "The reports", status: "Status",
    "context.appVersion": "App version", "context.build": "Build", "context.os": "System", "context.model": "Device",
    "context.timeZone": "Time zone", "context.deviceTimeZone": "The phone's time zone", "context.fromScreen": "Opened from",
    "context.recentRefs": "Recent errors", "context.privacyMode": "Privacy mode", "context.offline": "Offline",
};

export const labelFor = (path: readonly PropertyKey[]): string => {
    const keys = path.filter((p): p is string => typeof p === "string");
    return LABELS[keys.join(".")] ?? LABELS[keys[keys.length - 1] ?? ""] ?? "A value";
};

type Issue = {
    code?: string;
    path?: PropertyKey[];
    input?: unknown;
    origin?: string;
    minimum?: number | bigint;
    maximum?: number | bigint;
    format?: string;
    expected?: string;
    message?: string;
};

export const messageFor = (issue: Issue): string => {
    const label = labelFor(issue.path ?? []);
    switch (issue.code) {
        case "invalid_type":
            if (issue.input === undefined) return `${label} is required`;
            if (issue.expected === "number" || issue.expected === "int") return `${label} must be a number`;
            return `${label} isn't valid`;
        case "too_small":
            if (issue.origin === "string") return Number(issue.minimum) <= 1 ? `${label} is required` : `${label} needs at least ${Number(issue.minimum)} characters`;
            if (issue.origin === "array") return `${label} needs at least ${Number(issue.minimum)}`;
            return `${label} is too small`;
        case "too_big":
            if (issue.origin === "string") return `${label} can be at most ${Number(issue.maximum)} characters`;
            if (issue.origin === "array") return `${label} can have at most ${Number(issue.maximum)}`;
            return `${label} is too big`;
        case "invalid_format":
            if (issue.format === "email") return "That email doesn't look right";
            return `${label} isn't valid`;
        case "invalid_value":
        case "invalid_union":
            return `${label} isn't one of the options`;
        case "unrecognized_keys":
            return MESSAGES.unexpectedField;
        case "not_multiple_of":
            return `${label} isn't a step it can take`;
        default:
            return `${label} isn't valid`;
    }
};
