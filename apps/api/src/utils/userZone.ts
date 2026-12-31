import { Request } from "express";
import User, { type IUser } from "../models/User";
import { DEFAULT_ZONE, normalizeZone } from "./timezone";

// The zone the request is bucketed in, read from the user document rather than a header the
// client sends. The stored preference is the single source of truth, so a month means the same
// thing on a screen, in a CSV export, and in the reminder job with no request in sight — and a
// user who lands in London still sees their Indian month, because their money didn't move.

/** The signed-in user's prefs: what `protect` already read for this request, or one primary-key
 *  read when a route runs without it. */
export const userPrefs = async (req: Request): Promise<Partial<IUser["prefs"]>> => {
  if (req.prefs) return req.prefs;
  if (!req.user?.userId) return {};
  const user = await User.findById(req.user.userId).select("prefs").lean();
  req.prefs = user?.prefs ?? {};
  return req.prefs;
};

export const resolveZone = async (req: Request): Promise<string> => {
  if (!req.user?.userId) return DEFAULT_ZONE;
  return normalizeZone((await userPrefs(req)).timeZone);
};
