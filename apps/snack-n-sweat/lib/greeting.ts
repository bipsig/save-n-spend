import { useEffect, useState } from "react";
import { AppState } from "react-native";

// The line above the name in AppHeader, from the calendar only. Save n Spend's version, less
// its festival and month-end lines. A date-derived seed picks the variant, so a re-render on
// peek doesn't flicker it.
export type GreetingSlot = "morning" | "afternoon" | "evening" | "night";

/** Which part of the day it is, on the device clock. */
export const slotFor = (hour: number): GreetingSlot => {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
};

const daySeed = (date: Date): number =>
  date.getFullYear() * 372 + date.getMonth() * 31 + date.getDate();

const pick = (options: string[], seed: number): string =>
  options[seed % options.length] ?? options[0]!;

// Kept under about seventeen characters: AppHeader draws it at 18/800 beside the avatar.
const TIME_LINES: Record<GreetingSlot, string[]> = {
  morning: ["Good morning", "Rise and shine", "A fresh day"],
  afternoon: ["Good afternoon", "Halfway through", "Midday already"],
  evening: ["Good evening", "Winding down", "How was the day?"],
  night: ["Still up?", "Quiet hours"],
};

const WEEKDAY_LINES: Record<number, string[]> = {
  0: ["Happy Sunday", "Slow Sunday"],
  1: ["A new week", "Monday reset"],
  5: ["Friday at last"],
  6: ["Happy Saturday", "Weekend's here"],
};

/** Pure and takes `now`, so it can be checked at any date. */
export const greetingFor = (now: Date = new Date()): string => {
  const candidates = [...TIME_LINES[slotFor(now.getHours())], ...(WEEKDAY_LINES[now.getDay()] ?? [])];
  return pick(candidates, daySeed(now));
};

const SLOT_STARTS = [5, 12, 17, 21];

/** Until the greeting could next say something different (midnight included: the seed changes). */
export const msUntilNextSlot = (now: Date = new Date()): number => {
  const next = new Date(now);
  next.setHours(SLOT_STARTS.find((h) => h > now.getHours()) ?? 24, 0, 0, 0);
  return next.getTime() - now.getTime();
};

/** The greeting, re-derived when the slot ends and when the app comes back to the foreground. */
export const useGreeting = (): string => {
  const [line, setLine] = useState(() => greetingFor());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      setLine(greetingFor());
      timer = setTimeout(refresh, msUntilNextSlot());
    };
    timer = setTimeout(refresh, msUntilNextSlot());
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      clearTimeout(timer);
      refresh();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);

  return line;
};
