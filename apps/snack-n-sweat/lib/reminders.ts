// Local reminders (SNW-54): which banners to hand iOS for the next week. Pure, so the timing is
// tested here rather than on a simulator whose clock can't be moved. Push can't reach a SideStore
// build (Save n Spend's lib/localNotifications.ts says why), so every reminder is planned on the
// phone a week ahead and trimmed when a slot is logged.
import type { DayKey, DayReply, Slot } from '@snack-n-sweat/types'
import { addDays, todayIn } from './days'

export type ReminderKey = 'breakfast' | 'lunch' | 'dinner' | 'weighIn' | 'water'
export type ReminderPrefs = Record<ReminderKey, boolean>
export type MealReminder = Exclude<ReminderKey, 'weighIn' | 'water'>

export const REMINDER_KEYS: ReminderKey[] = ['breakfast', 'lunch', 'dinner', 'weighIn', 'water']
export const MEAL_REMINDERS: MealReminder[] = ['breakfast', 'lunch', 'dinner']
export const NO_REMINDERS: ReminderPrefs = { breakfast: false, lunch: false, dinner: false, weighIn: false, water: false }

/** Hours in the account's zone (ruling Q12); the screen names the period, never the hour. */
export const MEAL_HOUR: Record<MealReminder, number> = { breakfast: 10, lunch: 15, dinner: 21 }
/** Water (SNW-71): late morning to early evening, in the account's zone. */
export const WATER_HOURS = [11, 14, 17]
/** Sunday (0), in the evening. */
export const WEIGH_IN = { weekday: 0, hour: 18 }
/** A weight added this many days before the weigh-in, or on its day, skips it. */
export const WEIGH_IN_SKIP_DAYS = 6
/** One-off triggers for this many days; a week unopened lets them run out. */
export const PLAN_DAYS = 7
/** iOS keeps only the 64 soonest notifications an app schedules. */
export const IOS_LIMIT = 64
/** 3 meals and 3 waters a day for 7 days and one weigh-in: 43, under IOS_LIMIT. Nothing else in
 *  the app schedules a notification. */
export const MAX_PLANNED = (MEAL_REMINDERS.length + WATER_HOURS.length) * PLAN_DAYS + 1

/** The only words a reminder ever carries: no dish, no figure, privacy mode on or off. */
export const REMINDER_BODY: Record<ReminderKey, string> = {
  breakfast: 'Time to log breakfast?',
  lunch: 'Time to log lunch?',
  dinner: 'Time to log dinner?',
  weighIn: "Time for this week's weigh-in?",
  water: 'Time for a glass of water?',
}

/** What the Reminders screen says about when each one comes. */
export const REMINDER_WHEN: Record<ReminderKey, string> = {
  breakfast: 'Near the end of breakfast time',
  lunch: 'Near the end of lunch time',
  dinner: 'Later in the evening',
  weighIn: 'Sunday evenings',
  water: 'Three times a day, late morning to early evening',
}

export const REMINDER_LABEL: Record<ReminderKey, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', weighIn: 'Weekly weigh-in', water: 'Water' }

/** Where a tap goes. Read back from the notification, so only these are ever followed. */
export const REMINDER_ROUTE: Record<ReminderKey, string> = {
  breakfast: '/food-entry?slot=breakfast',
  lunch: '/food-entry?slot=lunch',
  dinner: '/food-entry?slot=dinner',
  weighIn: '/add-weight',
  water: '/today',
}

export const ID_PREFIX = 'snw:reminder:'

/** A goal of 0 glasses is no goal to reach: water reminders are then never skipped. */
export const hasWaterGoal = (goal: number | null | undefined): boolean => typeof goal === 'number' && goal > 0

export type PlannedReminder = { id: string; key: ReminderKey; day: DayKey; at: Date; body: string }

/** The instant `hour`:00 falls on `day` in `zone`. Checked twice so a DST change lands right. */
export const zonedInstant = (day: DayKey, hour: number, zone: string): Date => {
  const [y, m, d] = day.split('-').map(Number)
  const wall = Date.UTC(y, m - 1, d, hour)
  const offsetAt = (instant: number): number => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).formatToParts(new Date(instant))
    const n = (type: string) => Number(parts.find((p) => p.type === type)?.value)
    return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour') % 24, n('minute'), n('second')) - instant
  }
  const first = wall - offsetAt(wall)
  return new Date(wall - offsetAt(first))
}

const weekday = (day: DayKey): number => new Date(`${day}T12:00:00Z`).getUTCDay()

export type PlanInputs = {
  now: Date
  /** The account's zone: every day and hour here is cut in it. */
  zone: string
  prefs: ReminderPrefs
  /** Slots with a meal logged today; that slot's reminder is skipped today. */
  loggedToday: Slot[]
  /** The latest weight's day, if any. */
  lastWeightDay: DayKey | null
  /** Glasses logged today, and the goal; once it is reached the rest of today's water is skipped. */
  waterToday: number
  waterGoal: number | null
}

/** What a `/day` reply tells the planner. None, or a saved copy from another day (offline on a
 *  new morning), counts as nothing logged: an earlier day's meals or glasses never skip today's. */
export const dayFacts = (day: DayReply | null, today: DayKey): Pick<PlanInputs, 'loggedToday' | 'lastWeightDay' | 'waterToday' | 'waterGoal'> =>
  day && day.date === today
    ? { loggedToday: day.meals.map((m) => m.slot), lastWeightDay: day.weight.day, waterToday: day.water.glasses, waterGoal: day.water.goal }
    : { loggedToday: [], lastWeightDay: null, waterToday: 0, waterGoal: null }

/** Every banner to schedule, soonest first; only ones still ahead of `now`. */
export const planReminders = ({ now, zone, prefs, loggedToday, lastWeightDay, waterToday, waterGoal }: PlanInputs): PlannedReminder[] => {
  const today = todayIn(zone, now)
  const out: PlannedReminder[] = []
  const add = (key: ReminderKey, day: DayKey, hour: number, id = `${ID_PREFIX}${key}:${day}`) => {
    const at = zonedInstant(day, hour, zone)
    if (at.getTime() > now.getTime()) out.push({ id, key, day, at, body: REMINDER_BODY[key] })
  }
  const waterReached = hasWaterGoal(waterGoal) && waterToday >= (waterGoal as number)
  for (let i = 0; i < PLAN_DAYS; i += 1) {
    const day = addDays(today, i)
    for (const key of MEAL_REMINDERS) {
      if (!prefs[key]) continue
      if (i === 0 && loggedToday.includes(key)) continue
      add(key, day, MEAL_HOUR[key])
    }
    if (prefs.weighIn && weekday(day) === WEIGH_IN.weekday) {
      const weighedLately = lastWeightDay !== null && lastWeightDay >= addDays(day, -WEIGH_IN_SKIP_DAYS)
      if (!weighedLately) add('weighIn', day, WEIGH_IN.hour)
    }
    if (prefs.water && !(i === 0 && waterReached)) {
      for (const hour of WATER_HOURS) add('water', day, hour, `${ID_PREFIX}water:${day}:${hour}`)
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, MAX_PLANNED)
}

/** "Off" or "3 on", for More's row. */
export const remindersValue = (prefs: ReminderPrefs): string => {
  const on = REMINDER_KEYS.filter((k) => prefs[k]).length
  return on === 0 ? 'Off' : `${on} on`
}

/** The reminder a tapped notification names, if it is one of ours. */
export const reminderKeyOf = (data: unknown): ReminderKey | null => {
  const key = (data as { reminder?: unknown } | null | undefined)?.reminder
  return REMINDER_KEYS.find((k) => k === key) ?? null
}
