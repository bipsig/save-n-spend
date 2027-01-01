// The zod schemas behind the five multi-field sheets that used to check by hand (gaps row 118):
// TripSheet, TripExpenseSheet, SettleSheet, EditAccountSheet and EditCategorySheet. Each sheet
// validates through react-hook-form's zodResolver, so every field's problem shows under that
// field at once. Pure, so the rules are tested under node (lib/formSchemas.test.ts).
import { z } from "zod/v4";
import { NAME_MAX, NAME_MIN } from "@save-n-spend/types";
import { amountTextSchema, parseMoney } from "./format/moneyInput";

const name = (empty: string) =>
  z.string().trim().min(NAME_MIN, empty).max(NAME_MAX, `Keep it to ${NAME_MAX} characters`);

/** Amount text that may be zero or blank (blank counts as zero). */
const amountTextOrBlank = (message: string) => amountTextSchema({ message, min: 0, blank: 0 });

export const categoryFormSchema = z.object({
  name: name("Give the category a name"),
});

export const tripFormSchema = z
  .object({
    name: name("Give the trip a name."),
    start: z.date(),
    end: z.date(),
  })
  .refine((t) => t.end >= t.start, { path: ["end"], message: "The trip can't end before it starts." });

/** `money` formats paise for the message, so this file stays free of the privacy store. */
export const tripExpenseFormSchema = (money: (paise: number) => string) =>
  z
    .object({
      title: z.string().trim().min(1, "Give it a name."),
      cost: z.number({ error: "Enter the amount." }).refine((n) => n > 0, "Enter the amount."),
      // A typed share that isn't an amount is NaN; the check below names it under the shares.
      shares: z.array(z.object({ amount: z.number().or(z.nan()) })).min(1, "Tick who it's split between."),
      paidByMe: z.boolean(),
      paidFrom: z.string().nullable(),
    })
    .superRefine((e, ctx) => {
      const typo = e.shares.some((s) => Number.isNaN(s.amount));
      const assigned = e.shares.reduce((s, x) => s + x.amount, 0);
      if (typo) {
        ctx.addIssue({ code: "custom", path: ["shares"], message: "A share isn't an amount. Fix it, or enter 0." });
      }
      else if (e.cost > 0 && e.shares.length > 0 && assigned !== e.cost) {
        ctx.addIssue({ code: "custom", path: ["shares"], message: `The shares add up to ${money(assigned)} — they need to make ${money(e.cost)}.` });
      }
      if (e.paidByMe && !e.paidFrom) ctx.addIssue({ code: "custom", path: ["paidFrom"], message: "Pick the account you paid from." });
    });

export const settleFormSchema = z.object({
  amount: z.number({ error: "Enter the amount." }).refine((n) => n > 0, "Enter the amount."),
  account: z.string({ error: "Pick the account." }).min(1, "Pick the account."),
});

export const accountFormSchema = z
  .object({
    name: name("Give the account a name"),
    opening: amountTextOrBlank("Enter the opening balance as a number, or leave it blank for zero."),
    /** The balance correction; blank keeps the balance. */
    actual: amountTextOrBlank("Enter the balance as a number, or leave it blank to keep the one you have."),
    isInvestment: z.boolean(),
    worth: z.string(),
    invested: z.string(),
  })
  .superRefine((a, ctx) => {
    if (!a.isInvestment) return;
    if (Number.isNaN(parseMoney(a.worth, { blank: 0 }))) ctx.addIssue({ code: "custom", path: ["worth"], message: "Enter amounts as numbers, or leave them blank." });
    if (Number.isNaN(parseMoney(a.invested, { blank: 0 }))) ctx.addIssue({ code: "custom", path: ["invested"], message: "Enter amounts as numbers, or leave them blank." });
  });

/** Every problem a schema finds, by its first path segment (the field's name). */
export const fieldProblems = (schema: z.ZodType, values: unknown): Record<string, string> => {
  const parsed = schema.safeParse(values);
  if (parsed.success) return {};
  const out: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? "");
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
};

/** The first field, in screen order, that failed its check, and its message: what a failed Save
 *  scrolls to and announces, since at large text the field can sit below the screen (gaps row 351). */
export const firstFormError = <K extends string>(
  order: readonly K[],
  errors: Partial<Record<string, { message?: string } | undefined>>,
): { name: K; message: string } | null => {
  for (const name of order) {
    const message = errors[name]?.message;
    if (message) return { name, message };
  }
  return null;
};

/** Where a form's scroll goes to show a field after a failed Save: the whole field when it fits
 *  its window, else the bottom of its message at the window's bottom, so the message always shows.
 *  `messageBottom` is where the message ends inside the field, for a field with more under it (the
 *  title's suggestion chips); without it the message is the field's last line (gaps rows 369, 370). */
export const errorScrollY = (field: { y: number; height: number; messageBottom?: number }, window: number): number =>
  Math.max(0, field.y + (field.height <= window ? field.height : field.messageBottom ?? field.height) - window);
