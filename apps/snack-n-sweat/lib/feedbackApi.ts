import { useEffect } from "react";
import type { Page } from "@snack-n-sweat/types";
import type { Report } from "@/lib/api/contract";
import { useApiQuery } from "@/lib/query/useApiQuery";
import { repliesLabel } from "@/lib/feedback";
import { useFeedbackStore } from "@/store/feedback";
import { useSession } from "@/store/session";

// Save n Spend's lib/feedbackApi.ts. One page of 50: the server caps an account at 50 waiting
// reports, so a phone rarely has more. shortcut: older closed ones past 50 don't show; page it
// (Save n Spend's useApiPages) if anyone gets there.

/** The signed-in account's reports, newest first. */
export const useMyReports = () => useApiQuery<Page<Report>>("/feedback?page=1&limit=50");

export const useReport = (id: string | undefined) => useApiQuery<Report>(id ? `/feedback/${id}` : null);

/** This account's seen marks, read from the phone once it is known. */
export const useFeedbackSeen = () => {
  const userId = useSession((s) => s.user?._id ?? null);
  const hydrate = useFeedbackStore((s) => s.hydrate);
  useEffect(() => { if (userId) void hydrate(userId); }, [userId, hydrate]);
  return useFeedbackStore((s) => s.seen);
};

/** "1 reply" for the More row, from the same list My reports reads. */
export const useRepliesLabel = (): string | null => {
  const { data } = useMyReports();
  const seen = useFeedbackSeen();
  return repliesLabel(data?.items ?? [], seen);
};
