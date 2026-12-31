// The single source of truth for "who is logged in".
// Holds the tokens (mirrored into SecureStore) and the user, plus the three
// lifecycle actions. Kept free of any `api` import so there's no import cycle
// (api.ts imports THIS to read the tokens / sign out on 401).
import { create } from 'zustand';
import type { IUser } from '@save-n-spend/types';
import * as secure from '@/lib/secure';
import * as offlineCache from '@/lib/offlineCache';
import { tokenOwner } from '@/lib/cacheOwner';
import { clearFeedbackFor } from '@/store/feedback';

// loading = still checking SecureStore on boot; authed = token verified via /me;
// guest = no token (or signed out) → show the auth screens.
type Status = 'loading' | 'authed' | 'guest';

interface SessionState {
  status: Status;
  token: string | null;
  /** Renews `token` when it runs out (gaps row 249). Null on a 7-day sign-in. */
  refreshToken: string | null;
  user: IUser | null;
  hydrate: () => Promise<void>;
  /** After a sign-in, a refresh or a password change. Without `refreshToken` the saved one stays. */
  signIn: (token: string, refreshToken?: string) => Promise<void>;
  setUser: (user: IUser) => void;
  signOut: () => Promise<void>;
}

// Moves on whenever this phone's account ends, changes or is restored, so a load started for
// one session can drop an answer that lands after it (gaps row 183).
let generation = 0;

/** Read at the start of a load; a different value when it lands means the session moved on. */
export const sessionGeneration = (): number => generation;

/** For a restore, which replaces the account's data under the same session. */
export const nextSessionGeneration = (): number => ++generation;

export const useSession = create<SessionState>((set, get) => ({
  status: 'loading',
  token: null,
  refreshToken: null,
  user: null,

  // On app start: pull any saved tokens into memory. If there is one we stay in
  // `loading` — the boot flow (P1.2) will call GET /auth/me to verify it and
  // fill `user`, then flip to `authed`. No token → straight to `guest`.
  hydrate: async () => {
    const [token, refreshToken] = await Promise.all([secure.getToken(), secure.getRefreshToken()]);
    if (!token) {
      set({ status: 'guest', token: null, refreshToken: null, user: null });
      return;
    }
    set({ token, refreshToken });
  },

  // Persist the tokens and put them in memory. After a sign-in `user` gets filled by the
  // follow-up /auth/me call via setUser.
  signIn: async (token, refreshToken) => {
    await Promise.all([secure.setToken(token), refreshToken ? secure.setRefreshToken(refreshToken) : undefined]);
    set(refreshToken ? { token, refreshToken } : { token });
  },

  setUser: (user) => {
    if (get().user?._id !== user._id) generation++;
    set({ user, status: 'authed' });
  },

  // Wipe everything and drop back to the auth screens. Idempotent — safe for the
  // 401 interceptor to call repeatedly. The saved copies are gone before the login screen
  // shows (gaps row 179); they are keyed by user anyway, so a failed clear still can't show
  // them to the next account.
  // The account's Report a problem draft goes too, on a refused refresh as much as on a tap
  // (gaps row 272); before `/auth/me` has answered, the token names whose it is.
  signOut: async () => {
    generation++;
    const owner = get().user?._id ?? tokenOwner(get().token);
    await Promise.all([secure.clearToken(), secure.clearRefreshToken()]);
    await offlineCache.clearAll();
    if (owner) await clearFeedbackFor(owner);
    set({ status: 'guest', token: null, refreshToken: null, user: null });
  },
}));
