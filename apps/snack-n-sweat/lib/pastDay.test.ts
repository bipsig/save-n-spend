import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fake } from '../test/node'

fake('expo-secure-store', { getItemAsync: async () => null, setItemAsync: async () => {} })
const { pastDayLine, pastDaySpoken, weightThatDay } = require('./pastDay') as typeof import('./pastDay')
const { healthText } = require('./format/health') as typeof import('./format/health')

const meal = { _id: 'm1' } as never
const day = (eaten: number, target: number | null, meals = [meal]) => ({ kcal: { eaten, target }, meals, burned: { kcal: 310, workouts: 1 } })

test('a finished day says under or over its target, with no tolerance, never "left"', () => {
  assert.equal(pastDayLine(day(1820, 2000), false), '180 kcal under your target · estimate')
  assert.equal(pastDayLine(day(2120, 2000), false), '120 kcal over your target · estimate')
  assert.equal(pastDayLine(day(2000, 2000), false), 'On your target · estimate')
  assert.equal(pastDayLine(day(2010, 2000), false), '10 kcal over your target · estimate', 'the day rule, not the weekly ±25')
  assert.equal(pastDayLine(day(1820, null), false), 'Estimate · no daily target')
  assert.equal(pastDayLine(day(0, 2000, []), false), 'Nothing logged')
  assert.equal(pastDayLine(day(1820, 2000), true), 'target ••• · estimate')
  assert.equal(healthText(-1500, 'kcalUnder', false), '1,500 kcal over your target')
})

test('the weight tile shows only a weight entered that day', () => {
  assert.deepEqual(weightThatDay({ date: '2026-12-23', weight: { latestG: 80_100, day: '2026-12-23', change30dG: null } }, false), { value: '80.1 kg', sub: 'weighed in', spoken: 'Weight, 80.1 kg, weighed in' })
  assert.deepEqual(weightThatDay({ date: '2026-12-23', weight: { latestG: 80_100, day: '2026-12-20', change30dG: null } }, false), { value: '—', sub: 'no weigh-in', spoken: 'Weight, no weigh-in' })
  assert.equal(weightThatDay({ date: '2026-12-23', weight: { latestG: 80_100, day: '2026-12-23', change30dG: null } }, true).value, '•• kg')
})

test('VoiceOver reads the hero in words, and Hidden when masked', () => {
  assert.equal(pastDaySpoken(day(1820, 2000), false), 'Eaten, about 1820 kilocalories, 180 kilocalories under your target. Estimate. Estimated 310 kilocalories burned in workouts.')
  assert.equal(pastDaySpoken(day(1820, 2000), true), 'Eaten, Hidden')
  assert.equal(pastDaySpoken(day(0, 2000, []), false), 'Eaten, nothing logged')
})
