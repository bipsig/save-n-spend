import { forwardRef, useImperativeHandle, useRef } from "react";
import { StyleSheet } from "react-native";
import { router } from "expo-router";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { IHighlight } from "@save-n-spend/types";
import AppSheet from "./AppSheet";
import SheetHeader from "./SheetHeader";
import BackButton from "@/components/shell/BackButton";
import HighlightCard from "@/components/data/HighlightCard";
import { AppText } from "@/components/ui/AppText";
import PressableScale from "@/components/ui/PressableScale";
import EmptyState from "@/components/states/EmptyState";
import { highlightsEmpty } from "@/lib/highlights";
import { spacing, touchTarget } from "@/theme";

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
      {/* A centred text link, as mockup B2. */}
      <PressableScale
        onPress={() => {
          dismiss();
          router.push("/assistant");
        }}
        scaleTo={0.9}
        style={styles.history}
        accessibilityRole="link"
        accessibilityLabel="History"
      >
        <AppText size="sm" weight="bold" color="primary">
          History ›
        </AppText>
      </PressableScale>
    </AppSheet>
  );
});

HighlightsSheet.displayName = "HighlightsSheet";

const styles = StyleSheet.create({
  history: { alignSelf: "center", minHeight: touchTarget, paddingHorizontal: spacing.md, justifyContent: "center" },
});

export default HighlightsSheet;
