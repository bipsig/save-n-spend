# Snack n Sweat API reference

snw-api, the API of the Snack n Sweat app. The types for every request and reply are in `packages/snw-types/src/index.ts` (`@snack-n-sweat/types`), which the app imports too. This page says what each route does and what it refuses.

- Base URL: `/snw/api/v1`. Standalone dev server: `http://127.0.0.1:7020/snw/api/v1`. Hosted in Save n Spend's API: the same paths on its host.
- Liveness: `GET /snw/health` → `{ ok: true, db: "connected" | "connecting" }`, outside the envelope. It answers as soon as the app is up, before the database is open.
- Separate from Save n Spend: its own accounts, database, secret and audience. A Save n Spend token is refused on every Snack n Sweat route.

## Conventions

| Topic | Rule |
|---|---|
| Envelope | `{ success: true, statusCode, message, data }`. A 204 has no body. `GET /export` sends a file. |
| Errors | `{ success: false, statusCode, code, message, issues?, data: null, requestId }`. `message` is one plain sentence that is safe to show, and never carries a figure, food name or email. `requestId` is also in the `X-Request-Id` header. |
| Auth | `Authorization: Bearer <accessToken>`, except on `GET /status` and `/auth/register`, `/auth/login`, `/auth/refresh` and `/auth/logout`. |
| Ids | 24-hex ObjectIds in `_id`. Another user's id is the same 404 as a missing one. A malformed id in the path is 404. |
| Units | Integers: kcal, grams (`...G`), minutes, MET × 10 (`met10`). |
| Days | `YYYY-MM-DD`, cut by the server in the user's `timeZone`. Times are ISO 8601 with an offset. |
| Bodies | Strict: an unknown field is 400 `invalid_input` ("This request had something the server didn't expect"). Bodies must be JSON (`Content-Type: application/json`), at most 1 MB. |
| Lists | `?page` (from 1) and `?limit` (default 50, at most 100) → `{ items, page, limit, hasNextPage, total }`. Ranges are `?from&to`, inclusive, at most 92 days. |
| Idempotency | Writes marked (I) take an optional `Idempotency-Key` (`[A-Za-z0-9_-]{1,255}`). The same key and body again gives the stored reply with `Idempotent-Replayed: true`. The same key with another body is 422 `idempotency_mismatch`. While the first is still running it is 409 `idempotency_in_progress` with `Retry-After`. Keys are per user and kept 90 days. |
| Limits | Sign-up, sign-in, change password and delete account: 10 per IP per 15 minutes. Refresh and sign-out: 60 per IP per 15 minutes. Data routes: 120 reads and 30 writes a minute per user. Export (the file and the report): 10 an hour per user. Restore: 5 an hour per user, refused ones included. Reports: 5 sent a day per account (a replay or a refused one doesn't count). Food table: 10 full downloads an hour per user (a 304 is not counted). Over a limit: 429 `rate_limited` with `Retry-After`. |
| Consent | While the user agreed to an older notice than `currentNotice`, data routes answer 403 `consent_update_required`. Open anyway: `/auth/*`, `GET /me`, `PUT /consent`, `DELETE /me`, `GET /export`, `GET /status`. |
| Paused | While snw-api's database is not open, every route except `/snw/health` and `GET /status` answers 503 `paused` with `Retry-After: 5`. When the host has Snack n Sweat switched off, everything under `/snw` answers that 503. |

### Error codes

| Code | Status | When |
|---|---|---|
| `invalid_input` | 400 | The body, query or path failed its rules; `issues` lists each field |
| `invalid_json` | 400 | Not JSON, or not sent as JSON |
| `invalid_reference` | 400 | A body field names a meal or usual meal that isn't the user's |
| `wrong_password` | 400 | Change password or delete account with the wrong password |
| `unauthenticated` | 401 | No token; a bad, expired or revoked one; a reused refresh token; the user is gone |
| `invalid_credentials` | 401 | Wrong email or password at sign-in (the same for an unknown email) |
| `consent_update_required` | 403 | A newer notice is out |
| `forbidden` | 403 | Only POST `/feedback`, for an account on `SNW_FEEDBACK_BLOCKED_USER_IDS` |
| `not_found` | 404 | The id, day or key in the URL is malformed, missing or someone else's |
| `route_not_found` | 404 | No such route or method |
| `duplicate` | 409 | An email already signed up; a meal or workout `clientId` already saved |
| `limit_reached` | 409 | A count cap (50 meals or 20 workouts a day, 30 usual meals, 500 own figures, 50 reports waiting) |
| `idempotency_in_progress` | 409 | See Idempotency |
| `body_too_large` | 413 | Over 1 MB |
| `idempotency_mismatch` | 422 | See Idempotency |
| `rate_limited` | 429 | See Limits |
| `internal` | 500 | Anything unplanned; the request id finds it in the log |
| `paused` | 503 | See Paused |

## Accounts and tokens

Access token: a JWT (HS256, `SNW_JWT_SECRET`, `aud: "snack-n-sweat"`, `sub` = user id, `loginTime`), valid 1 hour. Refresh token: opaque, valid 30 days, **rotated on every refresh**. The server keeps only its SHA-256. Sending a token that was already rotated away ends every session of that user and every access token issued so far. Up to 10 sessions (phones) per user; the oldest goes when an 11th signs in.

| Route | Body | Reply | Notes |
|---|---|---|---|
| POST `/auth/register` | `{ email, password (8–128), name?, timeZone, consent: { noticeVersion, adult: true, agree: true } }` | 201 `{ user, accessToken, refreshToken, consentCurrent }` | `noticeVersion` must be the current one. Writes a `given` consent row. Email lower-cased; a taken email is 409 `duplicate`. |
| POST `/auth/login` | `{ email, password }` | `{ user, accessToken, refreshToken, consentCurrent, canTriage }` | `consentCurrent: false` → show the new notice first. `canTriage`: see GET `/me`. |
| POST `/auth/refresh` | `{ refreshToken }` | `{ accessToken, refreshToken }` | Use the new refresh token next time. |
| POST `/auth/logout` | `{ refreshToken }` | 204 | Ends that phone's session; an unknown token is fine. |
| POST `/auth/change-password` | `{ currentPassword, newPassword }` | `{ accessToken, refreshToken }` | Signs out every other phone and every older token. |
| GET `/me` | | `{ user, canTriage, firstSteps }` | Open while a newer notice waits. `canTriage` is true when the account's id is in `SNW_TRIAGE_USER_IDS`, read on every request and never stored. `firstSteps: { meal, workout, weight, usualMeal }` says whether the account has one of each yet (Today's Get started card), worked out on every read, never stored. `user.nutrientTargets` is the user's own daily targets (see PUT `/nutrient-targets`), `{}` with none. |
| PATCH `/me` (I) | `{ name?: string \| null, timeZone?, useModel? }` | `{ user }` | |
| PUT `/consent` (I) | `{ noticeVersion, adult: true, agree: true }` | `{ consent }` | Writes an `updated` consent row. |
| DELETE `/me` | `{ password }` | 204 | Closes the account, as Save n Spend does: sets `deactivatedAt`, moves `tokensValidAfter` to now and ends every session in one transaction, so every access and refresh token issued so far is refused. Nothing is erased. Signing in again with the same email and password reopens the account with all its data. Until then any token gets 401 `unauthenticated` "This account was closed. Sign in to reopen it", and sign-up with that email gets 409 `duplicate`. |

## Data routes

| Route | Body / query | Reply | Notes |
|---|---|---|---|
| GET `/status` | (no auth) | `{ available, currentNotice }` | Outside the gate: `available: false` while the database is closed. |
| PUT `/goals` (I) | `{ kcalTarget, workoutsPerWeek, targetWeightG, waterGlasses }`, each a number or null | `{ goals }` | All four are sent. kcal 1,000–5,000 in steps of 50; workouts 0–14; target 20,000–400,000 g; water 0–20. |
| GET `/day` | `?date` (default today) | `DayReply` | Eaten vs target; burned beside it (never taken off); that day's meals; workouts today and Monday–Sunday vs the goal; latest weight and its 30-day change; water; streak; `nutrients: { n, miss, meals, trackedMeals, targets }` (see Nutrients). |
| GET `/day/month` | `?month=YYYY-MM` (2020-01 to this month in the user's zone; later is 400 "That month is in the future") | `MonthReply`: `{ month, today, since, kcalTarget, days: [{ day, meals, withinTarget }] }` | The calendar (SNW-69). Only days with a meal, oldest first. `since` is the first day with history: the account's first day, or its first meal's day when older (restored history); GET and PATCH `/me` send the same day as `user.firstDay`. `withinTarget` is the day rule (`services/dayFacts.ts`): a finished day eaten at or under today's target; null with no target, and for today. One aggregation; no kcal in the reply. |
| GET `/nutrients/days` | `?from&to` (day keys, inclusive, at most 366 days) | `{ days: [{ day, n, miss, meals, untrackedMeals }], targets }` | Only days with a meal, oldest first, each worked out as GET `/day` works out its `nutrients`, in one aggregation. `targets` is the user's, as GET `/me` sends them. |
| GET `/nutrients/top` | `?key&from&to` (a nutrient key; day keys, inclusive, at most 366 days) | `{ items: [{ name, amount, times }] }` | "Most from" on a nutrient's page (SNW-67 Q11): the items that gave the most of that nutrient over the range, most first, at most 3, from each item's figure stored with its meal. Items named alike (case aside) are one row, named as most recently eaten; `times` counts them, `amount` sums them in 1/1000 of the unit. An item with no figure for it (a rough guess, an edited kcal) adds nothing, and a row that gave 0 of it (egg for fibre) isn't listed. An unknown key is 400. Data-route chain. |
| PUT `/nutrient-targets` (I) | `{ prot?, carb?, …, h2o? }`: any of the 33 nutrient keys, each an integer in 1/1000 of its unit | `{ nutrientTargets }` | Replaces the set with the keys sent; a key left out has no target and `{}` clears them all. Each is above 0 (400 "Protein's target is more than 0. Remove it instead") and at most a typo ceiling per nutrient (400 "That's more than 1,000 g"; 50,000 mg for sodium); an unknown key is 400. Kept apart from `goals`, so an older app's PUT `/goals` never touches them, and this route never touches the goals. Data-route chain. |
| GET `/meals` | `?from&to&page&limit` | `Page<Meal>` | Newest first. |
| POST `/meals` (I) | `{ clientId, eatenAt, slot, text?, parser, items, usualMealId? }` | 201 `{ meal }` | Server works out `day` and `kcal`. 1–20 items; ≤ 5,000 kcal an item, ≤ 10,000 a meal; text ≤ 300; `eatenAt` ≤ a day ahead; 50 a day. `usualMealId` counts a use. Nutrients are worked out and stored on the items and the meal; an item or meal that sends `nutrients` is 400. |
| PATCH `/meals/:id` (I) | any POST field except `clientId`, `usualMealId` | `{ meal }` | Day and total worked out again; nutrients too when `items` is sent, kept as they were when not. |
| DELETE `/meals/:id` | | 204 | |
| GET `/usual-meals` | | `{ items }` | Most recently used first. |
| POST `/usual-meals` (I) | `{ name, items }` or `{ name?, fromMealId }` | 201 `{ usualMeal }` | 30 at most. |
| DELETE `/usual-meals/:id` | | 204 | |
| GET `/my-foods` | | `{ items }` | |
| PUT `/my-foods/:key` (I) | `{ label, unit, grams?, kcalPerUnit, nutrientsPerUnit? }` | `{ myFood }` | `key`: lower-case dish name. Upsert; 500 at most. `nutrientsPerUnit`: the Main nutrients for one unit (`prot carb fat fib sug sat na chol`, integers in 1/1000 of the unit, 0 allowed), only the ones typed; left out, `{}` or null means none, and replaces any saved (they described the old kcal). The reply's `nutrientsPerUnit` is null when none. A meal item with `source: mine` is tracked from these when its kcal is within 1 of `kcalPerUnit × qty`, or within `qty ÷ 2` when that is more (the rounding of a whole kcal per unit: 5 ladoo saved at 102 kcal are 20 each). |
| DELETE `/my-foods/:key` | | 204 | |
| GET `/workouts` | `?from&to&page&limit` | `Page<Workout>` | |
| POST `/workouts` (I) | `{ clientId, at, kind, sport?, minutes, effort, note?, exercises?, routineId? }` | 201 `{ workout }` | `sport` only and always with kind `sport`. 1–600 minutes; note ≤ 140; 20 a day. The server picks the Compendium activity and stores `kcalBurned` from the latest weight on or before the day, or null. `exercises` (SNW-120): `[{ key, name?, measure, bodyweight?, sets: [{ reps?, weightG?, seconds? }] }]`, see Exercises. Every workout in a reply carries `exercises`, `[]` when none; one without stores no field. `routineId`: the routine it was started from; its `uses` goes up by one and `lastUsedAt` is now, in the workout's transaction. A routine that isn't yours, never existed or was deleted bumps nothing and the workout saves as if none was named (no error, `routineId` is never stored), so a workout queued offline never fails on it; an idempotent replay or a duplicate `clientId` bumps nothing. |
| GET `/workouts/latest` | `?kind=` | `{ workout: Workout \| null }` | Repeat (SNW-120 7.1): your newest workout of that kind that has at least one exercise, on or after the day 60 days ago (in your zone), or null. One read on `{ userId, day }`. |
| PATCH `/workouts/:id` (I) | any POST field except `clientId` and `routineId` | `{ workout }` | Estimate worked out again, with the exercises the workout then has. `exercises` present replaces the list (`[]` clears it); absent leaves it, so a 0.2.0 phone's edit never drops them. |
| DELETE `/workouts/:id` | | 204 | |
| GET `/activities` | `If-None-Match` | `ActivityTable` | `ETag: "activities-v2"`; 304 when unchanged. v2 adds three `variant: "bodyweight"` rows after every plain row (see Calories burned). |
| GET `/exercises` | `If-None-Match` | `ExerciseTable` | The built-in list, 73 exercises (`src/data/exercises.v1.json`). `ETag: "exercises-v1"`, `Cache-Control: private, max-age=86400`; 304 when unchanged. |
| GET `/my-exercises` | | `{ items: MyExercise[] }` | Yours, by name. |
| PUT `/my-exercises/:key` (I) | `{ name, measure, bodyweight }` | `{ myExercise }` | `key`: `m:` and 10 of a-z0-9 (a library key is 404). Creates or renames. Name 1–40, not a built-in name or alias (400 `"Push-ups" is in the list already`) and not one of yours under another key. A different `measure` or `bodyweight` is 400 "An exercise's way of counting can't change". 200 at most (409 `limit_reached`). A rename leaves past workouts with the name they were saved with. |
| DELETE `/my-exercises/:key` | | 204 | Gone from the list; workouts that hold it keep it, and an edit of one of them still takes it. |
| GET `/exercises/stats` | | `{ items: ExerciseStat[] }` | One row per exercise you have logged, last done first: `{ key, name, measure, bodyweight, sessions, firstDay, lastDay, lastSets, best, bestDay }`. `name` is the current one (the list's, your own exercise's, else the newest workout's), so a rename shows and a deleted own exercise stays listed. `best` over all time, null when every set carried added weight; on a full tie, the earliest. Worked out on each read from the Gym, Yoga and Other workouts with exercises (see Exercises). |
| GET `/exercises/:key/history` | `?from&to` (day keys, inclusive, at most 1,830 days) | `ExerciseHistory`: `{ key, name, measure, sessions: [{ workoutId, day, at, sets, best, volume }], best, bestDay, truncated }` | One exercise's sessions on Gym, Yoga and Other workouts in the range, newest first, at most 2,000 (`truncated` when there were more). `best`/`bestDay` are over all time, not just the range. `volume` in the measure's unit (rep·grams, reps, seconds). A key that isn't in the list, isn't yours and is in none of your workouts is 404; a malformed one is 404 too. |
| GET `/routines` | | `{ items: Routine[] }` | Yours, most recently used first, then newest: `{ _id, name, kind, sport, minutes, effort, exercises, uses, lastUsedAt }`. |
| POST `/routines` (I) | `{ name, fromWorkoutId }` or `{ name, kind, sport?, minutes?, effort?, exercises }` | 201 `{ routine }` | From one of your workouts (kind, sport, minutes, effort and exercises copied; it needs an exercise, else 400 "Add an exercise to save a routine"; another user's is 400 `invalid_reference`), or given in full (exercises resolved as POST `/workouts` resolves them, a new own exercise made with it; minutes and effort may be null). Never both. Name 1–40, not unique. 20 at most: 409 `limit_reached` "You have 20 routines. Delete one to save another". |
| PATCH `/routines/:id` (I) | `{ name?, fromWorkoutId? }` | `{ routine }` | Rename, or replace kind, sport, minutes, effort and exercises from a workout. `uses` and `lastUsedAt` stay. |
| DELETE `/routines/:id` | | 204 | |
| GET `/weights` | `?range=1m\|3m\|1y\|all` (default all) | `{ items, targetG, milestones: { start, reached: [{ quarter, day }] } }` | Oldest first. `milestones` (SNW-72): `start` is where the way to the target began (`{ day, weightG }`, kept on the user as `targetStart`, never sent by the phone); `reached` lists the quarters (1, 2, 3) the 7-entry average of every weight since the start has passed, with the first day it did, whatever the range. Empty under 2 kg from start to target. PUT `/goals` with a new target sets the start from the latest weight on or before today (none: null), the same target keeps it, null clears it; PUT `/weights/:day`, and the first GET of an account whose target predates milestones, fill a missing start from the first weight ever. |
| PUT `/weights/:day` (I) | `{ weightG }` (20,000–400,000) | `{ weight }` | One a day; at most a day ahead. |
| DELETE `/weights/:day` | | 204 | |
| PUT `/water/:day` (I) | `{ glasses }` (0–40) | `{ day, glasses }` | |
| GET `/foods` | `If-None-Match`, `Accept-Encoding` | `FoodTable` | The food table, v2: a `nutrients` header and each food's `n` (per 100 g, in header order, null = not known). `ETag: "foods-v2-<hash>"` (the first 16 hex of the served body's SHA-256, so a fix inside v2 reaches phones that hold v2), `Cache-Control: private, max-age=86400`, `Vary: Accept-Encoding`; gzipped (about 390 KB of 1.9 MB) when `Accept-Encoding` names gzip; 304 when unchanged. Signed in and behind the current notice, like every data route. |
| GET `/export` | `?format=json\|csv` | a file | JSON: `{ app: "snack-n-sweat", version: 1 }` first, `targetStart` after `user` (SNW-72; not restored, the server works it out again) (since batch 4, so a restore can tell the file apart; additive, an older reader ignores both), then `ExportFile`, plus `reports` (each report's kind, title, description, status, fixed in, reply, sent and replied times; never restored). JSON ends with `nutrients` (key, name, unit, tier of each) and `nutrientsNote`; each meal carries its `nutrients` total; items carry none (their food and grams give them again), which keeps a heavy year (1,460 meals of 3 items) at about 1.4 MB instead of 3 MB. Workouts carry `exercises`, and `myExercises` (key, name, measure, bodyweight) then `routines` (as GET `/routines` without `_id`) follow `workouts` (SNW-120; absent in older files). CSV: meals (one row per item, with a column per nutrient in its shown unit, blank when not tracked, and `nutrients_not_tracked` with the reason), workouts (ending with an `exercises` count), exercises (one row per set: `day, at, workout_kind, exercise, exercise_key, measure, set, reps, weight_kg, seconds`, blank when not part of the measure), weights. No ids, hashes or sessions. Never from the app's offline cache. |
| GET `/export/report` | `?from&to` (day keys, inclusive, at most 366 days) `&meals=0\|1&exercises=0\|1` | `{ range, goals, streakDays, days: [{ day, eatenKcal, burnedKcal, workouts, waterGlasses, weightG, nutrients }], nutrientTargets, meals?, exercises? }` | The PDF's figures (SNW-60), in the envelope, `Cache-Control: no-store`. Every day of the range, oldest first, worked out as GET `/day` works out that day: `eatenKcal` = the day's meals, `burnedKcal` = the sum of the estimates (null when no workout that day has one), `workouts` = all that day, `waterGlasses` and `weightG` = that day's own entry or null. `goals` are today's (goals aren't kept per day). `nutrients` is `{ n, miss }` from GET `/nutrients/days`'s own aggregation for that day, null with no meal (SNW-67); `nutrientTargets` the user's. `meals=1` adds each meal `{ day, eatenAt, slot, text, kcal, items: [{ name, qty, unit, kcal }] }`. `exercises=1` (SNW-120) adds the PDF's Exercises table, `[{ key, name, measure, sessions, sets, best, volume }]`: GET `/exercises/stats`'s rows over the range's Gym, Yoga and Other workouts (the same current name, measure, sessions and best), most sessions first, last done first on a tie; `sets` counts every set, `volume` is in the measure's unit (rep·grams, reps, seconds) with added-weight sets left out. Same chain and hourly allowance as GET `/export`; open while a newer notice waits. |
| GET `/export/report/size` | `?from&to` (as above) | `{ days: [{ day, itemChars }], exercises }` | For the export sheet's page lines, `Cache-Control: no-store`: each day with a meal, newest first, with the characters of each meal's item line as the PDF prints it; `exercises` is the number of rows `exercises=1` would give (0 hides the PDF's Exercises switch). Counts only. Read allowance, not the export one. |
| GET `/review/week` | `?start` (a Monday, of a week already over in the user's zone) | `WeekReview`: `{ week: { start, end }, from, state, goals: { kcalTarget, workoutsPerWeek }, food: { loggedDays, countedDays, avgKcal, days: [{ day, kcal }] }, workouts: { count, minutes, burnedKcal, estimated, items }, weight: { weighIns, lastG, lastDay, previousG, previousDay, changeG, firstEver }, nutrients: { days, targets } }` | The weekly review (SNW-66), worked out on each read from the same per-day figures as GET `/export/report`; nothing stored. `state`: `full`, `first` (account made inside the week, nothing in it from before; `from` is that day) or `empty` (no meal, workout or weigh-in). `kcal` null = no meal that day; `avgKcal` over the days with a meal. Weight: the week's last weigh-in against the last one before the week, up to 28 days back. Goals are today's. `nutrients` (SNW-67) is GET `/nutrients/days` for `from` to `week.end`; the app works out the averages over fully tracked days. Each of `workouts.items` is `{ day, kind, sport, minutes, effort, kcalBurned, exercises }`, `exercises` the number it holds (SNW-120 16.2; 0 for none, as Today's workout row counts them); no bests or volume. Numbers only: the app writes the words. 400 "A week starts on a Monday", 400 "That week hasn't finished yet". Data-route chain, behind the current notice. |
| GET `/highlights` | none | `HighlightsReply`: `{ date, warmingUp, highlights: [{ ruleId, key, rank, title, body, figures: { <token>: { kind, value } }, route, action }] }` | Today's highlights (SNW-68), every one that fired, ranked (rank, then bucket, then key); the app shows the first two not dismissed. Pure rules in `services/highlightRules.ts` over one snapshot (`services/highlightSnapshot.ts`): meals per day for 400 days, the last 14 days' meals, workouts per day for 13 months, water for 60 days, weights since the target's start, usual meals, and the last 7 days' Gym, Yoga and Other workouts with exercises, then (only when there is one) those exercises' earlier sessions, summed up per exercise in the database (best figure, count, first day) on the partial index, so the reply stays a few rows however long the history (SNW-165). No protein or fibre run in v1 (SNW-113): "within" means at or under the target, which praises the opposite for an amount to reach. Titles carry `{token}`s the app fills from `figures` (kinds `days`, `weeks`, `times` never mask; `count`, `kcal`, `weight`, `glasses`, `lift` (grams), `reps` and `seconds` do; a phone that doesn't know a kind drops the highlight); meal names and month names are already in the text. "Within target" is `services/dayFacts.ts`; today never counts. `exercise_best` (SNW-120 16.1, rank 70): a session in the last 7 days whose best set beats every earlier session's, after at least 3 earlier sessions, the first at least 21 days before it; for `weight` it must be heavier. Added-weight sets on `reps` and `time` never count. Only the newest such record is sent. Key `exercise_best:<exerciseKey>:<grams, reps or seconds>`; route `/progress?view=exercises&key=<URI-encoded key>`; the exercise name, in lower case, is in the title. `warmingUp` (no highlights) in the account's first 7 days from its first day with history, or with fewer than 5 days with a meal. `date` is today in the user's zone. Nothing stored. Data-route chain, behind the current notice. |

## Restore from a file

SNW-56, ruling Q11: a merge, never a replace. Save n Spend's restore wipes the account and loads the backup; this one only adds what the account lacks.

| Route | Body / query | Reply | Notes |
|---|---|---|---|
| POST `/restore` (I) | a JSON export from GET `/export`, as is (at most 10 MB, 20,000 entries) | `{ added: { meals, workouts, weights, water, usualMeals, myFoods, myExercises, routines, goals: boolean, nutrientTargets: boolean }, skipped: { …the same eight } }` | Chain: protect → requireConsent → restoreLimiter (5 an hour) → validate → withIdempotency. `app` must be `snack-n-sweat` (a newer `version` is refused); a file with neither `app` nor `version` is read as a 0.1.x export when it has `exportedAt` and `meals`. A Save n Spend backup (has `transactions` or `accounts`) gets 400 "That's a Save n Spend backup, not a Snack n Sweat export". Every entry is checked with the rules of the route that saves it (only its own fields are read; the file's `day`, `kcal`, burned estimate, ids and stamps are worked out again); one bad entry refuses the file with 400 "N entries in this file aren't valid, so nothing was added" and up to 20 `issues` (`meals.3`). Then: meals and workouts by `clientId`, weights and water by day (the account's value wins), usual meals by name (any case), your figures by key (with their `nutrientsPerUnit`), your own exercises by key and first (a workout's `m:` key that neither the account nor the file has is made from the workout's snapshot; a name clash or a measure that disagrees is an invalid entry), workouts' exercises resolved as POST `/workouts` resolves them, except that an `m:` entry keeps the name it was saved with (a past workout keeps its name after a rename), and their estimate worked out with the bodyweight rule, routines by name (any case) with their exercises resolved the same way (an `m:` key only a routine names is made from its snapshot) and their `uses` and `lastUsedAt` kept, goals only when the account never set any, `user.nutrientTargets` only when the account has none (checked as PUT `/nutrient-targets` checks them). Meals' nutrients are worked out again with the account's own figures, then the file's new ones. Never read: the account's email, name, zone, the consent log, reports. The caps still hold (50 meals and 20 workouts a day, 30 usual meals, 500 figures, 200 own exercises, 20 routines): over one, 409 `limit_reached` and nothing is added. Everything goes in one transaction. Over 10 MB: 413 `body_too_large`. |

## Diagnostics

| Route | Body / query | Reply | Notes |
|---|---|---|---|
| POST `/diagnostics/client-errors` | `{ message (1–500), stack? (≤ 4000), screen? (route pattern, ≤ 120, letters, digits and `/-_[]():.` only), requestId? (6-character Ref), appVersion? (≤ 20) }` | `{ requestId }` | No token needed (a crash can happen on Sign in); a valid token names the account. 30 an hour per IP, its own counter. Not behind the notice. Saved in `snw_requestlogs` as a `source: "app"` row with `route` = the screen and `status` null, kept 7 days. The phone scrubs quoted text from the message before sending. |
| GET `/diagnostics/requests` | | `ServerLogRow[]` | The caller's own last 50 log rows, newest first, without `stack`, `userId` or `_id`. Each has `source` (`api` or `app`). Not behind the notice. |

## Reports and triage

Report a problem (SNW-49), as Save n Spend's SNS-250. Stored in `snw_feedback`, no TTL. The request log keeps the route and status only, never the words.

| Route | Body / query | Reply | Notes |
|---|---|---|---|
| POST `/feedback` (I) | `{ kind: bug\|idea\|other, title (3–100), body? (≤ 2,000; a bug needs 10), screen?, context?, followsUp?, crashRef? }` | 201 `Report` | Chain: protect → requireConsent → refuseBlockedReporter → validate → withIdempotency → feedbackLimiter. `screen` is one of `today food progress more addMeal dishPicker workout weight goals account signIn elsewhere`. `context` is strict: `appVersion build os model timeZone deviceTimeZone fromScreen (route pattern) recentRefs (≤ 3 Refs) privacyMode offline`, each optional; the app sends only what the user left ticked. `followsUp` must be one of the caller's reports (400 `invalid_reference`). 5 sent a day per account (429); 50 waiting (Received or Looking at it) per account (409 `limit_reached`), triage accounts exempt; an account on `SNW_FEEDBACK_BLOCKED_USER_IDS` gets 403 `forbidden` before anything is read or kept. |
| GET `/feedback` | `?page&limit` (≤ 50) | `Page<Report>` | The caller's own, newest first. Behind the notice. |
| GET `/feedback/:id` | | `Report` | 404 for anyone else's. |
| GET `/triage/feedback` | `?status=open\|looking\|closed\|all&kind&page&limit` (≤ 100) | `Page<TriageReport> & { open }` | Every account's reports. Waiting ones oldest first, answered ones newest first. `reporter` is `{ firstName, closed }`, never the email. `open` counts every waiting report. |
| GET `/triage/feedback/:id` | | `TriageReport` | |
| PATCH `/triage/feedback/:id` | `{ status?, fixedIn? (X.Y.Z), reply? (≤ 1,000), ticket? (the SNW- row number) }` | `TriageReport` | Strict: the sender, the words and the context can't change. `fixed` needs `fixedIn`; `wontDo` needs a reply. Leaving `fixed` clears `fixedIn`. A status change or a new reply moves `statusChangedAt` or `repliedAt`, which the app's My reports dot compares. No push or notice is sent. |
| POST `/triage/feedback/fixed` | `{ ids (1–50), fixedIn }` | `{ updated, skipped }` | Waiting ones become fixed; answered ones are skipped. |

Every `/triage` route is `protect → requireTriage`: an account not in `SNW_TRIAGE_USER_IDS` gets 404 `route_not_found`, as an unknown route does. Both lists are comma-separated account ids in the environment, read on every request; unset or empty lists nobody.

`Report`: `{ _id, ref, kind, title, body, screen, context, followsUp, crashRef, status: received|looking|fixed|wontDo, fixedIn, reply, repliedAt, statusChangedAt, createdAt }`, never `userId` or `ticket`. `TriageReport` adds `reporter` and `ticket`.

## Nutrients

SNW-67. 33 nutrients besides kcal (`src/data/nutrients.ts`), stored as integers in 1/1000 of each unit (12.3 g protein is 12300). A key that's absent is not known, never 0. The phone sends none: on every save, edit with items and restore, the server works each item out from `foods.v2.json` (loaded on the first meal write or GET `/foods`):

- `usda` or `recipe` with a `foodId` in the table and `kcal` within 1 of the table's for its grams: each known value × grams ÷ 100.
- kcal further off: `untracked: "edited"`. A rough guess: `"guess"`. A food not in the table, or an own figure (until own figures carry nutrients): `"noFigures"`.

The meal stores the sum of what its items know, `miss` (per nutrient, how many items lack it) and the table version. Figures are pinned when saved. A meal saved before nutrients has `nutrients: null`; saving it again with its items tracks it. A meal whose items carry no nutrients reads the same way, whatever its own figures say: a server from before nutrients that edits the items leaves the meal's total behind. A day's `miss` counts meals lacking a nutrient fully or partly, so a figure with a `miss` reads "at least". A restored file's nutrients are never read.

## Calories burned

kcal = MET × kg × hours, rounded to the nearest 10. MET comes from one 2024 Adult Compendium activity per kind, sport and effort (`src/data/activities.v2.json`). The weight is the latest entry on or before the workout's day; with none there is no estimate. The estimate is stored with the workout, so a later weight doesn't change it; editing the workout works it out again.

Sets and reps never change it. One exception picks another row: a Gym workout whose exercises are all `bodyweight` uses Calisthenics, 02024 light 2.8 / 02022 moderate 3.8 / 02020 vigorous 7.5 (SNW-120 6.2), instead of 02054 / 02061 / 02050. No exercises, or any one weighted or on a machine, keeps the Gym rows; other kinds ignore exercises. The variant rows come after every plain row, so an app that takes the first match on kind, sport and effort (0.2.0) still gets the plain row.

## Exercises

SNW-120. A workout's `exercises` holds one entry per exercise (the same key twice is 400), each with its sets; counted one of three ways, its `measure`:

| `measure` | A set holds | Best set | Volume |
|---|---|---|---|
| `reps` | `reps` 1–1,000, optional added `weightG` 1–300,000 | most reps without added weight | total reps without added weight |
| `weight` | `reps` and `weightG` 0–500,000 (0 = the bar) | heaviest, a tie to more reps | Σ reps × grams |
| `time` | `seconds` 1–7,200, optional added `weightG` | longest without added weight | total seconds without added weight |

Any other field on a set is 400. Up to 20 exercises, 20 sets each and 100 in all; at least one set each. Best set and volume are `services/exerciseMath.ts`, checked by `services/exercises.cases.json` (shared with the app later).

Where an entry's `name`, `measure` and `bodyweight` come from (`services/exercises.ts`, one rule for create, edit and restore): on an edit, the workout's own stored entry for that key; else the built-in list; else your own exercise. A `measure` that differs is 400 `"Push-ups" is counted in reps`. An `m:` key the account doesn't have needs `name` and `bodyweight` (not needed for `weight`, which can't be bodyweight) and is created with the workout, in the same transaction, counting toward the 200; any other unknown key is 400 "We don't know that exercise". Another user's own key is unknown to you.

Reads (`services/exerciseReads.ts`): GET `/exercises/stats` and GET `/exercises/:key/history` are built in Node from one projected read of your Gym, Yoga and Other workouts with exercises (exercises left on a workout edited to another kind are kept but not counted; history reads on the partial index, stats on `userId_1_day_-1`), because best set depends on the measure. A session counts only in the exercise's current measure. Nothing is stored; a heavy 5 years is about 1 MB read.

## Scripts

| Script | What |
|---|---|
| `npm run dev` | Standalone server on `SNW_PORT` (7020), 127.0.0.1 outside production |
| `npm test` | All tests, on an in-memory replica set, `snack-n-sweat-test-*` databases |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | `dist/` for the host (`noEmitOnError`) |
| `npm run foods -- --fndds <surveyDownload.json> --sr <sr_legacy.json>` | Builds `src/data/foods.v2.json` from the USDA downloads (never checked in) and the hand-made files, `nutrientFills.json` included. Fails on any check, including a kcal per 100 g that differs from the table before. `-- --check` checks the checked-in table only. |
| `npm run seed` | Dry run; `-- --write` writes `demo@snack-n-sweat.test`. Refuses production. |
