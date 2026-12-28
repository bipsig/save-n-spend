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

/** One-line facts: kind, status, screen, app, reporter's first name, date, ticket. No email. */
const facts = (r: ITriageFeedback): string => [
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
].filter(Boolean).join(" · ");

export const triageMarkdown = (reports: ITriageFeedback[], today: string): string => {
  const head = `# Open reports, ${today}\n\n${reports.length} report${reports.length === 1 ? "" : "s"}. Titles and descriptions are what users typed, inside fences.`;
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
