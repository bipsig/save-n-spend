// The notice shown at sign-up, the privacy policy built on it, and everything about them that
// waits on Sagnik, in one place (plan-review 1.7, 8). A change to the wording is a new version:
// bump NOTICE_VERSION here and CURRENT_NOTICE_VERSION in snw-api together. The one exception:
// Sagnik's ruling of 29 Dec added the reports and app-errors line to v1 in place.
import type { IconName } from '@/lib/icons'

/** Must equal snw-api's CURRENT_NOTICE_VERSION; the server refuses any other at sign-up. */
export const NOTICE_VERSION = 1

/** Shown under the sign-up CTA and the policy's title. */
export const NOTICE_DATE = '28 Dec 2026'

/** How long snw-api keeps its log rows (its LOG_RETENTION_SECONDS; a test reads that file). */
export const LOG_RETENTION_DAYS = 7

/** Calls the phone keeps in its own log (store/requestLog). */
export const PHONE_LOG_CALLS = 50

/** A data request is answered within this many days. */
export const ANSWER_DAYS = 90

/** Sign-up asks for this age or older. */
export const MIN_AGE = 18

/** Where data and password requests go. */
export const DATA_REQUEST_EMAIL = 'sagnik.rik.das@gmail.com'

export type NoticeSection = { icon: IconName; title: string; body: string }

export const NOTICE_SECTIONS: NoticeSection[] = [
  { icon: 'meal', title: 'What is kept', body: `The meals you type and their calorie and nutrient estimates, workouts, weights, water, goals and your email. Reports you send, and errors the app hits, which are kept ${LOG_RETENTION_DAYS} days.` },
  { icon: 'privacy', title: 'Where', body: "Save n Spend's server (Render) and Snack n Sweat's own database (MongoDB Atlas). Not linked to any Save n Spend account." },
  { icon: 'phone', title: "What isn't done", body: 'Nothing goes to any other company or AI service. Meals are read on this iPhone. No ads, never shared.' },
  { icon: 'info', title: 'Estimates', body: 'Calories eaten and burned are estimates, not medical advice.' },
  { icon: 'delete', title: 'Stop any time', body: `More > Account > Delete account signs you out everywhere and closes the account; sign in again to reopen it. To get a copy of your data or have it erased, write to ${DATA_REQUEST_EMAIL}, answered within ${ANSWER_DAYS} days.` },
]

/** The privacy policy's detail, after the notice's own sections. It must never claim more
 *  than the code does: a later feature adds its own line when it lands. */
export const POLICY_SECTIONS: NoticeSection[] = [
  { icon: 'lock', title: 'Your password', body: 'Kept only as a one-way hash. Nobody can read it, us included.' },
  { icon: 'phone', title: 'What stays on this phone', body: `Privacy mode, Diagnostics, which version's notes you've seen, your last ${PHONE_LOG_CALLS} calls to the server (route, result and time), saved copies of screens for when you're offline, entries waiting to sync (until they do, even after you sign out), and a report you were writing. Deleting the app removes the files. The small settings stay in the iPhone's keychain, and your sign-in stays there until you sign out.` },
  { icon: 'list', title: 'Logs', body: `Each request's route, result and time, kept ${LOG_RETENTION_DAYS} days. Errors the app hits, with a reference and any quoted text taken out. Never what you typed.` },
  { icon: 'bug', title: 'Reports you send', body: "What you write in Report a problem, and only the details you leave ticked: device, app and iOS version, time zone, the screen, and the references of recent errors. Never what you ate or any figure. Kept with your account so you can read the reply, and included in your export. Sagnik reads them with your first name only." },
  { icon: 'globe', title: 'Who handles it', body: 'Render runs the server and MongoDB Atlas holds the database. No ads, no analytics, nobody else.' },
  { icon: 'export', title: 'Your rights', body: `A copy: More > Export my data. A correction: edit any entry. Erasure or a complaint: write to ${DATA_REQUEST_EMAIL}, answered within ${ANSWER_DAYS} days.` },
  { icon: 'account', title: 'Age', body: `Snack n Sweat is for people aged ${MIN_AGE} or older.` },
  { icon: 'bell', title: 'Changes', body: 'A new version of the notice shows the next time you open the app, and asks you to agree again.' },
]

/** What a newer notice adds, shown on the "We've updated the notice" screen. Empty in v1. */
export const NOTICE_CHANGES: { title: string; body: string }[] = []

export const consentCurrentFor = (userNoticeVersion: number): boolean => userNoticeVersion >= NOTICE_VERSION

/** The screen a newer notice took over, with its params, for Agree and continue to go back to:
 *  a refused Send then lands on its form with the draft. Undefined for home. */
export const noticeBack = (pathname: string, params: Record<string, string | string[] | undefined>): string | undefined => {
  if (pathname === '/' || !pathname.startsWith('/')) return undefined
  const query = Object.entries(params)
    .filter((e): e is [string, string] => typeof e[1] === 'string')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
  return query ? `${pathname}?${query}` : pathname
}

/** What the (app) layout keeps while a newer notice waits: null until it redirects. */
export type NoticeHold = { back?: string } | null

/** The layout's redirect unmounts its stack, so the layout renders once more on the tabs' path
 *  (`/today`) before the notice shows. The first screen taken over is the one to go back to. */
export const holdNoticeBack = (held: NoticeHold, back: string | undefined): { back?: string } => held ?? { back }

/** Where Agree and continue goes. `back` can come from a link, so only an app path is followed. */
export const afterNotice = (back: string | undefined): string =>
  back && /^\/[a-z]/.test(back) && !/^\/notice\b/.test(back) ? back : '/'
