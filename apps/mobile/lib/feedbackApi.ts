import { useEffect } from "react";
import type { IFeedback } from "@save-n-spend/types";
import { useApiPages, useApiQuery } from "@/lib/query/useApiQuery";
import { repliesLabel } from "@/lib/feedback";
import { useFeedbackStore } from "@/store/feedback";
import { useSession } from "@/store/session";

/** The signed-in account's reports, newest first, 50 a page. */
export const useMyReports = () =>
  useApiPages<IFeedback>((page) => `/feedback?page=${page}&limit=50`, { errorMessage: "Couldn't load your reports" });

export const useReport = (id: string | undefined) =>
  useApiQuery<IFeedback>(id ? `/feedback/${id}` : null, { errorMessage: "Couldn't load the report" });

/** This account's seen marks, read from the phone once it is known. */
export const useFeedbackSeen = () => {
  const userId = useSession((s) => s.user?._id ?? null);
  const hydrate = useFeedbackStore((s) => s.hydrate);
  useEffect(() => { if (userId) void hydrate(userId); }, [userId, hydrate]);
  return useFeedbackStore((s) => s.seen);
};

/** "1 reply" for the More and Settings rows, from the same list My reports reads. */
export const useRepliesLabel = (): string | null => {
  const { items } = useMyReports();
  const seen = useFeedbackSeen();
  return repliesLabel(items, seen);
};
