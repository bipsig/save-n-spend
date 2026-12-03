// What one export run ends in, the same for every report (components/sheets/ReportExportSheet,
// gaps row 70). Pure, so it's tested under node (lib/exportRun.test.ts).

/** What a report's build returns: whether a file was shared, the toast on success, and the
 *  line the sheet shows when there was nothing to export. */
export type ExportOutcome = { shared: boolean; count: number; done: string; empty: string };

export type ExportStep =
  | { kind: "done"; toast: string }
  | { kind: "empty"; text: string }
  | { kind: "failed"; text: string };

/** Runs `build` and says how the sheet ends: closed with a toast, a nudge to widen the choice,
 *  or the failure in the sheet. Never throws. */
export const settleExport = async (build: () => Promise<ExportOutcome>, failure: (err: unknown) => string): Promise<ExportStep> => {
  try {
    const res = await build();
    return res.shared ? { kind: "done", toast: res.done } : { kind: "empty", text: res.empty };
  }
  catch (err) {
    return { kind: "failed", text: failure(err) };
  }
};
