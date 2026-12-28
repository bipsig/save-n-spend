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

type Saved = { draft: FeedbackDraft | null; seen: SeenMap };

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
  saveDraft: (draft: FeedbackDraft) => void;
  clearDraft: () => void;
  markSeen: (id: string, stamp: string) => void;
};

export const useFeedbackStore = create<FeedbackState>((set, get) => ({
  userId: null,
  hydrated: false,
  draft: null,
  seen: {},

  hydrate: async (userId) => {
    if (get().userId === userId && get().hydrated) return;
    let saved: Saved = { draft: null, seen: {} };
    try {
      const parsed = JSON.parse(await FileSystem.readAsStringAsync(fileFor(userId))) as Partial<Saved>;
      saved = { draft: parsed.draft ?? null, seen: parsed.seen ?? {} };
    }
    catch {
      // No file yet.
    }
    set({ ...saved, userId, hydrated: true });
  },

  saveDraft: (draft) => {
    set({ draft });
    const { userId, seen } = get();
    if (userId) write(userId, { draft, seen });
  },

  clearDraft: () => {
    set({ draft: null });
    const { userId, seen } = get();
    if (userId) write(userId, { draft: null, seen }, true);
  },

  markSeen: (id, stamp) => {
    if (get().seen[id] === stamp) return;
    const seen = { ...get().seen, [id]: stamp };
    set({ seen });
    const { userId, draft } = get();
    if (userId) write(userId, { draft, seen });
  },
}));

/** Sign-out: the account's draft and seen marks go with it (lib/profile logOut). */
export const clearFeedbackFor = async (userId: string): Promise<void> => {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = null;
  useFeedbackStore.setState({ userId: null, hydrated: false, draft: null, seen: {} });
  await FileSystem.deleteAsync(fileFor(userId), { idempotent: true }).catch(() => {});
};
