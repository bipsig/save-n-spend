import { TRIPS_CATEGORY_ID, type InsightsSummary, type Notice, type TopCategory } from "@save-n-spend/types";

// The words of every local banner are the reminder job's, from one shared file
// (packages/types/src/notificationCopy.ts, gaps row 84). This module adds privacy mode, so
// each banner can be checked under node with it on and off (bannerCopy.test.ts).

export {
  billNotice,
  dailyNotice,
  flowLine,
  goalDeadlineNotice,
  goalMilestoneNotice,
  investmentNotice,
  monthlyNotice,
  owedLine,
  plural,
  recurringNotice,
  weeklyNotice,
  type BillWhen,
  type Notice,
  type TopCategory,
} from "@save-n-spend/types";

export type BannerContent = { title: string; body?: string };

/** The one way a banner's text is built, so a new kind can't forget privacy mode: iOS holds
 *  the text from scheduling until it fires, and nothing can re-mask it once handed over. */
export const compose = (notice: Notice, { masked }: { masked: boolean }): BannerContent => {
  const body = masked ? notice.privateBody : notice.body;
  return body ? { title: notice.title, body } : { title: notice.title };
};

/** A month's top slice in Insights and its biggest sub-category, as the reminder job's
 *  `topSpendCategory` reads it. A trip isn't a sub-category, so Trips has none. */
export const topOf = (slices: InsightsSummary["byCategory"]): TopCategory | null => {
  const top = slices[0];
  if (!top) return null;
  const child = top.categoryId === TRIPS_CATEGORY_ID ? undefined : top.children?.[0];
  return { name: top.name, total: top.total, mostly: child?.name ?? null };
};
