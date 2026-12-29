import { useEffect, useId, useRef } from "react";

/**
 * The id one field and its own KeyboardDoneBar share. Each field needs its own: a bar
 * attaches to a field only when the bar mounts, so one bar can't serve many fields.
 */
export const useKeyboardDoneId = (): string => `sns-keyboard-done-${useId()}`;

type Frames = { request: (cb: () => void) => number; cancel: (id: number) => void };

const screenFrames: Frames = {
  request: (cb) => requestAnimationFrame(cb),
  cancel: (id) => cancelAnimationFrame(id),
};

/** Calls `focus` on the next frame; the returned function cancels it if it hasn't run. */
export const focusNextFrame = (focus: () => void, frames: Frames = screenFrames): (() => void) => {
  const id = frames.request(focus);
  return () => frames.cancel(id);
};

/**
 * What to use instead of `autoFocus` on a field with a Done bar. Native autoFocus makes
 * the field first responder as it reaches the window, before its bar (mounted after it)
 * attaches, and the attaching never reloads the keyboard, so the bar often doesn't show.
 * Focusing a frame later, once both are mounted, shows it.
 *
 * Focuses whenever `enabled` turns true, so a field that mounts behind a flag passes that
 * flag. Put the returned ref on the field.
 */
export const useFocusAfterDoneBar = <T,>(enabled: boolean) => {
  const ref = useRef<T>(null);
  // Typed loosely: gesture-handler types BottomSheetTextInput's instance as a component.
  useEffect(() => (enabled ? focusNextFrame(() => (ref.current as { focus?: () => void } | null)?.focus?.()) : undefined), [enabled]);
  return ref;
};
