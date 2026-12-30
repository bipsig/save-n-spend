import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { WeightMilestones } from '@snack-n-sweat/types'
import { fake, ROOT_DIR } from '../../test/node'

const keychain = new Map<string, string>()
fake('expo-secure-store', {
  getItemAsync: async (k: string) => keychain.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void keychain.set(k, v),
})
const ms = require('./milestones') as typeof import('./milestones')
const { weightSummary } = require('./weightTrend') as typeof import('./weightTrend')
const { useSeen, seenKey, pruneDismissed } = require('@/store/seen') as typeof import('@/store/seen')
const { isReread, meChanges, noteStack, replyOfToday } = require('../today') as typeof import('../today')

const m: WeightMilestones = {
  start: { day: '2026-10-01', weightG: 84_000 },
  reached: [{ quarter: 1, day: '2026-11-10' }, { quarter: 2, day: '2026-12-12' }],
}

test('the line and VoiceOver name the furthest quarter and its day, with no figure', () => {
  assert.equal(ms.milestoneLine(m), 'Half of the way to your target weight · reached 12 Dec')
  assert.equal(ms.milestoneSpoken(m), 'Half of the way to your target weight, reached 12 December.')
  assert.equal(ms.milestoneLine({ start: m.start, reached: [] }), null)
  assert.equal(ms.milestoneLine(undefined), null, 'a server before milestones')
  for (const text of [...Object.values(ms.MILESTONE_TITLE), ms.milestoneLine(m)!]) assert.ok(!/\d\s?kg|\d{2,}/.test(text.replace(/\d+ Dec/, '')), text)
})

test('VoiceOver hears the milestone in the chart summary, masked or not', () => {
  const items = [{ day: '2026-12-01', weightG: 81_000 }, { day: '2026-12-12', weightG: 80_000 }]
  assert.equal(weightSummary(items, '3m', true, m), 'Weight, last 3 months, chart. Amounts hidden. Half of the way to your target weight, reached 12 December.')
  assert.equal(weightSummary(items, '3m', false, m), 'Weight, last 3 months, chart. 80.0 kg now, down 1.0 kg. Half of the way to your target weight, reached 12 December.')
  assert.equal(weightSummary(items, '3m', false), 'Weight, last 3 months, chart. 80.0 kg now, down 1.0 kg.')
})

test('a ring only where the day is an entry on the chart', () => {
  const items = [{ day: '2026-11-30' }, { day: '2026-12-12' }, { day: '2026-12-20' }]
  assert.deepEqual(ms.ringMarks(items, m), [{ index: 1, quarter: 2, mark: '½' }], '10 Nov is out of this range: only the line says it')
  assert.deepEqual(ms.ringMarks(items, undefined), [])
})

test("Today's note shows for 7 days from the day reached, once per start and quarter", () => {
  assert.deepEqual(ms.todayMilestone(m, '2026-12-12', {}), { key: 'weight_milestone:2026-10-01:2', title: 'Half of the way to your target weight' })
  assert.ok(ms.todayMilestone(m, '2026-12-18', {}), 'the 7th day')
  assert.equal(ms.todayMilestone(m, '2026-12-19', {}), null, 'the 8th day')
  assert.equal(ms.todayMilestone(m, '2026-12-14', { 'weight_milestone:2026-10-01:2': '2026-12-13' }), null, 'its × holds')
  assert.ok(ms.todayMilestone({ ...m, start: { day: '2026-12-01', weightG: 82_000 } }, '2026-12-14', { 'weight_milestone:2026-10-01:2': '2026-12-13' }), 'a new start is a new key')
  assert.equal(ms.todayMilestone({ start: m.start, reached: [] }, '2026-12-12', {}), null)
})

test('the milestone note takes the highlights place in the stack, at most two notes', () => {
  assert.deepEqual(noteStack({ failed: false, weekly: false, getStarted: false, highlights: true }), ['highlights'])
  assert.deepEqual(noteStack({ failed: true, weekly: true, getStarted: true, highlights: true }), ['failed', 'weekly', 'getStarted'], 'it waits when both others show')
  assert.deepEqual(noteStack({ failed: false, weekly: true, getStarted: false, highlights: true }), ['weekly', 'highlights'])
})

test('dismissals are per account, kept 7 days and at most 40', async () => {
  await useSeen.getState().hydrate('acct-ms')
  useSeen.getState().dismiss('weight_milestone:2026-10-01:2', '2026-12-13')
  assert.deepEqual(JSON.parse(keychain.get(seenKey('acct-ms'))!).dismissed, { 'weight_milestone:2026-10-01:2': '2026-12-13' })
  const many = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`k${i}`, '2026-12-13']))
  assert.equal(Object.keys(pruneDismissed(many, '2026-12-13')).length, 40)
  assert.deepEqual(pruneDismissed({ old: '2026-12-06', recent: '2026-12-07', future: '2026-12-20' }, '2026-12-13'), { recent: '2026-12-07' })
})

test("Today shows a /day reply only when it is of today (SNW-73, SNW-78)", () => {
  const yesterday = { date: '2026-12-30' }
  assert.equal(replyOfToday(yesterday, '2026-12-31'), undefined)
  assert.equal(replyOfToday(yesterday, '2026-12-30'), yesterday)
  assert.equal(replyOfToday(undefined, '2026-12-30'), undefined)
})

test("Today shows the server's /day of another day once it was read again, never a saved copy of one", () => {
  const theirs = { date: '2026-12-30' }
  // The account's zone was changed off this phone: the phone says 31 Dec, the server 30 Dec.
  assert.equal(replyOfToday(theirs, '2026-12-31', { fromCache: false, readAgain: false }), undefined, 'first, it reads again')
  assert.equal(replyOfToday(theirs, '2026-12-31', { fromCache: false, readAgain: true }), theirs, 'the server answered the same day again')
  assert.equal(replyOfToday(theirs, '2026-12-31', { fromCache: true, readAgain: true }), undefined, 'a saved copy of another day')
  assert.equal(replyOfToday(theirs, '2026-12-30', { fromCache: true, readAgain: false }), theirs)
  // The reread counts for the day it was asked on, and only for an answer that came after it.
  const reread = { today: '2026-12-31', after: 1000 }
  assert.equal(isReread(reread, '2026-12-31', 2000), true)
  assert.equal(isReread(reread, '2026-12-31', 1000), false, 'still the answer it was asked about')
  assert.equal(isReread(reread, '2027-01-01', 2000), false, 'a new day reads again')
  assert.equal(isReread(null, '2026-12-31', 2000), false)
  assert.equal(isReread(reread, '2026-12-31', null), false)
})

test("a fresh GET /me moves the session's zone and first day when they differ", () => {
  const session = { timeZone: 'Australia/Eucla', firstDay: '2026-12-01' }
  assert.deepEqual(meChanges(session, { timeZone: 'Asia/Kolkata', firstDay: '2026-12-01' }), { timeZone: 'Asia/Kolkata' })
  assert.deepEqual(meChanges(session, { timeZone: 'Australia/Eucla', firstDay: '2026-11-03' }), { firstDay: '2026-11-03' })
  assert.equal(meChanges(session, { timeZone: 'Australia/Eucla', firstDay: '2026-12-01' }), null)
  assert.equal(meChanges(session, { timeZone: 'Australia/Eucla' }), null, 'a server without firstDay leaves it')
})

test('milestone copy has no praise word or exclamation', () => {
  const PRAISE = /\b(great|well done|congrat\w*|amazing|awesome|proud|keep it up)\b|!(?!=)/i
  const files = ['lib/progress/milestones.ts', 'components/today/MilestoneNote.tsx']
  for (const f of files) {
    const strings = readFileSync(join(ROOT_DIR, f), 'utf8').match(/'[^'\n]*'|"[^"\n]*"|`[^`\n]*`/g) ?? []
    for (const s of strings) assert.ok(!PRAISE.test(s), `${f}: ${s}`)
  }
  assert.ok(readdirSync(join(ROOT_DIR, 'components/today')).includes('MilestoneNote.tsx'))
})
