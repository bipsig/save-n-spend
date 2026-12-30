// The frame a Snack n Sweat PDF uses (Save n Spend's lib/pdfShell.ts, its own code): letterhead,
// figure cards, section headings, tables and the footer, on paper colours rather than the app's
// dark theme, since it is printed. Pure, so it's tested under node.

/** Paper colours: warm ink and the coral of the brand, as mockups-m3/export-pdf.html. */
export const PDF_COLORS = {
  ink: '#1d1712',
  muted: '#6f625a',
  // 4.6:1 on white. Lighter greys read as pale on paper.
  faint: '#80736b',
  rule: '#eadfd6',
  ruleSoft: '#f4ede8',
  coral: '#F0603C',
  orange: '#FF8A5B',
  dot: '#7a6a60',
} as const

/** Page margins in points (A4 is 595 × 842), passed to expo-print. */
export const PDF_MARGINS = { left: 28, right: 28, top: 30, bottom: 30 } as const

/** Every string from the account (a name, what was eaten) goes through this before the HTML. */
export const htmlEscape = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))

/** One figure card. `value` and `sub` are plain text, escaped here. */
export const figureCard = (label: string, value: string, sub = ''): string =>
  `<div class="card"><div class="k">${htmlEscape(label)}</div><div class="v">${htmlEscape(value)}</div>${sub ? `<div class="sub">${htmlEscape(sub)}</div>` : ''}</div>`

export const figureRow = (cards: string[]): string => `<div class="cards">${cards.join('')}</div>`

/** A table: the first column left, the rest right-aligned figures. Cells are plain text. */
export const table = (head: string[], rows: string[][]): string =>
  `<table><thead><tr>${head.map((h, i) => `<th${i ? ' class="n"' : ''}>${htmlEscape(h)}</th>`).join('')}</tr></thead><tbody>${
    rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="n"' : ''}>${htmlEscape(c)}</td>`).join('')}</tr>`).join('')
  }</tbody></table>`

const CSS = `
  * { box-sizing: border-box; }
  /* WebKit's print lightens text it finds too close to white unless told to keep the colours:
     the estimate lines came out near-white on the phone's PDF. */
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: -apple-system, "Helvetica Neue", Helvetica, sans-serif; color: ${PDF_COLORS.ink}; margin: 0; font-size: 12px; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid ${PDF_COLORS.ink}; padding-bottom: 10px; }
  .brand { font-size: 22px; font-weight: 800; letter-spacing: -0.3px; }
  .range { font-size: 10px; color: ${PDF_COLORS.muted}; text-transform: uppercase; letter-spacing: 1px; text-align: right; line-height: 1.4; }
  h3 { font-size: 11px; text-transform: uppercase; letter-spacing: 1.2px; color: ${PDF_COLORS.muted}; margin: 22px 0 8px; }
  h4 { font-size: 12px; margin: 14px 0 4px; }
  .cards { display: flex; flex-wrap: wrap; gap: 10px; }
  .card { flex: 1 1 30%; border: 1px solid ${PDF_COLORS.rule}; border-radius: 8px; padding: 10px 12px; }
  .card .k { font-size: 9px; color: ${PDF_COLORS.muted}; text-transform: uppercase; letter-spacing: 1px; }
  .card .v { font-size: 17px; font-weight: 700; margin-top: 3px; }
  .card .sub { font-size: 9px; color: ${PDF_COLORS.faint}; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  th { text-align: left; color: ${PDF_COLORS.muted}; font-size: 9px; text-transform: uppercase; letter-spacing: 1px; padding: 6px; border-bottom: 1px solid ${PDF_COLORS.rule}; }
  td { padding: 6px; border-bottom: 1px solid ${PDF_COLORS.ruleSoft}; }
  .n { text-align: right; white-space: nowrap; }
  .meal { display: flex; justify-content: space-between; gap: 12px; padding: 4px 0; border-bottom: 1px solid ${PDF_COLORS.ruleSoft}; page-break-inside: avoid; }
  .meal .what { color: ${PDF_COLORS.muted}; }
  .chart { margin-top: 4px; }
  .note { font-size: 9px; color: ${PDF_COLORS.faint}; text-align: right; }
  .foot { margin-top: 18px; font-size: 9px; color: ${PDF_COLORS.faint}; text-align: center; line-height: 1.5; }`

type Doc = {
  /** Top right: the span covered, then a second line (the account's name). Plain text. */
  rangeLabel: string
  meta?: string
  /** Trusted markup built from the helpers above. */
  body: string
  /** Plain text lines under everything. */
  footer: string[]
}

export const pdfDocument = ({ rangeLabel, meta, body, footer }: Doc): string =>
  `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><style>${CSS}</style></head><body>
  <div class="head"><div class="brand">Snack n Sweat · Report</div><div class="range">${htmlEscape(rangeLabel)}${meta ? `<br/>${htmlEscape(meta)}` : ''}</div></div>
  ${body}
  <div class="foot">${footer.map(htmlEscape).join('<br/>')}</div>
</body></html>`
