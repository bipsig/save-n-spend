import { test } from 'node:test'
import assert from 'node:assert/strict'
import { offlinePath, windowOf } from './offlineSlot'

const KOLKATA = 'Asia/Kolkata'

test("today's /day is saved under the day it covered, in the account's zone", () => {
  // 31 Dec 23:30 in Kolkata.
  const evening = new Date('2026-12-31T18:00:00Z')
  const pastMidnight = new Date('2026-12-31T18:40:00Z') // 1 Jan 00:10 in Kolkata
  assert.equal(offlinePath('/day', evening, KOLKATA), '/day#2026-12-31')
  assert.equal(offlinePath('/day', pastMidnight, KOLKATA), '/day#2027-01-01')
  assert.notEqual(offlinePath('/day', evening, KOLKATA), offlinePath('/day', pastMidnight, KOLKATA), "yesterday's copy is a miss after midnight")
  assert.equal(windowOf('/day', pastMidnight, 'America/New_York'), '2026-12-31', 'the zone, not the phone')
})

test('a path that names its own dates keeps its key', () => {
  const now = new Date('2026-12-31T18:40:00Z')
  for (const path of ['/day?date=2026-12-23', '/day/month?month=2026-12', '/workouts?from=2026-12-23&to=2026-12-23', '/weights?range=3m', '/me'])
    assert.equal(offlinePath(path, now, KOLKATA), path)
})

test('without a zone the window is left out', () => {
  assert.equal(offlinePath('/day', new Date(), null), '/day')
  assert.equal(offlinePath('/day', new Date()), '/day')
})
