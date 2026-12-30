// The phone half of reminders (SNW-54): permission, handing the week's plan to iOS, and the tap.
// lib/reminders.ts decides what to plan; this file only talks to expo-notifications. Never
// throws: a reminder that fails to schedule must not break a save or a launch.
import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import * as Notifications from 'expo-notifications'
import { router } from 'expo-router'
import type { DayReply } from '@snack-n-sweat/types'
import { withoutCover } from '@/components/shell/AppLockGate'
import { get } from '@/lib/api/client'
import { REMINDER_KEYS, REMINDER_ROUTE, planReminders, reminderKeyOf, type ReminderKey } from '@/lib/reminders'
import { onWaterSettled } from '@/lib/water'
import { tapMayRoute, useAppLock } from '@/store/appLock'
import { useReminders } from '@/store/reminders'
import { useSession } from '@/store/session'

// A reminder that comes while the app is open still shows: it names a meal or water, nothing more.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
})

export type Permission = 'granted' | 'denied' | 'undetermined'

const permissionOf = (r: Notifications.NotificationPermissionsStatus): Permission =>
  r.granted ? 'granted' : r.canAskAgain ? 'undetermined' : 'denied'

export const readPermission = async (): Promise<Permission> => {
  try {
    return permissionOf(await Notifications.getPermissionsAsync())
  }
  catch {
    return 'denied'
  }
}

/** iOS shows its dialog once; after a no it answers no without asking. */
export const askPermission = async (): Promise<Permission> => {
  try {
    return permissionOf(await withoutCover(() => Notifications.requestPermissionsAsync()))
  }
  catch {
    return 'denied'
  }
}

/** Bumped by sign-out, so a plan still running for the account that left is dropped. */
let epoch = 0

const planOnce = async (): Promise<void> => {
  const started = epoch
  const { prefs } = useReminders.getState()
  const { tokens, user } = useSession.getState()
  if (!tokens || !user) return
  if (!REMINDER_KEYS.some((k) => prefs[k])) {
    await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {})
    return
  }
  if ((await readPermission()) !== 'granted') return
  // Today's meals, latest weight and water decide what is skipped. Offline, the client answers
  // from its saved copy; with none, nothing counts as logged or reached yet.
  let loggedToday: DayReply['meals'][number]['slot'][] = []
  let lastWeightDay: string | null = null
  let waterToday = 0
  let waterGoal: number | null = null
  try {
    const day = await get<DayReply>('/day')
    loggedToday = day.meals.map((m) => m.slot)
    lastWeightDay = day.weight.day
    waterToday = day.water.glasses
    waterGoal = day.water.goal
  }
  catch {
    // Planned without them: a reminder too many beats none.
  }
  const plan = planReminders({ now: new Date(), zone: user.timeZone, prefs, loggedToday, lastWeightDay, waterToday, waterGoal })
  if (started !== epoch) return
  const keep = new Set(plan.map((p) => p.id))
  try {
    for (const queued of await Notifications.getAllScheduledNotificationsAsync()) {
      if (!keep.has(queued.identifier)) await Notifications.cancelScheduledNotificationAsync(queued.identifier).catch(() => {})
    }
  }
  catch {
    await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {})
  }
  for (const p of plan) {
    if (started !== epoch) return
    await Notifications.scheduleNotificationAsync({
      identifier: p.id,
      content: { body: p.body, data: { reminder: p.key } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: p.at },
    }).catch(() => {})
  }
}

let running: Promise<void> | null = null
let again = false

/** Re-plans the week. Single-flight: a call while one runs gets one more run after it. */
export const replanReminders = (): Promise<void> => {
  again = true
  running ??= (async () => {
    while (again) {
      again = false
      await planOnce().catch(() => {})
    }
    running = null
  })()
  return running
}

/** Drops everything queued, for sign-out and Delete account. */
export const clearReminders = async (): Promise<void> => {
  epoch += 1
  again = false
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {})
}

/** How many are queued, for Diagnostics. */
export const scheduledCount = async (): Promise<number | null> => {
  try {
    return (await Notifications.getAllScheduledNotificationsAsync()).length
  }
  catch {
    return null
  }
}

// Signing out by any route (More, Delete account, a refused refresh) clears the queue; a new
// time zone moves every reminder.
useSession.subscribe((s, prev) => {
  if (prev.tokens && !s.tokens) void clearReminders()
  else if (s.user && prev.user && s.user.timeZone !== prev.user.timeZone) void replanReminders()
})
useReminders.subscribe((s, prev) => {
  if (s.prefs !== prev.prefs && s.hydrated) void replanReminders()
})
onWaterSettled(() => void replanReminders())

/** A tap waiting for the lock and the notice to be out of the way. */
const pendingTap = { key: null as ReminderKey | null }
const handled = new Set<string>()

const take = (response: Notifications.NotificationResponse | null): ReminderKey | null => {
  if (!response) return null
  const id = response.notification.request.identifier
  if (handled.has(id)) return null
  handled.add(id)
  return reminderKeyOf(response.notification.request.content.data)
}

/**
 * Mounted in the signed-in layout: plans on launch and on every return to the app, and opens
 * Add a meal (or Add weight, or Today for water) for a tapped reminder once the lock is gone.
 */
export const useReminderBridge = (): void => {
  const locked = useAppLock((s) => s.locked)
  const consentCurrent = useSession((s) => s.consentCurrent)
  const authed = useSession((s) => s.status === 'authed')
  const hydrated = useReminders((s) => s.hydrated)
  const [tap, setTap] = useState<ReminderKey | null>(pendingTap.key)

  useEffect(() => {
    if (hydrated) void replanReminders()
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') void replanReminders()
    })
    const tapped = Notifications.addNotificationResponseReceivedListener((response) => {
      const key = take(response)
      if (key) setTap((pendingTap.key = key))
    })
    // A tap that launched the app was answered before this listener existed.
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      const key = take(response)
      if (key) setTap((pendingTap.key = key))
    }).catch(() => {})
    return () => {
      foreground.remove()
      tapped.remove()
    }
  }, [hydrated])

  useEffect(() => {
    // Waits while the lock is up or may be about to go up (store/appLock), so a tap that brings
    // the app back can never open a screen under the lock.
    if (!tap || !tapMayRoute({ locked, signedIn: authed, consentCurrent })) return
    pendingTap.key = null
    setTap(null)
    router.push(REMINDER_ROUTE[tap] as never)
  }, [tap, authed, locked, consentCurrent])
}
