import { forwardRef, useImperativeHandle, useRef } from "react";
import { router } from "expo-router";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { IHighlight } from "@save-n-spend/types";
import AppSheet from "./AppSheet";
import SheetHeader from "./SheetHeader";
import BackButton from "@/components/shell/BackButton";
import HighlightCard from "@/components/data/HighlightCard";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/states/EmptyState";
import { highlightsEmpty } from "@/lib/highlights";

type Props = {
  highlights: IHighlight[];
  allDismissed: boolean;
  warmingUp: string | null;
  onDismiss: (key: string) => void;
};

// Insights' highlights, behind the header's ✦ button (SNS-376 option B). The same cards as
// /assistant, with the same × and the same dismissals; the history stays on /assistant.
const HighlightsSheet = forwardRef<BottomSheetModal, Props>(({ highlights, allDismissed, warmingUp, onDismiss }, ref) => {
  const innerRef = useRef<BottomSheetModal>(null);
  useImperativeHandle(ref, () => innerRef.current as BottomSheetModal);
  const dismiss = () => innerRef.current?.dismiss();

  const body = () => {
    if (warmingUp) return <EmptyState icon="clock" title="Warming up" subtitle={warmingUp} />;
    if (highlights.length === 0) return <EmptyState icon="budgetOk" {...highlightsEmpty(allDismissed)} />;
    return highlights.map((highlight) => (
      <HighlightCard key={highlight.key} highlight={highlight} onDismiss={onDismiss} onOpen={dismiss} />
    ));
  };

  return (
    <AppSheet ref={innerRef} scrollable>
      {/* Always this month, whatever period the charts behind the sheet show. */}
      <SheetHeader title="Highlights · this month" action={<BackButton variant="close" onPress={dismiss} />} />
      {body()}
      <Button
        label="History"
        variant="ghost"
        onPress={() => {
          dismiss();
          router.push("/assistant");
        }}
      />
    </AppSheet>
  );
});

HighlightsSheet.displayName = "HighlightsSheet";

export default HighlightsSheet;
