import { useEffect, useState } from "react";
import type { CashFlowPayload, ExpectedIncome } from "@save-n-spend/types";
import { del, patch, post, type RequestOptions } from "@/lib/api";
import { perUser, SEEN_KEYS } from "@/lib/perUser";
import { useApiQuery } from "@/lib/query/useApiQuery";
import { formatCalendar } from "@/lib/format/date";
import { useSession } from "@/store/session";

// Today through the end of next month, day by day — see the API's cashFlowMath. With one-offs
// left out (the everyday-spending sheet's switch) the projection comes from `?oneOffs=0`.
export const useCashFlow = (oneOffs = true) => useApiQuery<CashFlowPayload>(oneOffs ? "/cash-flow" : "/cash-flow?oneOffs=0");

/** "Sat, 28 Sep" from a `YYYY-MM-DD` key, a calendar date, not a moment. */
export const dayLabel = (key: string): string => formatCalendar(key, "weekday");

const oneOffsSeen = perUser<boolean>(SEEN_KEYS.cashFlowOneOffs);

/** "Count bigger one-offs" (CF-2): on this phone, per account; on until switched off. */
export const useCountOneOffs = (): [boolean, (next: boolean) => void] => {
  const userId = useSession((s) => s.user?._id ?? null);
  const [on, setOn] = useState(true);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    void oneOffsSeen.read(userId).then((v) => { if (live && v !== null) setOn(v); });
    return () => { live = false; };
  }, [userId]);
  return [on, (next) => {
    setOn(next);
    if (userId) void oneOffsSeen.write(userId, next);
  }];
};

export type ExpectedIncomeBody = { name: string; amount: number; anchorDay: number; account: string | null; patternKey?: string };

export const expectIncome = (body: ExpectedIncomeBody, opts?: RequestOptions) =>
  post<ExpectedIncome | null>("/cash-flow/income", body, opts);

export const updateExpectedIncome = (id: string, body: Partial<Omit<ExpectedIncomeBody, "patternKey">>, opts?: RequestOptions) =>
  patch<ExpectedIncome | null>(`/cash-flow/income/${id}`, body, opts);

export const stopExpectedIncome = (id: string, opts?: RequestOptions) => del<null>(`/cash-flow/income/${id}`, opts);
