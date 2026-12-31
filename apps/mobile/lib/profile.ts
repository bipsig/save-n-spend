import type { ChangePasswordReply, IUser, IUserPrefs, INotificationPrefs, RefreshBody } from "@save-n-spend/types";
import { del, getFetched, patch, post } from "@/lib/api";
import { deviceZone } from "@/lib/zone";
import { useSession } from "@/store/session";
import { usePendingDeletes } from "@/store/pendingDeletes";
import { detachPush } from "@/lib/push";
import { clearPerUser } from "@/lib/perUser";

// The account-level half of Settings. Every write returns the whole updated user,
// which goes straight back into the session store — so a preference changed here
// is immediately visible to `useDefaultAccount()` and anything else reading
// `session.user`, without a refetch.

type ProfilePatch = { name?: string };

// Only the leaves Settings can change. `defaultAccount` is nullable because
// "no default" is a real state; the server validates that the id is the user's.
type PrefsPatch = {
  defaultAccount?: string | null;
  timeZone?: string;
  notifications?: Partial<INotificationPrefs>;
};

const applyUser = (user: IUser): IUser => {
  useSession.getState().setUser(user);
  return user;
};

export const updateProfile = async (body: ProfilePatch): Promise<IUser> =>
  applyUser(await patch<IUser>("/users/me", body));

/** `user` with `prefs` laid over its preferences, notification switches merged one by one. */
export const withPrefs = (user: IUser, prefs: PrefsPatch): IUser => ({
  ...user,
  prefs: {
    ...user.prefs,
    ...prefs,
    notifications: { ...user.prefs?.notifications, ...prefs.notifications },
  } as IUserPrefs,
});

/** The values `prefs` is about to replace, so a refused save can put back only those and not
 *  undo another switch flipped meanwhile. */
const previousOf = (user: IUser, prefs: PrefsPatch): PrefsPatch => {
  const back: PrefsPatch = {};
  if ("defaultAccount" in prefs) back.defaultAccount = (user.prefs?.defaultAccount as string | null | undefined) ?? null;
  if ("timeZone" in prefs) back.timeZone = user.prefs?.timeZone;
  if (prefs.notifications) {
    const before = user.prefs?.notifications as Partial<INotificationPrefs> | undefined;
    back.notifications = Object.fromEntries(Object.keys(prefs.notifications).map((k) => [k, before?.[k as keyof INotificationPrefs]]));
  }
  return back;
};

/** Shown at once, so a switch flips under the finger even while a cold server wakes; put back
 *  if the server refuses or never answers (gaps row 109). */
export const updatePrefs = async (prefs: PrefsPatch): Promise<IUser> => {
  const before = useSession.getState().user;
  if (before) useSession.getState().setUser(withPrefs(before, prefs));
  try {
    return applyUser(await patch<IUser>("/users/me", { prefs }));
  }
  catch (err) {
    const now = useSession.getState().user;
    if (before && now && now._id === before._id) useSession.getState().setUser(withPrefs(now, previousOf(before, prefs)));
    throw err;
  }
};

/** How old the account read may get before coming back to the app reads it again. */
export const USER_STALE_MS = 60_000;
let userReadAt = 0;

/**
 * Reads the account again on coming back to the app, so a zone or a name changed on another
 * phone reaches this one without a relaunch (gaps row 295). A saved copy is ignored: it can be
 * older than what this phone just saved.
 */
export const refreshUserIfStale = async (now: number = Date.now()): Promise<void> => {
  const before = useSession.getState().user;
  if (!before || now - userReadAt < USER_STALE_MS) return;
  userReadAt = now;
  try {
    const { data: me, fromCache } = await getFetched<IUser>("/auth/me");
    if (!fromCache && useSession.getState().user?._id === before._id) useSession.getState().setUser(me);
  }
  catch {
    // Offline or refused: the session keeps what it has, and a refusal already signed out.
  }
};

// Since 2.8.6 a password change ends every other login and answers with a fresh token for
// this phone, kept like a sign-in's; its refresh token stays. An older API answers null; the
// current token stays.
export const changePassword = async (currentPassword: string, newPassword: string): Promise<void> => {
  const data = await post<ChangePasswordReply | null>("/auth/change-password", { currentPassword, newPassword });
  if (data?.accessToken) await useSession.getState().signIn(data.accessToken);
};

/**
 * The one way out (gaps row 105), for More, Settings and account deletion, in this order while
 * the token still works: send any delete still in its undo window (a confirmed delete must not
 * quietly come back), detach push (a token left on the account keeps pushing this user's
 * reminders to whoever signs in next), deactivate when deleting, then sign out. A failed
 * flush or detach never blocks the sign-out; a failed deactivation does, so the sheet says so.
 *
 * Deleting deactivates rather than erases: signing in again with the same credentials
 * restores everything (see `userController.deleteMe` on the API).
 */
export const logOut = async ({ deleteAccount = false }: { deleteAccount?: boolean } = {}): Promise<void> => {
  await usePendingDeletes.getState().flushAll().catch(() => {});
  await detachPush().catch(() => {});
  if (deleteAccount) await del<null>("/users/me");
  // Ends this phone's refresh session on the server; offline, it runs out by itself.
  const refreshToken = useSession.getState().refreshToken;
  if (refreshToken) {
    const body: RefreshBody = { refreshToken };
    await post("/auth/logout", body, { invalidate: false }).catch(() => {});
  }
  // What this phone kept as seen for the account (gaps row 185) goes with it.
  const userId = useSession.getState().user?._id;
  if (userId) await clearPerUser(userId).catch(() => {});
  await useSession.getState().signOut();
};

export const deleteAccount = (): Promise<void> => logOut({ deleteAccount: true });

// The prefs a screen can rely on before the user document has loaded. `timeZone`
// comes off the device rather than repeating the schema's Asia/Kolkata: for the one
// frame before the user arrives, the phone's own zone is the better guess, and it's
// also what a brand-new account is registered with.
export const FALLBACK_PREFS: IUserPrefs = {
  defaultAccount: null,
  timeZone: deviceZone(),
  notifications: {
    enabled: true,
    billReminderLead: 3,
    budgetAlerts: true,
    goalMilestones: true,
    // Mirrors the schema defaults on the server (models/User.ts): the two frequent
    // digests are opt-in, the monthly one is not. A mismatch here would show the wrong
    // switch position for the one frame before the user document lands.
    dailySummary: false,
    weeklySummary: false,
    monthlySummary: true,
    investmentReminder: false,
    investmentReminderDay: 1,
  },
};

// Up to two initials from a display name, e.g. "Sagnik Das" -> "SD". Tolerates an
// empty name (the brief frame during logout, before the gate swaps to Login).
export const initialsOf = (name?: string): string =>
  (name ?? "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";
