// Typed text to money. Pure (no store), so node:test can import it.
import { z } from "zod/v4";

// Whole rupees: plain, Indian-grouped (1,50,000) or Western-grouped (150,000). Then up to two
// decimals; a bare trailing dot is a keypad half-way through "12.5".
const AMOUNT = /^(\d+|\d{1,2}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+)?(?:\.(\d{0,2}))?$/;
// shortcut: a comma keyboard's decimal is read only as "12,5" / "12,50"; "1.234,50" stays NaN.
const COMMA_DECIMAL = /^(\d+),(\d{1,2})$/;

/** Typed rupees to whole paise: "₹ 1,50,000.50" is 15000050. NaN for anything that isn't one
 *  amount ("1.2.3", "99.999", "1,2,3", "-5"), so a typo never saves as a different figure.
 *  A blank field is NaN too, unless `blank` says what it counts as (rows where blank means 0). */
export const parseMoney = (text: string, { blank = NaN }: { blank?: number } = {}): number => {
  const t = text.replace(/[₹\s]/g, "");
  if (t === "") return blank;
  const m = AMOUNT.exec(t) ?? COMMA_DECIMAL.exec(t);
  if (!m || (!m[1] && !m[2])) return NaN;
  const paise = Number((m[1] ?? "0").replace(/,/g, "")) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(paise) ? paise : NaN;
};

type AmountTextRules = {
  /** What the field shows when the text isn't an amount, or is under `min`. */
  message: string;
  /** Fewest paise allowed: 1 by default, so 0 is refused. */
  min?: number;
  /** Most paise allowed, with its own message ("Only ₹500 left"). */
  max?: { paise: number; message: string };
  /** What a blank field counts as; by default a blank is refused like a typo. */
  blank?: number;
};

/** The zod schema for an amount field's typed text. It only validates: the form keeps the
 *  text as typed, and the save reads the paise with `parseMoney`. One problem per field:
 *  `message` when the text isn't an amount or is under `min`, else `max.message` when over. */
export const amountTextSchema = ({ message, min = 1, max, blank }: AmountTextRules) =>
  z.string().superRefine((text, ctx) => {
    const paise = parseMoney(text, { blank });
    if (Number.isNaN(paise) || paise < min) ctx.addIssue({ code: "custom", message });
    else if (max && paise > max.paise) ctx.addIssue({ code: "custom", message: max.message });
  });
