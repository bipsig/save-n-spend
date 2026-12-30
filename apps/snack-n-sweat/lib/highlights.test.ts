import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Highlight, HighlightsReply } from '@snack-n-sweat/types'
import { fake } from '../test/node'

const keychain = new Map<string, string>()
fake('expo-secure-store', {
  getItemAsync: async (k: string) => keychain.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void keychain.set(k, v),
})
const hl = require('./highlights') as typeof import('./highlights')
const { noteStack } = require('./today') as typeof import('./today')
const { useSeen, seenKey } = require('@/store/seen') as typeof import('@/store/seen')

const base: Highlight = {
  ruleId: 'target_run', key: 'target_run:2026-12-25:5', rank: 60,
  title: '{days} days in a row within your daily target', body: 'Counted against your current daily target.',
  figures: { days: { kind: 'days', value: 5 } }, route: '/progress?view=days', action: null,
}
const workouts: Highlight = {
  ...base, ruleId: 'workouts_month_best', key: 'workouts_month_best:2026-12', rank: 80,
  title: 'Your most workouts in a month: {count}', body: null, figures: { count: { kind: 'count', value: 14 } },
}
const repeat: Highlight = {
  ...base, ruleId: 'repeat_meal', key: 'repeat_meal:abc', rank: 40, title: 'Poha, chai, {times} times in two weeks', body: 'Save it as a usual meal to add it in one tap.',
  figures: { times: { kind: 'times', value: 5 } }, route: null, action: { label: 'Save as a usual meal', kind: 'saveUsual', mealId: 'm1', name: 'Poha, chai' },
}
const reply = (highlights: Highlight[], over: Partial<HighlightsReply> = {}): HighlightsReply => ({ date: '2026-12-30', highlights, warmingUp: false, ...over })

test('fills each token through its formatter; privacy masks counts, kcal and kg, and keeps day counts', () => {
  const figures: Highlight['figures'] = {
    days: { kind: 'days', value: 5 }, weeks: { kind: 'weeks', value: 3 }, times: { kind: 'times', value: 4 },
    count: { kind: 'count', value: 14 }, kcal: { kind: 'kcal', value: 1820 }, weight: { kind: 'weight', value: 79_600 }, glasses: { kind: 'glasses', value: 8 },
  }
  const text = '{days}|{weeks}|{times}|{count}|{kcal}|{weight}|{glasses}'
  assert.equal(hl.fillHighlight(text, figures, false), '5|3|4|14|1,820 kcal|79.6 kg|8')
  assert.equal(hl.fillHighlight(text, figures, true), '5|3|4|•|••• kcal|•• kg|•')
  assert.equal(hl.fillHighlight(text, figures, true, true), '5|3|4|Hidden|Hidden|Hidden|Hidden', 'VoiceOver hears Hidden')
})

test('a token with no figure, or a figure of an unknown kind, drops the highlight', () => {
  assert.equal(hl.fillHighlight('{days} days and {weeks} weeks', { days: { kind: 'days', value: 5 } }, false), null)
  assert.equal(hl.shownHighlight({ ...base, title: '{days} in a row since {start}' }, false), null)
  assert.equal(hl.shownHighlight({ ...base, figures: { days: { kind: 'stones' as never, value: 5 } } }, false), null)
  assert.equal(hl.shownHighlight({ ...base, figures: { days: { kind: 'days', value: 5 }, x: { kind: 'stones' as never, value: 1 } } }, false), null, 'even one the text does not use')
  assert.equal(hl.shownHighlight({ ...base, body: 'Since {start}' }, false), null, 'a body counts too')
  assert.equal(hl.shownHighlight({ ...base, figures: { days: { kind: 'days', value: Number.NaN } } }, false), null)
  assert.equal(hl.fillHighlight('{constructor}', {}, false), null, 'only the figure object itself')
})

test("a shown highlight's words, VoiceOver sentence, link and look", () => {
  const h = hl.shownHighlight(base, false)!
  assert.equal(h.title, '5 days in a row within your daily target')
  assert.equal(h.label, 'Highlight. 5 days in a row within your daily target. Counted against your current daily target. Opens Progress.')
  assert.deepEqual([h.link, h.icon, h.hidesFigure], [{ view: 'days' }, 'burned', false])
  const masked = hl.shownHighlight(workouts, true)!
  assert.deepEqual([masked.title, masked.label, masked.hidesFigure], ['Your most workouts in a month: •', 'Highlight. Your most workouts in a month: Hidden.', true], 'a masked row peeks, so it says nothing of Progress')
  assert.equal(hl.shownHighlight(workouts, false)!.label, 'Highlight. Your most workouts in a month: 14. Opens Progress.')
  assert.equal(hl.shownHighlight(base, true)!.label, 'Highlight. 5 days in a row within your daily target. Counted against your current daily target. Opens Progress.', 'nothing hidden: it opens Progress')
  assert.equal(hl.shownHighlight(base, true)!.hidesFigure, false, 'a day count hides nothing')
  const unknown = hl.shownHighlight({ ...base, ruleId: 'sleep_run' as never }, false)!
  assert.equal(unknown.icon, 'sparkles', "a newer server's rule still shows")
})

test('only known routes are followed', () => {
  assert.deepEqual(hl.linkOf('/progress?view=weight'), { view: 'weight' })
  assert.equal(hl.linkOf('/progress?view=nutrients'), null, 'no nutrient rule in v1')
  assert.deepEqual(hl.linkOf('/progress?view=days&month=2026-11'), { view: 'days', month: '2026-11' })
  assert.equal(hl.linkOf('/progress?view=days&month=2026-13'), null)
  assert.equal(hl.linkOf('/account/delete'), null)
  assert.equal(hl.linkOf('https://example.com'), null)
  assert.equal(hl.linkOf(null), null)
  assert.equal(hl.shownHighlight({ ...base, route: '/somewhere' as never }, false)!.link, null, 'shown, with no tap')
})

test('the usual-meal action carries the meal and the name', () => {
  const h = hl.shownHighlight(repeat, true)!
  assert.equal(h.title, 'Poha, chai, 5 times in two weeks', 'times stay with privacy mode on')
  assert.deepEqual(h.action, { label: 'Save as a usual meal', mealId: 'm1', name: 'Poha, chai' })
  assert.equal(hl.shownHighlight({ ...repeat, action: { ...repeat.action!, kind: 'logIt' as never } }, false)!.action, null, 'an action this app does not know is left off')
})

const lift: Highlight = {
  ruleId: 'exercise_best', key: 'exercise_best:bench_press:52500', rank: 70, title: 'Heaviest bench press yet: {lift}', body: null,
  figures: { lift: { kind: 'lift', value: 52_500 } }, route: '/progress?view=exercises&key=bench_press', action: null,
}

test("exercise_best (SNW-120): a set's figure through its formatter, masked, and read out", () => {
  const h = hl.shownHighlight(lift, false)!
  assert.deepEqual([h.title, h.label, h.link, h.icon, h.hidesFigure], [
    'Heaviest bench press yet: 52.5 kg', 'Highlight. Heaviest bench press yet: 52.5 kilograms. Opens Progress.', { view: 'exercises', key: 'bench_press' }, 'workout', false,
  ])
  const m = hl.shownHighlight(lift, true)!
  assert.deepEqual([m.title, m.label, m.hidesFigure], ['Heaviest bench press yet: •• kg', 'Highlight. Heaviest bench press yet: Hidden.', true], 'a tap peeks')
  const reps = { ...lift, title: 'Most push-ups in one set yet: {reps}', figures: { reps: { kind: 'reps' as const, value: 1250 } } }
  assert.deepEqual([hl.shownHighlight(reps, false)!.title, hl.shownHighlight(reps, true)!.title], ['Most push-ups in one set yet: 1,250', 'Most push-ups in one set yet: ••'])
  const time = { ...lift, title: 'Longest plank yet: {seconds}', figures: { seconds: { kind: 'seconds' as const, value: 174 } } }
  assert.deepEqual([hl.shownHighlight(time, false)!.title, hl.shownHighlight(time, false)!.label, hl.shownHighlight(time, true)!.title], [
    'Longest plank yet: 2:54', 'Highlight. Longest plank yet: 2 minutes 54 seconds. Opens Progress.', 'Longest plank yet: ••',
  ])
  // A phone before SNW-120 doesn't know these kinds and drops the note; one newer than this does the same with its own.
  assert.equal(hl.shownHighlight({ ...lift, figures: { lift: { kind: 'pace' as never, value: 300 } } }, false), null)
  const shown = hl.todayHighlights(reply([lift, base]), '2026-12-30', { 'exercise_best:bench_press:50000': '2026-12-29' }, false)
  assert.deepEqual(shown.map((x) => x.key), ['exercise_best:bench_press:52500', 'target_run:2026-12-25:5'], 'a × on the last record does not hide a new one')
})

test("an exercise route opens that exercise's page, for a key that can be one", () => {
  assert.deepEqual(hl.linkOf('/progress?view=exercises&key=push_up'), { view: 'exercises', key: 'push_up' })
  assert.deepEqual(hl.linkOf('/progress?view=exercises&key=m%3Aarcher0001'), { view: 'exercises', key: 'm:archer0001' }, 'your own, encoded')
  assert.deepEqual(hl.linkOf('/progress?view=exercises&key=m:archer0001'), { view: 'exercises', key: 'm:archer0001' })
  for (const bad of [
    '/progress?view=exercises', '/progress?view=exercises&key=', '/progress?view=exercises&key=..%2Faccount', '/progress?view=exercises&key=Push_up',
    '/progress?view=exercises&key=push_up&view=days', '/progress?view=exercises&key=%E0%A4%A', '/progress?view=exercises&key=m%3Ashort',
  ]) assert.equal(hl.linkOf(bad), null, bad)
})

test("Today shows today's reply only, nothing while warming up, at most two", () => {
  const three = [workouts, base, { ...base, ruleId: 'water_run' as const, key: 'water_run:2026-12-27:3', title: 'Water goal reached {days} days in a row', body: null, route: null }]
  assert.deepEqual(hl.todayHighlights(reply(three), '2026-12-30', {}, false).map((h) => h.key), ['workouts_month_best:2026-12', 'target_run:2026-12-25:5'])
  assert.deepEqual(hl.todayHighlights(reply(three), '2026-12-31', {}, false), [], "a saved copy of yesterday may no longer be true")
  assert.deepEqual(hl.todayHighlights(reply(three, { warmingUp: true }), '2026-12-30', {}, false), [])
  assert.deepEqual(hl.todayHighlights(undefined, '2026-12-30', {}, false), [])
  // A broken one doesn't take a place: the next one shows.
  const broken = { ...workouts, key: 'broken', title: '{nothing}' }
  assert.deepEqual(hl.todayHighlights(reply([broken, ...three]), '2026-12-30', {}, false).map((h) => h.key), ['workouts_month_best:2026-12', 'target_run:2026-12-25:5'])
})

test('a dismissal holds for 7 days or until the key changes', () => {
  const list = [base, workouts]
  const dismissed = { 'target_run:2026-12-25:5': '2026-12-24' }
  assert.deepEqual(hl.todayHighlights(reply(list), '2026-12-30', dismissed, false).map((h) => h.key), ['workouts_month_best:2026-12'], 'the 7th day')
  assert.equal(hl.todayHighlights(reply(list, { date: '2026-12-31' }), '2026-12-31', dismissed, false).length, 2, 'the 8th day: back')
  const next = { ...base, key: 'target_run:2026-12-25:7', figures: { days: { kind: 'days' as const, value: 7 } } }
  assert.equal(hl.todayHighlights(reply([next]), '2026-12-30', dismissed, false)[0].title, '7 days in a row within your daily target', 'the next bucket is a new key')
})

test('a save or a × on any repeat_meal quiets every repeat_meal for 7 days (SNW-115)', () => {
  const roti: Highlight = { ...repeat, key: 'repeat_meal:def', title: 'Roti, sabzi, {times} times in two weeks', action: { ...repeat.action!, mealId: 'm2', name: 'Roti, sabzi' } }
  const shown = hl.shownHighlight(repeat, false)!
  assert.deepEqual(hl.dismissKeysOf(shown), ['repeat_meal:abc', hl.REPEAT_MEAL_QUIET])
  assert.deepEqual(hl.dismissKeysOf(hl.shownHighlight(base, false)!), ['target_run:2026-12-25:5'], 'other rules dismiss their own key only')
  const quiet = { [hl.REPEAT_MEAL_QUIET]: '2026-12-24' }
  assert.deepEqual(hl.todayHighlights(reply([roti, base]), '2026-12-30', quiet, false).map((h) => h.key), ['target_run:2026-12-25:5'], 'the 7th day: the next repeat waits, other rules show')
  assert.deepEqual(hl.todayHighlights(reply([roti, base], { date: '2026-12-31' }), '2026-12-31', quiet, false).map((h) => h.key), ['repeat_meal:def', 'target_run:2026-12-25:5'], 'the 8th day: back')
})

test('dismissals are kept per account', async () => {
  await useSeen.getState().hydrate('acct-hl')
  useSeen.getState().dismiss('target_run:2026-12-25:5', '2026-12-30')
  assert.deepEqual(JSON.parse(keychain.get(seenKey('acct-hl'))!).dismissed, { 'target_run:2026-12-25:5': '2026-12-30' })
  await useSeen.getState().hydrate('acct-other')
  assert.deepEqual(useSeen.getState().dismissed, {}, "another account's notes are its own")
  useSeen.getState().dismiss(['repeat_meal:abc', hl.REPEAT_MEAL_QUIET], '2026-12-30')
  assert.deepEqual(JSON.parse(keychain.get(seenKey('acct-other'))!).dismissed, { 'repeat_meal:abc': '2026-12-30', repeat_meal: '2026-12-30' }, 'a × on a repeat writes both at once')
})

const { sendKeyed } = require('./idempotency') as typeof import('./idempotency')
/** Today's saver over the real keyed send, with a fake POST that records each key. */
const saverRig = (fail: () => boolean = () => false) => {
  const sent: string[] = []
  let release: () => void = () => {}
  let hold = false
  const saver = hl.usualSaver(({ mealId, name }) => sendKeyed(`usual:highlight:${mealId}`, 'POST', '/usual-meals', { fromMealId: mealId, name }, async (key) => {
    sent.push(key)
    if (hold) await new Promise<void>((r) => { release = r })
    if (fail()) throw new Error('offline')
  }))
  return { saver, sent, holdNext: () => { hold = true }, release: () => { hold = false; release() } }
}
const poha = hl.shownHighlight(repeat, false)!.action!

test('SNW-112: a second tap after a usual meal is saved sends nothing, while the reply still offers it', async () => {
  const { saver, sent } = saverRig()
  assert.equal(await saver.save(poha), true)
  assert.equal(await saver.save(poha), false, 'the tap after success, before /highlights is read again')
  saver.settle(reply([repeat]))
  assert.equal(await saver.save(poha), false, 'a reply read before the save still offers it')
  assert.equal(sent.length, 1)
  saver.settle(undefined)
  assert.equal(await saver.save(poha), false, 'no reply is no news')
  saver.settle(reply([base]))
  assert.equal(await saver.save(poha), true, 'offered again once a reply had dropped it: a new intent')
  assert.equal(sent.length, 2)
  assert.notEqual(sent[0], sent[1])
})

test('SNW-112: two taps at once send one save; a failed save is tried again with the same key', async () => {
  const rig = saverRig()
  rig.holdNext()
  const first = rig.saver.save(poha)
  const second = rig.saver.save(poha)
  const other = rig.saver.save({ ...poha, mealId: 'm2' })
  rig.release()
  assert.deepEqual(await Promise.all([first, second, other]), [true, false, false], 'one save at a time, as the button')
  assert.equal(rig.sent.length, 1)
  let offline = true
  const off = saverRig(() => offline)
  const roti = { ...poha, mealId: 'm3' }
  await assert.rejects(off.saver.save(roti))
  offline = false
  assert.equal(await off.saver.save(roti), true)
  assert.equal(await off.saver.save(roti), false)
  assert.deepEqual([off.sent.length, off.sent[0] === off.sent[1]], [2, true])
})

test('the note stack: weekly, Get started, highlights, at most two; the sync row is never capped', () => {
  assert.deepEqual(noteStack({ failed: false, weekly: true, getStarted: true, highlights: true }), ['weekly', 'getStarted'], 'a Monday for a new account: highlights wait')
  assert.deepEqual(noteStack({ failed: false, weekly: false, getStarted: true, highlights: true }), ['getStarted', 'highlights'])
  assert.deepEqual(noteStack({ failed: true, weekly: false, getStarted: false, highlights: true }), ['failed', 'highlights'])
  assert.deepEqual(noteStack({ failed: false, weekly: false, getStarted: false, highlights: false }), [])
})
