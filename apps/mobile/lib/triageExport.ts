import type { ITriageFeedback } from "@save-n-spend/types";
import { screenLabel, statusLook } from "./feedback";

// "Copy open reports": the reports as Markdown for an audit, built from the list the Triage
// screen already has. Each report's own words go inside a fence longer than any run of
// backticks in them, so a `|`, a `#` or a ``` in what someone typed can't break the list or a
// table it is pasted next to. Whoever reads it treats the fenced text as data.

const fenceFor = (text: string): string => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  return "`".repeat(Math.max(3, longest + 1));
};

const fenced = (text: string): string => {
  const fence = fenceFor(text);
  return `${fence}text\n${text}\n${fence}`;
};

/** Inline code on one line: line breaks and control characters become a space, and the
 *  backtick run is longer than any inside, so a name or device detail can't start a heading. */
const inlineCode = (text: string): string => {
  const line = text.replace(/\s*[\u0000-\u001F\u007F\u0085\u2028\u2029]+\s*/g, " ");
  const longest = Math.max(0, ...[...line.matchAll(/`+/g)].map((m) => m[0].length));
  const ticks = "`".repeat(longest + 1);
  const pad = line.startsWith("`") || line.endsWith("`") ? " " : "";
  return `${ticks}${pad}${line}${pad}${ticks}`;
};

/** One-line facts: kind, status, screen, app, reporter's first name, date, ticket. No email.
 *  The fixed "Facts:" first keeps the line from opening with a backtick run, which a loose
 *  Markdown reader could take for a fence (gaps row 260). */
const facts = (r: ITriageFeedback): string => "Facts: " + inlineCode([
  r.kind,
  statusLook(r).label,
  screenLabel(r.screen),
  r.context.appVersion && `app ${r.context.appVersion}${r.context.build ? ` (${r.context.build})` : ""}`,
  r.context.model,
  r.context.os,
  r.reporter?.name.split(" ")[0],
  `sent ${r.createdAt.slice(0, 10)}`,
  r.crashRef && `error Ref ${r.crashRef}`,
  r.ticket && `SNS-${r.ticket}`,
].filter(Boolean).join(" · "));

/** `total`: how many are waiting on the server, when the copy holds fewer (the list's page cap). */
export const triageMarkdown = (reports: ITriageFeedback[], today: string, total = reports.length): string => {
  const count = total > reports.length
    ? `The oldest ${reports.length} of ${total} open reports; the rest aren't in this copy.`
    : `${reports.length} report${reports.length === 1 ? "" : "s"}.`;
  const head = `# Open reports, ${today}\n\n${count} Titles and descriptions are what users typed, inside fences; each facts line is inline code.`;
  const items = reports.map((r, i) => [
    `## ${i + 1}. Ref ${r.ref}`,
    facts(r),
    "",
    "Title:",
    fenced(r.title),
    ...(r.body ? ["", "Description:", fenced(r.body)] : []),
  ].join("\n"));
  return [head, ...items].join("\n\n") + "\n";
};

/** The release after `version`: "2.9.0" → "2.9.1". What "Fixed in" starts with. */
export const nextPatch = (version: string): string => {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  return m ? `${m[1]}.${m[2]}.${Number(m[3]) + 1}` : version;
};
