// Which day an instant belongs to, always in the user's IANA zone (Save n Spend's pattern,
// snw-api's own copy). Built on `Intl` and `Date.UTC`, so the server's own TZ affects nothing.

export const DEFAULT_ZONE = "Asia/Kolkata";

const formatters = new Map<string, Intl.DateTimeFormat>();
const formatterFor = (zone: string): Intl.DateTimeFormat => {
    let f = formatters.get(zone);
    if (!f) {
        f = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
        formatters.set(zone, f);
    }
    return f;
};

export const isValidZone = (zone: string): boolean => {
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: zone });
        return true;
    }
    catch {
        return false;
    }
};

/** A zone safe to hand to `Intl`; a bad stored zone degrades to the default rather than a 500. */
export const normalizeZone = (zone?: string | null): string => (zone && isValidZone(zone) ? zone : DEFAULT_ZONE);

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day as `YYYY-MM-DD`. */
export const isDayKey = (s: string): boolean => {
    const m = DAY_KEY.exec(s);
    if (!m) return false;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
};

/** `YYYY-MM-DD` that a clock in `zone` reads at `instant`. */
export const dayKeyInZone = (instant: Date, zone: string): string => {
    const parts = formatterFor(normalizeZone(zone)).formatToParts(instant);
    const read = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    return `${read("year")}-${read("month")}-${read("day")}`;
};

/** `addDays("2026-12-28", -1)` → "2026-12-27". Calendar arithmetic, no zone involved. */
export const addDays = (day: string, n: number): string => {
    const [y, m, d] = day.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** Whole days from `a` to `b` (b − a). */
export const daysBetween = (a: string, b: string): number => {
    const t = (s: string) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
    return Math.round((t(b) - t(a)) / 86_400_000);
};

/** 1 = Monday … 7 = Sunday. */
export const isoWeekday = (day: string): number => {
    const [y, m, d] = day.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
};
