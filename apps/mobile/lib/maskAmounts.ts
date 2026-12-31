import { MASKED_MONEY } from "@/lib/money";

// Rupee figures inside sentences the server wrote (notifications, highlights, Review, Health),
// which reach the app as finished text. Pure, so it's tested under node (maskAmounts.test.ts).
//
// A figure is an optional sign glued to "₹", then Indian- or Western-grouped digits, optional
// decimals (whole rupees before 2.8.4, exact paise after), an optional lakh/crore/thousand
// suffix, and an optional bare second number after a dash ("₹4,200–5,000"). The sign goes with
// the figure, as `formatMoney` masks "−₹450" whole. Percentages and other numbers stay.
//
// shortcut: only "₹" is recognised. User.currency is INR for every account today and nothing
// in the app changes it; if another currency is ever offered, add its symbol here.
const FIGURE = /(^|[^A-Za-z0-9])([+\-−]?₹\s?\d+(?:,\d+)*(?:\.\d+)?(?:(?:Cr|[LKk])\b|\s(?:lakhs?|crores?)\b)?(?:[–-]\d+(?:,\d+)*(?:\.\d+)?)?)/g;

export type SentencePart = { text: string; amount: boolean };

/** The sentence cut into runs of words and figures, in order. Joining every `text` gives the
 *  sentence back unchanged. */
export const splitAmounts = (sentence: string): SentencePart[] => {
  const parts: SentencePart[] = [];
  const figure = new RegExp(FIGURE);
  let from = 0;
  let match: RegExpExecArray | null;
  while ((match = figure.exec(sentence))) {
    const start = match.index + match[1].length;
    if (start > from) parts.push({ text: sentence.slice(from, start), amount: false });
    parts.push({ text: match[2], amount: true });
    from = start + match[2].length;
  }
  if (from < sentence.length) parts.push({ text: sentence.slice(from), amount: false });
  return parts;
};

/** What VoiceOver reads in place of a hidden figure. */
export const AMOUNT_HIDDEN = "amount hidden";

/** The sentence with every rupee figure replaced, "₹ ••••" unless told otherwise. */
export const maskAmounts = (sentence: string, replacement: string = MASKED_MONEY): string =>
  splitAmounts(sentence).map((p) => (p.amount ? replacement : p.text)).join("");

/** A server sentence as VoiceOver reads it while masked: each figure is "a hidden amount", its
 *  sign a word, and an "a"/"an" already before it is dropped, so "against a ₹5,000 limit" reads
 *  "against a hidden amount limit" (gaps row 201). */
export const maskedSentenceLabel = (sentence: string): string => {
  const parts = splitAmounts(sentence);
  return parts.map((p, i) => {
    if (!p.amount) return parts[i + 1]?.amount ? p.text.replace(/(^|\s)an?\s$/i, "$1") : p.text;
    const sign = p.text[0] === "+" ? "plus " : p.text[0] === "-" || p.text[0] === "−" ? "minus " : "";
    return `${sign}a hidden amount`;
  }).join("");
};

const MASKED_FIGURE = new RegExp(`([+\\-−]?)${MASKED_MONEY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(" ", "[ \\u00A0]")}`, "g");

/**
 * A label as VoiceOver should say it (gaps row 181): each masked figure the app built with
 * `formatMoney` ("₹ ••••", "−₹ ••••") becomes "amount hidden", its sign kept as a word, the
 * way `Money` and server sentences already read. AppText, PressableScale and Card pass every
 * label through this, so a screen can't forget it.
 */
export const spoken = (label: string): string =>
  label.includes("••••")
    ? label
      .replace(MASKED_FIGURE, (_m, sign: string) => `${sign === "+" ? "plus " : sign ? "minus " : ""}${AMOUNT_HIDDEN}`)
      // After "a" or "an" the figure reads "a hidden amount", never "a amount hidden" (gaps row 201).
      .replace(/\b([Aa])n? ((?:plus |minus )?)amount hidden/g, (_m, a: string, sign: string) => `${a} ${sign}hidden amount`)
    : label;
