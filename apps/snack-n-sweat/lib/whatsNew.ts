// Pure release-note logic: no React, no stores, so it runs under node:test. The store is
// store/whatsNew.ts; when the sheet may show is lib/whatsNewGate.ts.
import { RELEASES, type NoteKind, type Release, type ReleaseNote } from '../data/releaseNotes'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export const KINDS: NoteKind[] = ['new', 'improved', 'fixed']

/** Negative when `a` is older, positive when newer. "0.10.0" is newer than "0.9.0". */
export const compareVersions = (a: string, b: string): number => {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0)
    if (diff !== 0) return diff < 0 ? -1 : 1
  }
  return 0
}

/** The releases this build can show: notes written ahead of a bump stay hidden. */
export const shippedFor = (current: string, releases: Release[] = RELEASES): Release[] =>
  releases.filter((r) => compareVersions(r.version, current) <= 0)

export const releaseFor = (version: string, releases: Release[] = RELEASES): Release | undefined =>
  releases.find((r) => compareVersions(r.version, version) === 0)

/** The newest release older than `version`, quiet ones included. */
export const previousRelease = (version: string, releases: Release[] = RELEASES): Release | undefined =>
  releases
    .filter((r) => compareVersions(r.version, version) < 0)
    .reduce<Release | undefined>((best, r) => (!best || compareVersions(r.version, best.version) > 0 ? r : best), undefined)

export const countsOf = (release: Release): Record<NoteKind, number> => {
  const counts = { new: 0, improved: 0, fixed: 0 }
  for (const note of release.notes) counts[note.kind]++
  return counts
}

/** "1 new · 2 fixed", empty kinds left out. */
export const countsLine = (release: Release): string => {
  const counts = countsOf(release)
  return KINDS.filter((k) => counts[k] > 0).map((k) => `${counts[k]} ${k}`).join(' · ')
}

export const sectionsOf = (release: Release): { kind: NoteKind; notes: ReleaseNote[] }[] =>
  KINDS.map((kind) => ({ kind, notes: release.notes.filter((n) => n.kind === kind) })).filter((s) => s.notes.length > 0)

const FOLD_ABOVE = 6
const FOLD_SHOWN = 5

/** A section longer than six shows its first five and how many are hidden. */
export const foldNotes = (notes: ReleaseNote[], expanded: boolean): { shown: ReleaseNote[]; hidden: number } =>
  expanded || notes.length <= FOLD_ABOVE ? { shown: notes, hidden: 0 } : { shown: notes.slice(0, FOLD_SHOWN), hidden: notes.length - FOLD_SHOWN }

export const MAX_HIGHLIGHTS = 3

export const highlightsOf = (release: Release): ReleaseNote[] => {
  if (release.quiet) return []
  const marked = release.notes.filter((n) => n.highlight)
  return (marked.length > 0 ? marked : release.notes.filter((n) => n.kind === 'new')).slice(0, MAX_HIGHLIGHTS)
}

/** "29 Dec 2026". */
export const formatReleaseDate = (date: string): string => {
  const [year, month, day] = date.split('-').map(Number)
  return `${day} ${MONTHS[month - 1]} ${year}`
}

/** Releases under "December 2026" headers, in the order given. A release date is a calendar
 *  day, so it names the same month in every zone. */
export const monthGroups = (releases: Release[]): { key: string; label: string; releases: Release[] }[] => {
  const groups: { key: string; label: string; releases: Release[] }[] = []
  for (const release of releases) {
    const key = release.date.slice(0, 7)
    let group = groups[groups.length - 1]
    if (!group || group.key !== key) {
      const [year, month] = key.split('-').map(Number)
      group = { key, label: `${MONTHS_LONG[month - 1]} ${year}`, releases: [] }
      groups.push(group)
    }
    group.releases.push(release)
  }
  return groups
}

/** "2 versions since December 2026". */
export const sinceLine = (shipped: Release[]): string | null => {
  const groups = monthGroups(shipped)
  if (!groups.length) return null
  return `${shipped.length} ${shipped.length === 1 ? 'version' : 'versions'} since ${groups[groups.length - 1].label}`
}

/**
 * The post-update sheet for `current`, or null. `alsoNew` names the versions skipped since
 * `lastSeen`, newest first, quiet ones left out.
 */
export const sheetFor = (
  { current, lastSeen, freshInstall }: { current: string; lastSeen: string | null; freshInstall: boolean },
  releases: Release[] = RELEASES,
): null | { release: Release; alsoNew: Release[] } => {
  if (freshInstall) return null
  const release = releaseFor(current, releases)
  if (!release || release.quiet) return null
  if (lastSeen !== null && compareVersions(lastSeen, current) >= 0) return null
  const alsoNew = lastSeen === null
    ? []
    : releases
      .filter((r) => !r.quiet && compareVersions(r.version, lastSeen) > 0 && compareVersions(r.version, current) < 0)
      .sort((a, b) => compareVersions(b.version, a.version))
  return { release, alsoNew }
}

/** The NEW tag on More > What's new. */
export const showsNewTag = (current: string, lastSeen: string | null, releases: Release[] = RELEASES): boolean => {
  const release = releaseFor(current, releases)
  if (!release || release.quiet) return false
  return lastSeen === null || compareVersions(lastSeen, current) < 0
}

/** "Also new since 0.1.0: 0.1.1, the new look." */
export const alsoNewLine = (lastSeen: string, skipped: Release[]): string =>
  `Also new since ${lastSeen}: ${skipped.map((r) => `${r.version}, ${r.headline.charAt(0).toLowerCase()}${r.headline.slice(1)}`).join('; ')}.`

/** Seven quick taps on "You're on" switch Diagnostics: the next tap count, and what to say. */
export const DIAGNOSTICS_TAPS = 7
const TAP_GAP_MS = 1500

export const nextTap = (count: number, lastAt: number, now: number): { count: number; toggle: boolean; left: number } => {
  const next = now - lastAt < TAP_GAP_MS ? count + 1 : 1
  if (next >= DIAGNOSTICS_TAPS) return { count: 0, toggle: true, left: 0 }
  return { count: next, toggle: false, left: DIAGNOSTICS_TAPS - next }
}
