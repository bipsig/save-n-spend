import { goBackOrHome } from "@/lib/navigation";
import PressableScale from "@/components/ui/PressableScale";
import Icon from "@/components/ui/Icon";

type Props = {
  /** `close` for a modal: an ✕ in a glass circle, since a sheet that slid up has no "back". */
  variant?: "back" | "close";
  /** Defaults to `goBackOrHome`. Override where leaving needs a confirm first. */
  onPress?: () => void;
};

// Every screen that isn't a tab starts with one of these, so "back" answers a tap the same way
// everywhere: a deep squeeze (a bare glyph has no surface to shrink) and a light tick.
const BackButton = ({ variant = "back", onPress }: Props) => (
  <PressableScale
    onPress={onPress ?? goBackOrHome}
    scaleTo={0.86}
    hitSlop={8}
    accessibilityRole="button"
    accessibilityLabel={variant === "close" ? "Close" : "Go back"}
  >
    {variant === "close" ? (
      <Icon name="close" size={16} containerSize={32} container="circle" containerColor="glass" color="inkDim" />
    ) : (
      <Icon name="chevronLeft" size={28} color="ink" />
    )}
  </PressableScale>
);

export default BackButton;
