// Bundled with the app, never fetched. Drafted by the bot with each bump; Sagnik edits the
// wording. A release newer than app.json's version stays hidden until the bump. A note never
// names a figure, a dish or a weight.
import type { IconName } from '../lib/icons'

export type NoteKind = 'new' | 'improved' | 'fixed'

export interface ReleaseNote {
  kind: NoteKind
  /** One sentence, ending in its full stop. */
  title: string
  /** The rest, under the title. */
  detail?: string
  /** On the timeline's top entry and in the post-update sheet. At most 3 per release. */
  highlight?: boolean
  /** An expo-router href for "See it", only to a screen that exists. */
  link?: string
  /** The note's own glyph; without one it shows its kind's. */
  icon?: IconName
}

export interface Release {
  version: string
  build: number
  /** yyyy-mm-dd, a calendar day. */
  date: string
  headline: string
  /** Behind-the-scenes only: no highlights, no NEW tag, no sheet. */
  quiet?: boolean
  notes: ReleaseNote[]
}

/** Newest first. */
export const RELEASES: Release[] = [
  {
    // Written ahead of the bump: the date is set when 0.2.0 is built.
    version: '0.2.0',
    build: 3,
    date: '2026-12-30',
    headline: 'A crash screen, Help, and a privacy policy',
    notes: [
      { kind: 'new', icon: 'warning', highlight: true, title: 'When a screen fails, you see why.', detail: 'It shows a reference, Try again and Go to Today. Your entries are safe on the server.' },
      { kind: 'new', icon: 'help', highlight: true, link: '/help', title: 'Help, from More.', detail: 'Each answer says how the app works it out: calories, the burned estimate, the streak.' },
      { kind: 'new', icon: 'privacy', highlight: true, link: '/privacy-policy', title: 'Privacy policy.', detail: 'From More, or from Welcome before you sign up.' },
      { kind: 'new', link: '/whats-new', title: "What's new, from More.", detail: "Every version's notes, and a short sheet after an update." },
      { kind: 'improved', icon: 'more', title: 'More is grouped.', detail: 'This phone, Your data and App, so each setting is where you would look for it.' },
    ],
  },
  {
    version: '0.1.1',
    build: 2,
    date: '2026-12-29',
    headline: 'The new look',
    notes: [
      { kind: 'new', highlight: true, title: 'A new look.', detail: 'Every screen moved to glass cards and icon chips in warm colours, with a new Today header.' },
      { kind: 'fixed', title: 'The app no longer closes as it opens.', detail: 'iOS was closing it at launch on some phones.' },
      { kind: 'fixed', title: 'The paused strip clears by itself.', detail: 'When the server is back, the strip goes without a tap.' },
    ],
  },
  {
    version: '0.1.0',
    build: 1,
    date: '2026-12-28',
    headline: 'Food, workouts, weight and water, in one place',
    notes: [
      { kind: 'new', icon: 'meal', title: 'Log a meal in one line.', detail: "Type what you ate the way you'd say it. Snack n Sweat splits it into items and estimates each." },
      { kind: 'new', icon: 'workout', title: 'Log a workout.', detail: 'Pick the kind and the minutes. An estimate of what it burned shows beside what you ate.' },
      { kind: 'new', icon: 'weight', title: 'Weight and water.', detail: 'Add your weight for a day and see the trend on Progress. Count glasses of water on Today.' },
      { kind: 'new', icon: 'goals', title: 'Goals.', detail: 'A daily calorie target, workouts a week, a target weight and glasses of water.' },
      { kind: 'new', icon: 'food', title: 'Usual meals and your own figures.', detail: 'Save a meal you have often, and keep your own figure for a dish.' },
      { kind: 'new', icon: 'export', title: 'Export your data.', detail: 'JSON or CSV, to your share sheet.' },
    ],
  },
]
