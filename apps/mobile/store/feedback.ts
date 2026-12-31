// Report a problem, on the phone: the form's draft (so leaving the screen, closing the app or
// losing signal loses nothing) and which reports' changes this account has opened (My reports'
// dot and the More row's "1 reply"). One file per account, in the same documentDirectory JSON
// style as store/requestLog: SecureStore drops writes over 2 KB, and a long description is more.
import { create } from "zustand";
import * as FileSystem from "expo-file-system/legacy";
import type { FeedbackKind, FeedbackScreen } from "@save-n-spend/types";
import type { ContextKey, SeenMap } from "@/lib/feedback";

export type FeedbackDraft = {
  kind: FeedbackKind;
  title: string;
  body: string;
  screen: FeedbackScreen | null;
  unticked: ContextKey[];
  followsUp: string | null;
  crashRef: string | null;
  /** The Idempotency-Key for this draft and the body it was last sent with (lib/feedback draftKey). */
  key: string | null;
  signature: string | null;
};

/** `plain`: the form opened from a menu. `linked`: opened for a crash Ref or "Add more to this".
 *  Two slots, so a prefilled open never replaces text typed in a plain one. */
export type DraftSlot = "plain" | "linked";

/** Whether a saved linked draft is for the error or report this open is for. */
export const sameLink = (d: FeedbackDraft, p: { crashRef?: string; followsUp?: string }): boolean =>
  d.crashRef === (p.crashRef ?? null) && d.followsUp === (p.followsUp ?? null);

/** Which link a prefilled draft belongs to: its crash Ref and the report it follows up. */
export const linkKey = (p: { crashRef?: string | null; followsUp?: string | null }): string =>
  `${p.crashRef ?? ""}|${p.followsUp ?? ""}`;

/** Linked drafts kept, newest last: one per crash or report, so a second prefilled open never
 *  replaces an unsent one (gaps row 260 F2). */
const LINKED_KEPT = 5;

type Linked = Record<string, FeedbackDraft>;
type Saved = { draft: FeedbackDraft | null; linked: Linked; seen: SeenMap };

const withLinked = (linked: Linked, draft: FeedbackDraft): Linked => {
  const key = linkKey(draft);
  const rest = Object.entries(linked).filter(([k]) => k !== key);
  return Object.fromEntries([...rest, [key, draft]].slice(-LINKED_KEPT));
};

/** A file from before 2.9.x held one linked draft, not a map. */
const linkedOf = (raw: unknown): Linked => {
  if (!raw || typeof raw !== "object") return {};
  if ("kind" in raw) return { [linkKey(raw as FeedbackDraft)]: raw as FeedbackDraft };
  return raw as Linked;
};

const fileFor = (userId: string) => `${FileSystem.documentDirectory}feedback-${userId}.json`;
const WRITE_DELAY_MS = 400;

let writeTimer: ReturnType<typeof setTimeout> | null = null;
const write = (userId: string, saved: Saved, now = false) => {
  if (writeTimer) clearTimeout(writeTimer);
  const run = () => {
    writeTimer = null;
    FileSystem.writeAsStringAsync(fileFor(userId), JSON.stringify(saved)).catch(() => {
      // The draft lives on in memory for this run; nothing more to do.
    });
  };
  if (now) run();
  else writeTimer = setTimeout(run, WRITE_DELAY_MS);
};

type FeedbackState = Saved & {
  userId: string | null;
  hydrated: boolean;
  hydrate: (userId: string) => Promise<void>;
  saveDraft: (draft: FeedbackDraft, slot?: DraftSlot) => void;
  /** For the linked slot, `link` names which draft is done with. */
  clearDraft: (slot?: DraftSlot, link?: { crashRef?: string | null; followsUp?: string | null }) => void;
  markSeen: (id: string, stamp: string) => void;
};

const savedOf = ({ draft, linked, seen }: Saved): Saved => ({ draft, linked, seen });

export const useFeedbackStore = create<FeedbackState>((set, get) => ({
  userId: null,
  hydrated: false,
  draft: null,
  linked: {},
  seen: {},

  hydrate: async (userId) => {
    if (get().userId === userId && get().hydrated) return;
    let saved: Saved = { draft: null, linked: {}, seen: {} };
    try {
      const parsed = JSON.parse(await FileSystem.readAsStringAsync(fileFor(userId))) as Partial<Saved>;
      saved = { draft: parsed.draft ?? null, linked: linkedOf(parsed.linked), seen: parsed.seen ?? {} };
    }
    catch {
      // No file yet.
    }
    set({ ...saved, userId, hydrated: true });
  },

  saveDraft: (draft, slot = "plain") => {
    set(slot === "linked" ? { linked: withLinked(get().linked, draft) } : { draft });
    const { userId } = get();
    if (userId) write(userId, savedOf(get()));
  },

  clearDraft: (slot = "plain", link = {}) => {
    const gone = linkKey(link);
    set(slot === "linked" ? { linked: Object.fromEntries(Object.entries(get().linked).filter(([k]) => k !== gone)) } : { draft: null });
    const { userId } = get();
    if (userId) write(userId, savedOf(get()), true);
  },

  markSeen: (id, stamp) => {
    if (get().seen[id] === stamp) return;
    set({ seen: { ...get().seen, [id]: stamp } });
    const { userId } = get();
    if (userId) write(userId, savedOf(get()));
  },
}));

/** Sign-out: the account's draft and seen marks go with it (lib/profile logOut). */
export const clearFeedbackFor = async (userId: string): Promise<void> => {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = null;
  useFeedbackStore.setState({ userId: null, hydrated: false, draft: null, linked: {}, seen: {} });
  await FileSystem.deleteAsync(fileFor(userId), { idempotent: true }).catch(() => {});
};
