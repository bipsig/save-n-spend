// Report a problem (SNW-49), as Save n Spend's store/feedback.ts. On the phone: the form's draft
// (so leaving the screen, closing the app or losing signal loses nothing) and which reports'
// changes this account has opened (My reports' dot and the More row's "1 reply"). One file per
// account, in the same documentDirectory JSON style as store/requestLog: SecureStore drops
// writes over 2 KB, and a long description is more.
import { create } from "zustand";
import * as FileSystem from "expo-file-system/legacy";
import type { FeedbackKind, FeedbackScreen } from "@/lib/api/contract";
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

type Saved = { draft: FeedbackDraft | null; linked: FeedbackDraft | null; seen: SeenMap };

const SLOT_FIELD = { plain: "draft", linked: "linked" } as const;

const fileFor = (userId: string) => `${FileSystem.documentDirectory}snw-feedback-${userId}.json`;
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
  clearDraft: (slot?: DraftSlot) => void;
  markSeen: (id: string, stamp: string) => void;
};

const savedOf = ({ draft, linked, seen }: Saved): Saved => ({ draft, linked, seen });

export const useFeedbackStore = create<FeedbackState>((set, get) => ({
  userId: null,
  hydrated: false,
  draft: null,
  linked: null,
  seen: {},

  hydrate: async (userId) => {
    if (get().userId === userId && get().hydrated) return;
    let saved: Saved = { draft: null, linked: null, seen: {} };
    try {
      const parsed = JSON.parse(await FileSystem.readAsStringAsync(fileFor(userId))) as Partial<Saved>;
      saved = { draft: parsed.draft ?? null, linked: parsed.linked ?? null, seen: parsed.seen ?? {} };
    }
    catch {
      // No file yet.
    }
    set({ ...saved, userId, hydrated: true });
  },

  saveDraft: (draft, slot = "plain") => {
    set({ [SLOT_FIELD[slot]]: draft });
    const { userId } = get();
    if (userId) write(userId, savedOf(get()));
  },

  clearDraft: (slot = "plain") => {
    set({ [SLOT_FIELD[slot]]: null });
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

/** Sign-out: the account's draft and seen marks go with it (store/session signOut). */
export const clearFeedbackFor = async (userId: string): Promise<void> => {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = null;
  useFeedbackStore.setState({ userId: null, hydrated: false, draft: null, linked: null, seen: {} });
  await FileSystem.deleteAsync(fileFor(userId), { idempotent: true }).catch(() => {});
};
