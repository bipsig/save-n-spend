import { useId } from "react";

/**
 * The id one field and its own KeyboardDoneBar share. Each field needs its own: a bar
 * attaches to a field only when the bar mounts, so one bar can't serve many fields.
 */
export const useKeyboardDoneId = (): string => `sns-keyboard-done-${useId()}`;
