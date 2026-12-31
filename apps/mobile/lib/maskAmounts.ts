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

/** What VoiceOver reads for a hidden figure standing as a value on its own (a tile, a row). */
export const AMOUNT_HIDDEN = "hidden amount";

/** The sentence with every rupee figure replaced, "₹ ••••" unless told otherwise. */
export const maskAmounts = (sentence: string, replacement: string = MASKED_MONEY): string =>
  splitAmounts(sentence).map((p) => (p.amount ? replacement : p.text)).join("");

const signWord = (figure: string): string =>
  figure[0] === "+" ? "plus " : figure[0] === "-" || figure[0] === "−" ? "minus " : "";

/**
 * The one way a hidden figure is read (gaps row 201, ruling 31 Dec): "a hidden amount" inside a
 * sentence, "hidden amount" as a bare value ("Income: hidden amount, …"), its sign a word in
 * front, capitalised at the start of a sentence. A figure is bare when nothing but a ":", ","
 * or the start of the label comes before it and nothing but a ",", ";", "." or the end after it.
 * An "a"/"an" already before the figure is dropped, so "against a ₹5,000 limit" reads "against
 * a hidden amount limit". Figures are the parts marked `amount`; each part's text is kept.
 */
const sayHidden = (parts: SentencePart[]): string => {
  let out = "";
  parts.forEach((p, i) => {
    if (!p.amount) {
      out += p.text;
      return;
    }
    const lead = out.replace(/(^|\s)an?\s$/i, "$1");
    const head = lead.trimEnd();
    const after = parts[i + 1]?.text ?? "";
    const bare = lead === out && (head === "" || /[:,;(]$/.test(head)) && /^\s*($|[,;.)])/.test(after);
    const phrase = `${signWord(p.text)}${bare ? "" : "a "}${AMOUNT_HIDDEN}`;
    const start = head === "" || /[.!?]$/.test(head);
    out = lead + (start ? phrase[0].toUpperCase() + phrase.slice(1) : phrase);
  });
  return out;
};

/** A server sentence as VoiceOver reads it while masked: each rupee figure read as `sayHidden`
 *  says. */
export const maskedSentenceLabel = (sentence: string): string => sayHidden(splitAmounts(sentence));

const MASKED_FIGURE = new RegExp(`[+\\-−]?${MASKED_MONEY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(" ", "[ \\u00A0]")}`, "g");

/**
 * A label as VoiceOver should say it (gaps row 181): each masked figure the app built with
 * `formatMoney` ("₹ ••••", "−₹ ••••") read as `sayHidden` says, the same words as a masked
 * server sentence. AppText, PressableScale and Card pass every label through this, so a screen
 * can't forget it.
 */
export const spoken = (label: string): string => {
  if (!label.includes("••••")) return label;
  const parts: SentencePart[] = [];
  let from = 0;
  for (const m of label.matchAll(MASKED_FIGURE)) {
    if (m.index > from) parts.push({ text: label.slice(from, m.index), amount: false });
    parts.push({ text: m[0], amount: true });
    from = m.index + m[0].length;
  }
  if (from < label.length) parts.push({ text: label.slice(from), amount: false });
  return sayHidden(parts);
};
