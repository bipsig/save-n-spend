// The notice shown at sign-up, and everything about it that waits on Sagnik, in one place
// (plan-review 1.7, 8). A change to the wording is a new version: bump NOTICE_VERSION here
// and CURRENT_NOTICE_VERSION in snw-api together.
import type { IconName } from '@/lib/icons'

/** Must equal snw-api's CURRENT_NOTICE_VERSION; the server refuses any other at sign-up. */
export const NOTICE_VERSION = 1

/** Shown under the sign-up CTA. */
export const NOTICE_DATE = '28 Dec 2026'

/** How long snw-api keeps its log rows (its LOG_RETENTION_SECONDS; a test reads that file). */
export const LOG_RETENTION_DAYS = 7

/** Where data and password requests go. */
export const DATA_REQUEST_EMAIL = 'sagnik.rik.das@gmail.com'

export const NOTICE_SECTIONS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'meal', title: 'What is kept', body: 'The meals you type and their estimates, workouts, weights, water, goals and your email.' },
  { icon: 'privacy', title: 'Where', body: "Save n Spend's server (Render) and Snack n Sweat's own database (MongoDB Atlas). Not linked to any Save n Spend account." },
  { icon: 'phone', title: "What isn't done", body: 'Nothing goes to any other company or AI service. Meals are read on this iPhone. No ads, never shared.' },
  { icon: 'info', title: 'Estimates', body: 'Calories eaten and burned are estimates, not medical advice.' },
  { icon: 'delete', title: 'Stop any time', body: `Settings > Account > Delete account signs you out everywhere and closes the account; sign in again to reopen it. To get a copy of your data or have it erased, write to ${DATA_REQUEST_EMAIL}, answered within 90 days.` },
]

/** What a newer notice adds, shown on the "We've updated the notice" screen. Empty in v1. */
export const NOTICE_CHANGES: { title: string; body: string }[] = []

export const consentCurrentFor = (userNoticeVersion: number): boolean => userNoticeVersion >= NOTICE_VERSION
