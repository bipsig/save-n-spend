import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import AppSheet from "@/components/sheets/AppSheet";
import FormatCards from "@/components/sheets/FormatCards";
import Button from "@/components/ui/Button";
import Caps from "@/components/ui/Caps";
import Icon from "@/components/ui/Icon";
import { AppText } from "@/components/ui/AppText";
import type { ExportFormat } from "@/lib/export";
import { settleExport, type ExportOutcome } from "@/lib/exportRun";
import { haptics } from "@/lib/haptics";
import { errorText } from "@/lib/apiError";
import { toast } from "@/store/toast";
import { useConnectivity } from "@/store/connectivity";
import { onlineGate } from "@/lib/onlineGate";
import { spacing } from "@/theme";
import type { ColorToken } from "@/theme";

// The one export sheet (gaps row 70): Activity's transactions, Insights and Investments each
// pass a descriptor and their own controls, and get the same opening, offline refusal, button,
// message, empty handling and toast.

/** What every export sheet is opened and closed with. */
export type ExportSheetHandle = { present: () => void; dismiss: () => void };

/** A report, as the sheet needs to know it. The first of `formats` is where every opening
 *  starts; a format not in it is shown but can't be picked. */
export type ExportDescriptor = {
  title: string;
  /** The line under the title while online. */
  blurb: string;
  formats: ExportFormat[];
};

export type { ExportOutcome };

type Message = { text: string; tone: ColorToken };

/** The run behind the button: refuses offline, says when there was nothing to export, closes
 *  and toasts on success, and keeps a failure in the sheet (lib/exportRun). */
export const useExportRun = (build: () => Promise<ExportOutcome>, close: () => void) => {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const run = async () => {
    // A stale export reads as authoritative in a way a stale screen doesn't, so it waits for a
    // connection, and every fetch it makes skips the saved copy (lib/api.ts `cache: false`).
    if (useConnectivity.getState().offline) return;
    setBusy(true);
    setMessage(null);
    const step = await settleExport(build, (err) => errorText(err, "Couldn't export. Try again."));
    setBusy(false);
    if (step.kind === "done") {
      close();
      toast.success(step.toast);
      return;
    }
    if (step.kind === "empty") haptics.warning();
    else haptics.error();
    setMessage({ text: step.text, tone: step.kind === "empty" ? "warning" : "danger" });
  };

  return { busy, message, setMessage, run, reset: () => { setBusy(false); setMessage(null); } };
};

type Props = {
  descriptor: ExportDescriptor;
  format: ExportFormat;
  onFormat: (format: ExportFormat) => void;
  /** Called on every opening, to start from the descriptor's defaults. */
  onOpen: () => void;
  build: () => Promise<ExportOutcome>;
  /** Why the button can't run yet ("Loading…", "Pick at least one section"), or null. */
  blocked?: string | null;
  /** A line above the button, such as the page count. */
  note?: string | null;
  /** Extra state behind the button's spinner (a report still loading). */
  loading?: boolean;
  scrollable?: boolean;
  /** The report's own controls, above the format. */
  children?: React.ReactNode;
  /** Shown under the format, such as what a spreadsheet holds. */
  after?: React.ReactNode;
};

const ReportExportSheet = forwardRef<ExportSheetHandle, Props>(({ descriptor, format, onFormat, onOpen, build, blocked = null, note = null, loading = false, scrollable = false, children, after }, ref) => {
  const innerRef = useRef<BottomSheetModal>(null);
  const offline = useConnectivity((s) => s.offline);
  const { busy, message, run, reset } = useExportRun(build, () => innerRef.current?.dismiss());

  useImperativeHandle(ref, () => ({
    present: () => {
      reset();
      onOpen();
      innerRef.current?.present();
    },
    dismiss: () => innerRef.current?.dismiss(),
  }));

  // Offline the button keeps saying what it does, with the gate's hint under it (gaps row 203).
  const gate = onlineGate(offline, `Export ${format.toUpperCase()}`);
  const stop = !gate.allowed || !!blocked;
  const label = blocked ?? (busy ? "Preparing…" : gate.label);
  const icon = gate.icon ?? (stop || busy ? undefined : "download");
  const unavailable = (["csv", "pdf"] as ExportFormat[]).filter((f) => !descriptor.formats.includes(f));

  return (
    <AppSheet
      ref={innerRef}
      scrollable={scrollable}
      onDismiss={reset}
      footer={
        <View style={styles.footer}>
          {!stop && note && <AppText size="xs" color="inkDim" style={styles.center}>{note}</AppText>}
          {message && <AppText size="sm" color={message.tone} style={styles.center}>{message.text}</AppText>}
          <Button label={label} icon={icon} hint={gate.hint} loading={busy || loading} disabled={stop} onPress={run} />
        </View>
      }
    >
      <View style={styles.identity}>
        <Icon name="download" container="square" gradient="accent" size={24} containerSize={52} />
        <View style={styles.identityText}>
          <AppText size="md" weight="black">{descriptor.title}</AppText>
          <AppText size="sm" color="inkDim">
            {offline
              ? "You're offline — a file built from what's saved could miss recent changes, so this waits for a connection."
              : descriptor.blurb}
          </AppText>
        </View>
      </View>

      {children}

      <View style={styles.section}>
        <Caps>Format</Caps>
        <FormatCards value={format} onChange={onFormat} unavailable={unavailable} />
      </View>

      {after}
    </AppSheet>
  );
});

ReportExportSheet.displayName = "ReportExportSheet";

const styles = StyleSheet.create({
  identity: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  identityText: { flex: 1, gap: 3 },
  section: { gap: spacing.sm },
  footer: { gap: spacing.sm },
  center: { textAlign: "center" },
});

export default ReportExportSheet;
