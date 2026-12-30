// GET /day as Today reads it (SNW-73, batch B): a reply of another day reads again once a day,
// and if the server still answers another day, its zone is the account's and that day shows.
// Screens that end a range on today (a nutrient's page, Progress) take `today` from here, so a
// phone whose date differs from the account's ends them on the day Today shows.
import { useEffect, useState } from 'react'
import type { DayReply } from '@snack-n-sweat/types'
import { todayIn } from '@/lib/days'
import { accountToday, isReread, replyOfToday, type Reread } from '@/lib/today'
import { useApiQuery, type ApiQuery } from './useApiQuery'

export type TodayReply = ApiQuery<DayReply> & {
  /** The reply when it is the account's today; undefined while a reply of another day reads again. */
  served: DayReply | undefined
  /** This phone's day in the account's zone. */
  phoneToday: string
  /** The account's today: the served reply's day, else this phone's. */
  today: string
}

export const useTodayReply = (timeZone: string): TodayReply => {
  const query = useApiQuery<DayReply>('/day')
  const { data: reply, fromCache, fetchedAt, refetch } = query
  const phoneToday = todayIn(timeZone)
  const [reread, setReread] = useState<Reread | null>(null)
  const served = replyOfToday(reply, phoneToday, { fromCache, readAgain: isReread(reread, phoneToday, fetchedAt) })
  const staleReply = !!reply && !served
  useEffect(() => {
    if (!staleReply || reread?.today === phoneToday) return
    setReread({ today: phoneToday, after: fetchedAt ?? 0 })
    void refetch()
  }, [staleReply, reread, phoneToday, fetchedAt, refetch])
  return { ...query, served, phoneToday, today: accountToday(served, phoneToday) }
}
