import { AppText } from "@/components/ui/AppText";

// Held at 2x, as the title's message is: at AX5 "Select a category" took three lines, 111 pt.
const MAX_SCALE = 2;

/** One field's own problem, right under it (gaps row 118): xs bold danger, the same as
 *  `Input error=` and `FieldRow error=`. Renders nothing without a message. */
const FieldError = ({ message }: { message: string | null | undefined }) =>
  message ? (
    <AppText size="xs" weight="bold" color="danger" accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_SCALE}>
      {message}
    </AppText>
  ) : null;

export default FieldError;
