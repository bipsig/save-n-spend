// Typed text to money. Pure (no store), so node:test can import it.

// Whole rupees: plain, Indian-grouped (1,50,000) or Western-grouped (150,000). Then up to two
// decimals; a bare trailing dot is a keypad half-way through "12.5".
const AMOUNT = /^(\d+|\d{1,2}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+)?(?:\.(\d{0,2}))?$/;
// shortcut: a comma keyboard's decimal is read only as "12,5" / "12,50"; "1.234,50" stays NaN.
const COMMA_DECIMAL = /^(\d+),(\d{1,2})$/;

/** Typed rupees to whole paise: "₹ 1,50,000.50" is 15000050. NaN for a blank field and for
 *  anything that isn't one amount ("1.2.3", "99.999", "1,2,3", "-5"), so a typo never saves
 *  as a different figure. */
export const parseMoney = (text: string): number => {
  const t = text.replace(/[₹\s]/g, "");
  const m = AMOUNT.exec(t) ?? COMMA_DECIMAL.exec(t);
  if (!m || (!m[1] && !m[2])) return NaN;
  const paise = Number((m[1] ?? "0").replace(/,/g, "")) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(paise) ? paise : NaN;
};
