import type { ITriageFeedback, TriageFilter, TriageList, TriageUpdateBody } from "@save-n-spend/types";
import { get, patch, post } from "@/lib/api";
import { useApiQuery } from "@/lib/query/useApiQuery";

export const useTriageList = (filter: TriageFilter) =>
  useApiQuery<TriageList>(`/triage/feedback?status=${filter}&limit=100`, { errorMessage: "Couldn't load the reports" });

export const useTriageReport = (id: string | undefined) =>
  useApiQuery<ITriageFeedback>(id ? `/triage/feedback/${id}` : null, { errorMessage: "Couldn't load the report" });

/** Every waiting report, fresh from the server, for "Copy open reports". */
export const fetchOpenReports = async (): Promise<ITriageFeedback[]> =>
  (await get<TriageList>("/triage/feedback?status=open&limit=100", { cache: false })).items;

export const saveTriage = (id: string, body: TriageUpdateBody) => patch<ITriageFeedback>(`/triage/feedback/${id}`, body);

export const markFixed = (ids: string[], fixedIn: string) =>
  post<{ updated: number; skipped: number }>("/triage/feedback/fixed", { ids, fixedIn });
