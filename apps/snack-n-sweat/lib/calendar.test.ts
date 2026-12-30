import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { MonthReply } from '@snack-n-sweat/types'
import type { OutboxItem } from './outbox'
import { fake } from '../test/node'

fake('expo-secure-store', { getItemAsync: async () => null, setItemAsync: async () => {} })
const { addMonths, daysInMonth, monthBounds, monthCells, monthGrid, monthLabel, monthSummary, noSavedMonth, thisMonth, waitingMealDays } =
  require('./calendar') as typeof import('./calendar')

const reply = (over: Partial<MonthReply> = {}): MonthReply => ({
  month: '2026-12',
  today: '2026-12-30',
  since: '2026-10-15',
  kcalTarget: 2000,
  days: [
    { day: '2026-12-01', meals: 2, withinTarget: true },
    { day: '2026-12-02', meals: 1, withinTarget: false },
    { day: '2026-12-23', meals: 3, withinTarget: true },
    { day: '2026-12-30', meals: 1, withinTarget: null },
  ],
  ...over,
})

test('the grid starts on Monday with blanks, and has every day of the month', () => {
  const dec = monthGrid('2026-12') // 1 Dec 2026 is a Tuesday
  assert.equal(dec[0], null)
  assert.equal(dec[1], '2026-12-01')
  assert.equal(dec.filter(Boolean).length, 31)
  assert.equal(monthGrid('2027-02').filter(Boolean).length, 28)
  assert.equal(daysInMonth('2028-02'), 29, 'a leap February')
  assert.equal(monthGrid('2026-06')[0], '2026-06-01', '1 Jun 2026 is a Monday: no blank')
  assert.equal(monthGrid('2026-11').filter((d) => d === null).length, 6, '1 Nov 2026 is a Sunday')
})

test('months step across a year end, and the arrows stop at the first month and this one', () => {
  assert.equal(addMonths('2026-12', 1), '2027-01')
  assert.equal(addMonths('2027-01', -1), '2026-12')
  assert.equal(monthLabel('2026-12'), 'December 2026')
  assert.deepEqual(monthBounds('2026-12', '2026-12-30', '2026-10-15'), { canBack: true, canForward: false })
  assert.deepEqual(monthBounds('2026-10', '2026-12-30', '2026-10-15'), { canBack: false, canForward: true })
  // 1 Jan 00:30 in Kolkata is still 31 Dec in UTC: the month is the account zone's.
  assert.equal(thisMonth('Asia/Kolkata', new Date('2026-12-31T19:00:00Z')), '2027-01')
})

test('cells: a dot for logged, a ring for within, today outlined and never ringed, future and pre-account dimmed', () => {
  const cells = monthCells(reply(), new Set(), false)
  const of = (day: string) => cells.find((c) => c?.day === day)!
  assert.deepEqual([of('2026-12-01').logged, of('2026-12-01').within], [true, true])
  assert.deepEqual([of('2026-12-02').logged, of('2026-12-02').within], [true, false], 'over target looks like any logged day')
  assert.deepEqual([of('2026-12-03').logged, of('2026-12-03').out], [false, false])
  assert.deepEqual([of('2026-12-30').today, of('2026-12-30').logged, of('2026-12-30').within], [true, true, false])
  assert.equal(of('2026-12-31').out, true)
  assert.equal(of('2026-12-01').label, 'Tuesday 1 December, logged, within your daily target')
  assert.equal(of('2026-12-02').label, 'Wednesday 2 December, logged')
  assert.equal(of('2026-12-03').label, 'Thursday 3 December, nothing logged')
  assert.equal(of('2026-12-30').label, 'Today, logged so far')
  assert.equal(of('2026-12-31').label, 'Thursday 31 December')
  const oct = monthCells(reply({ month: '2026-10', days: [] }), new Set(), false)
  assert.equal(oct.find((c) => c?.day === '2026-10-14')!.out, true, 'before the account')
  assert.equal(oct.find((c) => c?.day === '2026-10-15')!.out, false)
})

test('privacy mode keeps the dots and hides the rings and the count', () => {
  const cells = monthCells(reply(), new Set(), true)
  assert.equal(cells.filter((c) => c?.within).length, 0)
  assert.equal(cells.filter((c) => c?.logged).length, 4)
  assert.equal(cells.find((c) => c?.day === '2026-12-01')!.label, 'Tuesday 1 December, logged')
  assert.equal(monthSummary(reply(), cells, true), 'Logged on 4 days · within target hidden')
})

test('the summary line counts within-target days by the server, never today', () => {
  const r = reply()
  assert.equal(monthSummary(r, monthCells(r, new Set(), false), false), 'Logged on 4 days · within target on 2')
  const none = reply({ kcalTarget: null, days: r.days.map((d) => ({ ...d, withinTarget: null })) })
  assert.equal(monthSummary(none, monthCells(none, new Set(), false), false), 'Logged on 4 days · no daily target set')
  const empty = reply({ days: [] })
  assert.equal(monthSummary(empty, monthCells(empty, new Set(), false), false), 'Nothing logged in December yet')
  const pastEmpty = reply({ month: '2026-11', days: [] })
  assert.equal(monthSummary(pastEmpty, monthCells(pastEmpty, new Set(), false), false), 'Nothing logged in November')
  const one = reply({ days: [{ day: '2026-12-05', meals: 1, withinTarget: false }] })
  assert.equal(monthSummary(one, monthCells(one, new Set(), false), false), 'Logged on 1 day · within target on 0')
  assert.equal(noSavedMonth('2026-11'), 'No saved copy of November. Connect to open it.')
})

test('a meal waiting to sync adds its dot, never a ring', () => {
  const meal = (eatenAt: string, status: OutboxItem['status'] = 'queued') =>
    ({ kind: 'meal', status, body: { eatenAt, clientId: eatenAt, slot: 'lunch', parser: 'picker', items: [] } }) as unknown as OutboxItem
  // 4 Dec 20:00 UTC is 5 Dec in Kolkata.
  const waiting = waitingMealDays([meal('2026-12-04T20:00:00Z'), meal('2026-12-06T08:00:00Z', 'failed')], 'Asia/Kolkata')
  assert.deepEqual([...waiting], ['2026-12-05'])
  const cells = monthCells(reply(), waiting, false)
  const fifth = cells.find((c) => c?.day === '2026-12-05')!
  assert.deepEqual([fifth.logged, fifth.within], [true, false])
  assert.equal(monthSummary(reply(), cells, false), 'Logged on 5 days · within target on 2')
})
