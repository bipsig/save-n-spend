import type { TriageFilter, TriageList, TriageReport, TriageUpdateBody } from "@/lib/api/contract";
import { get, patch, post } from "@/lib/api/client";
import { useApiQuery } from "@/lib/query/useApiQuery";

// Save n Spend's lib/triageApi.ts. Every route answers 404 unless the account is on
// SNW_TRIAGE_USER_IDS, so these are only called behind `useSession().canTriage`.

export const useTriageList = (filter: TriageFilter, enabled = true) =>
  useApiQuery<TriageList>(enabled ? `/triage/feedback?status=${filter}&limit=100` : null);

export const useTriageReport = (id: string | undefined) =>
  useApiQuery<TriageReport>(id ? `/triage/feedback/${id}` : null);

/** The waiting reports, oldest first and fresh from the server, for "Copy open reports": at most
 *  the route's 100, with `total` saying how many are waiting in all. */
export const fetchOpenReports = async (): Promise<{ items: TriageReport[]; total: number }> => {
  const { items, total } = await get<TriageList>("/triage/feedback?status=open&limit=100", { cache: false });
  return { items, total };
};

export const saveTriage = (id: string, body: TriageUpdateBody) => patch<TriageReport>(`/triage/feedback/${id}`, body);

export const markFixed = (ids: string[], fixedIn: string) =>
  post<{ updated: number; skipped: number }>("/triage/feedback/fixed", { ids, fixedIn });
