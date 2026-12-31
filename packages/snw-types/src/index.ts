// The wire contract of snw-api: every route's request and reply, the envelope and the error
// codes. Types only, imported with `import type` by apps/snw-api and apps/snack-n-sweat, so
// nothing of this package exists at run time.
//
// Conventions:
// - Base URL `/snw/api/v1`. Liveness is `GET /snw/health` (outside the envelope).
// - `Authorization: Bearer <accessToken>` on every route except GET /status and /auth/register,
//   /auth/login, /auth/refresh, /auth/logout.
// - Writes marked (I) take an optional `Idempotency-Key` header (`[A-Za-z0-9_-]{1,255}`).
//   Same key and body again: the stored reply, with `Idempotent-Replayed: true`.
// - Ids are Mongo ObjectIds as 24-character hex strings, in `_id`.
// - Integer units: kcal, grams (`...G`), minutes, MET × 10 (`met10`).
// - `DayKey` is `YYYY-MM-DD` cut in the user's time zone. Times are ISO 8601 strings.
// - A 204 has no body. Every other reply is `ApiOk<T>` or `ApiErrorBody`.

export type Id = string;
export type DayKey = string;
export type IsoDateTime = string;

// ── Envelope ──────────────────────────────────────────────────────────────────

export interface ApiOk<T> {
  success: true;
  statusCode: number;
  message: string;
  data: T;
}

export type ApiErrorCode =
  | 'invalid_input'           // 400: the body, query or path failed its rules
  | 'invalid_json'            // 400: the body isn't JSON, or isn't sent as JSON
  | 'invalid_reference'       // 400: a body field names something that isn't one of yours
  | 'wrong_password'          // 400: change-password or DELETE /me with the wrong password
  | 'unauthenticated'         // 401: no token, a bad, expired or rotated one, the user is gone, or the account is closed
  | 'invalid_credentials'     // 401: wrong email or password at sign-in
  | 'consent_update_required' // 403: a newer notice is out; PUT /consent before data routes
  | 'not_found'               // 404: the id or key in the URL is malformed, missing or someone else's
  | 'route_not_found'         // 404: no such route or method
  | 'duplicate'               // 409: a unique value already exists (an email at sign-up, a clientId)
  | 'conflict'                // 409: the thing's current state doesn't allow this
  | 'limit_reached'           // 409: a count cap (30 usual meals, 500 own figures, 50 meals a day, ...)
  | 'idempotency_in_progress' // 409: a request with this Idempotency-Key is still running
  | 'body_too_large'          // 413
  | 'idempotency_mismatch'    // 422: this Idempotency-Key was used with a different body
  | 'rate_limited'            // 429, with Retry-After
  | 'internal'                // 500
  | 'paused';                 // 503: Snack n Sweat is switched off or its database isn't ready

export interface ApiIssue {
  /** Dotted path as the client sent it: `items.2.grams`. */
  path: string;
  message: string;
}

export interface ApiErrorBody {
  success: false;
  statusCode: number;
  code: ApiErrorCode;
  /** One plain sentence, safe to show as is. Never carries a figure, food name or email. */
  message: string;
  issues?: ApiIssue[];
  data: null;
  /** The request's reference, also in the `X-Request-Id` header. */
  requestId: string | null;
}

export type ApiReply<T> = ApiOk<T> | ApiErrorBody;

/** A page of a list. `page` is 1-based; `limit` defaults to 50, at most 100. */
export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  hasNextPage: boolean;
  total: number;
}

export interface PageQuery {
  page?: number;
  limit?: number;
}

// ── Shared values ─────────────────────────────────────────────────────────────

export type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
/** Who read the meal: the on-device model, the rule parser, the dish picker, or a usual meal. */
export type MealParser = 'model' | 'rules' | 'picker' | 'usual';
/** Where an item's kcal came from: the USDA table, our recipe, the model's rough guess, the user's own figure. */
export type ItemSource = 'usda' | 'recipe' | 'guess' | 'mine';
export type WorkoutKind = 'walk' | 'run' | 'cycle' | 'gym' | 'yoga' | 'swim' | 'sport' | 'other';
export type Sport = 'badminton' | 'cricket' | 'football' | 'tennis' | 'table_tennis' | 'basketball' | 'volleyball';
export type Effort = 'easy' | 'moderate' | 'hard';

/** The 33 tracked nutrients besides kcal (SNW-67), in the food table's `n` order. */
export type NutrientKey =
  | 'prot' | 'carb' | 'fat' | 'fib' | 'sug' | 'sat' | 'na' | 'chol'
  | 'mufa' | 'pufa' | 'ca' | 'fe' | 'mg' | 'p' | 'k' | 'zn' | 'cu' | 'se'
  | 'va' | 'vc' | 'vd' | 've' | 'vk' | 'b1' | 'b2' | 'b3' | 'b6' | 'fol' | 'b12' | 'chln'
  | 'caf' | 'alc' | 'h2o';
export type NutrientUnit = 'g' | 'mg' | 'µg';
/** Values in 1/1000 of the nutrient's unit (12.3 g protein is 12300). A key that's absent is not known, never 0. */
export type Nutrients = Partial<Record<NutrientKey, number>>;
/** Per nutrient, how many items (on a meal) or meals (on a day) lack it fully or partly. Absent = none. */
export type NutrientMiss = Partial<Record<NutrientKey, number>>;
/** Why an item has no nutrients: kcal typed by hand, the model's rough guess, or no figures for its food. */
export type NutrientUntracked = 'edited' | 'guess' | 'noFigures';
export interface NutrientInfo {
  key: NutrientKey;
  name: string;
  unit: NutrientUnit;
  /** 1 Main, 2 Vitamins, minerals and more. */
  tier: 1 | 2;
  /** Decimals to show in the unit. */
  digits: number;
}

/** SNW-113. `reach`: a day meets the target at or over it ("18 g to go", then "Reached").
 *  `limit`: at or under it ("58 g left", then "12 g over"). */
export type TargetKind = 'reach' | 'limit';
/** One kind per key in a `nutrientTargets` map, and no other key. */
export type TargetKinds = Partial<Record<NutrientKey, TargetKind>>;

export interface Consent {
  givenAt: IsoDateTime;
  noticeVersion: number;
  adult: true;
}

/** Every goal is optional; null means not set. */
export interface Goals {
  /** 1,000 to 5,000, in steps of 50. */
  kcalTarget: number | null;
  /** 0 to 14. */
  workoutsPerWeek: number | null;
  /** 20,000 to 400,000. */
  targetWeightG: number | null;
  /** 0 to 20. */
  waterGlasses: number | null;
}

export interface User {
  _id: Id;
  email: string;
  name: string | null;
  /** IANA zone, e.g. `Asia/Kolkata`. */
  timeZone: string;
  /** When the account was made. */
  since: IsoDateTime;
  /** The first day with history in the user's zone: the day the account was made, or its first
   *  meal's day when older (restored history). Sent by GET and PATCH /me only. */
  firstDay?: DayKey;
  consent: Consent;
  goals: Goals;
  /** Read meals with the on-device model when the phone has it. */
  useModel: boolean;
  /** The user's own daily nutrient targets (SNW-67), in 1/1000 of each unit. A key that's absent has no target. */
  nutrientTargets: Nutrients;
  /** SNW-113: a kind for every key in `nutrientTargets` (the nutrient's default when none was
   *  saved), `{}` with no targets. Absent from a server before it: read each target as its
   *  nutrient's default, and send PUT /nutrient-targets the plain map. */
  nutrientTargetKinds?: TargetKinds;
}

// ── 4.1 Accounts and tokens ───────────────────────────────────────────────────

export interface TokenPair {
  /** JWT, 1 hour. */
  accessToken: string;
  /** Opaque, 30 days, rotated on every refresh: send the new one next time. */
  refreshToken: string;
}

export interface ConsentInput {
  noticeVersion: number;
  adult: true;
  agree: true;
}

/** POST /auth/register → 201 AuthReply. */
export interface RegisterBody {
  email: string;
  /** 8 to 128 characters. */
  password: string;
  name?: string;
  timeZone: string;
  consent: ConsentInput;
}

/** POST /auth/login → 200 AuthReply. */
export interface LoginBody {
  email: string;
  password: string;
}

export interface AuthReply extends TokenPair {
  user: User;
  /** False when a newer notice is out: show it before anything else. */
  consentCurrent: boolean;
}

/** POST /auth/refresh → 200 TokenPair. A rotated token sent again signs out every phone. */
export interface RefreshBody {
  refreshToken: string;
}

/** POST /auth/logout → 204. Ends that phone's session; unknown tokens are fine. */
export interface LogoutBody {
  refreshToken: string;
}

/** POST /auth/change-password → 200 TokenPair; every other session is signed out. */
export interface ChangePasswordBody {
  currentPassword: string;
  newPassword: string;
}

/** GET /me → 200 MeReply. */
export interface MeReply {
  user: User;
}

/** PATCH /me (I) → 200 MeReply. */
export interface MePatchBody {
  name?: string | null;
  timeZone?: string;
  useModel?: boolean;
}

/** PUT /consent (I) → 200 ConsentReply. */
export type ConsentBody = ConsentInput;
export interface ConsentReply {
  consent: Consent;
}

/**
 * DELETE /me → 204. Closes the account, as Save n Spend does: every session and access token
 * ends and nothing is erased. Signing in again with the same email and password reopens it.
 */
export interface DeleteMeBody {
  password: string;
}

// ── 4.2 Data routes ───────────────────────────────────────────────────────────

/** GET /status (no auth) → 200 StatusReply. */
export interface StatusReply {
  available: boolean;
  currentNotice: number;
}

/** PUT /goals (I) → 200 GoalsReply. */
export type GoalsBody = Goals;
export interface GoalsReply {
  goals: Goals;
}

/**
 * PUT /nutrient-targets (I) → 200 NutrientTargetsReply. Replaces the targets with the keys sent;
 * a key left out has no target, and loses its kind. Each is above 0 and under a ceiling that only
 * catches typos. Its own route, so an older app's PUT /goals (which replaces all four goals) never
 * touches them.
 *
 * Two shapes (SNW-113). The plain map is an older app's: each target keeps its stored kind, and a
 * new one takes its nutrient's default. `{ targets, kinds }` sets kinds too; a key in `kinds` with
 * no target is a 400, and a target left out of `kinds` keeps its stored kind or takes the default.
 * Send the second shape only when GET /me carried `nutrientTargetKinds`: an older server refuses it.
 */
export type NutrientTargetsBody = Nutrients | { targets: Nutrients; kinds: TargetKinds };
export interface NutrientTargetsReply {
  nutrientTargets: Nutrients;
  /** SNW-113: a kind for every target. Absent from a server before it. */
  nutrientTargetKinds?: TargetKinds;
}

// Meals

export interface MealItem {
  name: string;
  /** `fdc:<id>`, `recipe:<id>` or `mine:<key>`; null for a rough guess. */
  foodId: string | null;
  source: ItemSource;
  /** How many units; 0.5 for half. */
  qty: number;
  unit: string;
  grams: number;
  kcal: number;
  /** Worked out by the server when the meal is saved; never sent. Null on a meal saved before nutrients. */
  nutrients?: { n?: Nutrients; untracked?: NutrientUntracked } | null;
}

/** An item as the phone sends it: the server refuses `nutrients` (400). */
export type MealItemBody = Omit<MealItem, 'nutrients'>;

/** A meal's nutrients: the sum of its items' known values, and per nutrient how many items lack it. */
export interface MealNutrients {
  n: Nutrients;
  miss: NutrientMiss;
}

export interface Meal {
  _id: Id;
  /** Cut by the server from `eatenAt` in the user's zone. */
  day: DayKey;
  eatenAt: IsoDateTime;
  slot: Slot;
  /** The text as typed, at most 300 characters. */
  text: string | null;
  parser: MealParser;
  /** 1 to 20. */
  items: MealItem[];
  /** The sum of the items, worked out by the server. */
  kcal: number;
  /** Worked out by the server. Null (or absent, from a server before nutrients) means not tracked. */
  nutrients?: MealNutrients | null;
  clientId: string;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** POST /meals (I) → 201 MealReply. A repeat `clientId` is 409 duplicate. */
export interface MealBody {
  /** The phone's own id for this meal, 8 to 64 of `[A-Za-z0-9_-]`. */
  clientId: string;
  eatenAt: IsoDateTime;
  slot: Slot;
  text?: string | null;
  parser: MealParser;
  items: MealItemBody[];
  /** When logged from a usual meal: counts a use of it. */
  usualMealId?: Id;
}

/** PATCH /meals/:id (I) → 200 MealReply. */
export type MealPatchBody = Partial<Omit<MealBody, 'clientId' | 'usualMealId'>>;

export interface MealReply {
  meal: Meal;
}

/** GET /meals?from&to (at most 92 days, both DayKeys, inclusive) → 200 Page<Meal>, newest first. */
export interface MealsQuery extends PageQuery {
  from: DayKey;
  to: DayKey;
}

// DELETE /meals/:id → 204.

export interface UsualMeal {
  _id: Id;
  name: string;
  items: MealItem[];
  kcal: number;
  uses: number;
  lastUsedAt: IsoDateTime | null;
}

/** GET /usual-meals → 200 ListReply<UsualMeal>, most recently used first. */
export interface ListReply<T> {
  items: T[];
}

/** POST /usual-meals (I) → 201 UsualMealReply. Either items, or a logged meal to copy. */
export type UsualMealBody = { name: string; items: MealItemBody[] } | { name?: string; fromMealId: Id };
export interface UsualMealReply {
  usualMeal: UsualMeal;
}

// DELETE /usual-meals/:id → 204.

/** A user's own figure for a dish. `key` is the normalised dish name. */
export interface MyFood {
  key: string;
  label: string;
  unit: string;
  grams: number | null;
  kcalPerUnit: number;
  /** The Main nutrients for one unit, as on a pack label, in 1/1000 units. Null when none was typed; an absent key wasn't typed (not 0). */
  nutrientsPerUnit: OwnNutrients | null;
  updatedAt: IsoDateTime;
}

/** The nutrients an own figure can carry: the Main ones a pack label shows. */
export type OwnNutrientKey = 'prot' | 'carb' | 'fat' | 'fib' | 'sug' | 'sat' | 'na' | 'chol';
export type OwnNutrients = Partial<Record<OwnNutrientKey, number>>;

/** GET /my-foods → 200 ListReply<MyFood>. */
/** PUT /my-foods/:key (I) → 200 MyFoodReply. `key`: 1 to 80 of lower-case letters, digits, spaces and hyphens. */
export interface MyFoodBody {
  label: string;
  unit: string;
  grams?: number | null;
  kcalPerUnit: number;
  /** Left out or null: none. Replaces what was saved, so a new kcal with no nutrients clears them. */
  nutrientsPerUnit?: OwnNutrients | null;
}
export interface MyFoodReply {
  myFood: MyFood;
}

// DELETE /my-foods/:key → 204.

// Workouts

export interface Workout {
  _id: Id;
  day: DayKey;
  at: IsoDateTime;
  kind: WorkoutKind;
  sport: Sport | null;
  /** 1 to 600. */
  minutes: number;
  effort: Effort;
  note: string | null;
  /** The Compendium activity used, e.g. `15030`; null for Other. */
  activityCode: string | null;
  met10: number | null;
  /** The weight the estimate used; null when there was none on or before `day`. */
  weightGUsed: number | null;
  /** The day of that weight entry. */
  weightDayUsed: DayKey | null;
  /** About this many kcal, rounded to 10; null when there's no estimate. */
  kcalBurned: number | null;
  clientId: string;
  /** [] for a workout without exercises. */
  exercises: WorkoutExercise[];
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** How an exercise's sets are counted: reps, reps with weight, or time. */
export type ExerciseMeasure = 'reps' | 'weight' | 'time';

/** One set. Which fields are there depends on the exercise's measure. */
export interface ExerciseSet {
  /** `reps` and `weight`: 1 to 1,000. */
  reps?: number;
  /** `weight`: 0 to 500,000 (0 is the bar or machine at its lightest). `reps` and `time`: added weight, 1 to 300,000. */
  weightG?: number;
  /** `time`: 1 to 7,200. */
  seconds?: number;
}

export interface WorkoutExercise {
  /** A library key (`push_up`) or your own (`m:` and 10 of a-z0-9). */
  key: string;
  /** As it was named when saved, so a rename never rewrites history. */
  name: string;
  measure: ExerciseMeasure;
  /** True when the body is the load (push-ups, plank). Picks the calorie activity. */
  bodyweight: boolean;
  sets: ExerciseSet[];
}

/**
 * What the phone sends for one exercise. For a library key, or one of your own the server has,
 * the server ignores `name` and `bodyweight` and uses its own; `measure` must match. An own key
 * the account doesn't have needs `name` and `bodyweight`, and is created with the workout.
 */
export interface WorkoutExerciseBody {
  key: string;
  name?: string;
  measure: ExerciseMeasure;
  bodyweight?: boolean;
  sets: ExerciseSet[];
}

/** POST /workouts (I) → 201 WorkoutReply. `sport` is required for kind `sport` and refused otherwise. */
export interface WorkoutBody {
  clientId: string;
  at: IsoDateTime;
  kind: WorkoutKind;
  sport?: Sport | null;
  minutes: number;
  effort: Effort;
  /** At most 140 characters. */
  note?: string | null;
  /** Up to 20 exercises, 20 sets each, 100 sets in all; one entry per key. */
  exercises?: WorkoutExerciseBody[];
  /** The routine this workout was started from: its `uses` goes up by one. Gone or not yours: the workout saves and nothing is bumped. */
  routineId?: Id;
}

/**
 * PATCH /workouts/:id (I) → 200 WorkoutReply; the estimate is worked out again. `exercises`
 * present replaces the list (`[]` clears it); absent leaves it as it is.
 */
export type WorkoutPatchBody = Partial<Omit<WorkoutBody, 'clientId' | 'routineId'>>;

export interface WorkoutReply {
  workout: Workout;
}

/** GET /workouts?from&to (at most 92 days) → 200 Page<Workout>, newest first. */
export type WorkoutsQuery = MealsQuery;

// DELETE /workouts/:id → 204.

/**
 * GET /workouts/latest?kind= → 200 LatestWorkoutReply: your newest workout of that kind that has
 * at least one exercise, on or after the day 60 days ago, or null. Feeds Repeat.
 */
export interface LatestWorkoutReply {
  workout: Workout | null;
}

/** A built-in exercise. Keys are never removed or renamed, and keep their measure. */
export interface LibraryExercise {
  key: string;
  name: string;
  aliases: string[];
  group: 'chest' | 'back' | 'shoulders' | 'arms' | 'legs' | 'core' | 'full_body' | 'cardio';
  measure: ExerciseMeasure;
  bodyweight: boolean;
  /** Weight is per dumbbell or kettlebell ("kg each"). */
  each?: boolean;
  /** Done one side at a time; a set's figure is per side. */
  perSide?: boolean;
}

/** GET /exercises → 200 ApiOk<ExerciseTable>, `ETag: "exercises-v<version>"`. */
export interface ExerciseTable {
  version: number;
  exercises: LibraryExercise[];
}

/** One of your own exercises. Its measure and bodyweight never change. */
export interface MyExercise {
  key: string;
  name: string;
  measure: ExerciseMeasure;
  bodyweight: boolean;
  updatedAt: IsoDateTime;
}

/** GET /my-exercises → 200 ListReply<MyExercise>, by name. */
/** PUT /my-exercises/:key (I) → 200 MyExerciseReply: creates it, or renames it (measure and bodyweight must match). */
export interface MyExerciseBody {
  /** 1 to 40 characters, unique among yours, and not a built-in name or alias. */
  name: string;
  measure: ExerciseMeasure;
  bodyweight: boolean;
}
export interface MyExerciseReply {
  myExercise: MyExercise;
}

// DELETE /my-exercises/:key → 204. Past workouts keep its name.

/** A saved list of exercises to start a workout from, the workout twin of a usual meal. */
export interface Routine {
  _id: Id;
  /** 1 to 40 characters. */
  name: string;
  kind: WorkoutKind;
  sport: Sport | null;
  minutes: number | null;
  effort: Effort | null;
  /** As saved, 1 to 20. */
  exercises: WorkoutExercise[];
  uses: number;
  lastUsedAt: IsoDateTime | null;
}

/** GET /routines → 200 ListReply<Routine>, most recently used first, then newest. */
/**
 * POST /routines (I) → 201 RoutineReply: from one of your workouts (kind, sport, minutes, effort
 * and exercises copied; it needs an exercise), or given in full. Up to 20 routines
 * (409 `limit_reached`). Exercises are resolved as on POST /workouts.
 */
export type RoutineBody =
  | { name: string; fromWorkoutId: Id }
  | { name: string; kind: WorkoutKind; sport?: Sport | null; minutes?: number | null; effort?: Effort | null; exercises: WorkoutExerciseBody[] };
/** PATCH /routines/:id (I) → 200 RoutineReply: rename, or replace from one of your workouts. `uses` stays. */
export interface RoutinePatchBody {
  name?: string;
  fromWorkoutId?: Id;
}
export interface RoutineReply {
  routine: Routine;
}

// DELETE /routines/:id → 204.

/** One exercise you have logged, over all your workouts. GET /exercises/stats → 200 ListReply<ExerciseStat>, last done first. */
export interface ExerciseStat {
  key: string;
  /** The current name: the list's, your own exercise's, else the newest workout's. */
  name: string;
  measure: ExerciseMeasure;
  bodyweight: boolean;
  /** Workouts that hold it. */
  sessions: number;
  firstDay: DayKey;
  lastDay: DayKey;
  /** The newest session's sets. */
  lastSets: ExerciseSet[];
  /** Over all time; null when every set carried added weight. On a full tie, the earliest. */
  best: ExerciseSet | null;
  bestDay: DayKey | null;
}

/** GET /exercises/:key/history?from&to: DayKeys, inclusive, at most 1,830 days. */
export interface ExerciseHistoryQuery {
  from: DayKey;
  to: DayKey;
}

/** One workout's sets of one exercise. */
export interface ExerciseSession {
  workoutId: Id;
  day: DayKey;
  at: IsoDateTime;
  sets: ExerciseSet[];
  /** Null when every set carried added weight. */
  best: ExerciseSet | null;
  /** In the measure's unit: rep·grams for `weight`, reps, seconds. */
  volume: number;
}

/** → 200 ExerciseHistory. A key that is not in the list, not yours and in none of your workouts: 404. */
export interface ExerciseHistory {
  key: string;
  name: string;
  measure: ExerciseMeasure;
  /** In the range, newest first, at most 2,000. */
  sessions: ExerciseSession[];
  /** Over all time, not just the range. */
  best: ExerciseSet | null;
  bestDay: DayKey | null;
  /** More than 2,000 sessions in the range; the newest are sent. */
  truncated: boolean;
}

// Weight and water

export interface WeightEntry {
  day: DayKey;
  /** 20,000 to 400,000. */
  weightG: number;
  at: IsoDateTime;
}

/** GET /weights?range=1m|3m|1y|all → 200 WeightsReply, oldest first. */
export type WeightRange = '1m' | '3m' | '1y' | 'all';
export interface WeightsReply {
  items: { day: DayKey; weightG: number }[];
  targetG: number | null;
  /** Absent from a server before milestones (SNW-72). Worked out over every weight since the
   *  start, whatever the range. */
  milestones?: WeightMilestones;
}

/** 1, 2, 3: a quarter, half and three quarters of the way from the start to the target. */
export type MilestoneQuarter = 1 | 2 | 3;

/**
 * Where "the way" to the target weight starts, and which quarters the 7-entry average has
 * reached (SNW-72). `start` is recorded by the server when a target is set (or at the first
 * weigh-in after it); null with no target or no weight. `reached` is empty when the target is
 * less than 2 kg from the start. Once reached, a quarter stays reached.
 */
export interface WeightMilestones {
  start: { day: DayKey; weightG: number } | null;
  reached: { quarter: MilestoneQuarter; day: DayKey }[];
}

/**
 * GET /day/month?month=YYYY-MM (2020-01 to this month in the user's zone) → 200 MonthReply.
 * No kcal: the grid shows none, and a day's screen reads its own (SNW-69).
 */
export interface MonthReply {
  month: string;
  /** Today in the user's zone. */
  today: DayKey;
  /** The first day with history: the account's first day, or its first meal's day when older. */
  since: DayKey;
  kcalTarget: number | null;
  /** Only days with a meal, oldest first. `withinTarget` is the day rule (`dayFacts`): null with
   *  no target, or for today and later. Counted against today's target. */
  days: { day: DayKey; meals: number; withinTarget: boolean | null }[];
}

/** PUT /weights/:day (I) → 200 WeightReply. One a day: a second replaces the first. */
export interface WeightBody {
  weightG: number;
}
export interface WeightReply {
  weight: WeightEntry;
}

// DELETE /weights/:day → 204.

/** PUT /water/:day (I) → 200 WaterReply. 0 to 40 glasses. */
export interface WaterBody {
  glasses: number;
}
export interface WaterReply {
  day: DayKey;
  glasses: number;
}

// Today

/** GET /day?date=YYYY-MM-DD (default today in the user's zone) → 200 DayReply. */
export interface DayReply {
  date: DayKey;
  kcal: { eaten: number; target: number | null };
  /** Shown beside the food figure, never taken off it. `workouts` counts the ones with an estimate. */
  burned: { kcal: number; workouts: number };
  meals: Meal[];
  /** `week` counts Monday to Sunday of `date`'s week. */
  workouts: { today: number; week: number; goal: number | null };
  /** Latest on or before `date`; `change30dG` against the latest on or before 30 days earlier. */
  weight: { latestG: number | null; day: DayKey | null; change30dG: number | null };
  water: { glasses: number; goal: number | null };
  /** Days in a row, ending `date` (or the day before when `date` has nothing yet), with any meal. */
  streakDays: number;
  /** Absent from a server before nutrients. */
  nutrients?: DayNutrients;
}

/**
 * A day's nutrients. `n` sums the meals' known values; `miss` counts, per nutrient, the meals
 * that lack it fully or partly (a meal from before nutrients lacks every one), so a figure with
 * a `miss` reads "at least". `trackedMeals` counts the meals with at least one known nutrient.
 */
export interface DayNutrients {
  n: Nutrients;
  miss: NutrientMiss;
  meals: number;
  trackedMeals: number;
  /** The user's daily targets, in 1/1000 units; an absent key has none. */
  targets: Nutrients;
  /** SNW-113: a kind for every key in `targets`. Absent from a server before it. */
  targetKinds?: TargetKinds;
}

/** GET /nutrients/days?from&to (DayKeys, inclusive, at most 366 days) → 200 NutrientDaysReply. */
export interface NutrientDaysQuery {
  from: DayKey;
  to: DayKey;
}
/** One day with a meal. `untrackedMeals` counts meals with no known nutrient. A nutrient counts
 *  in an average only on a day it is fully known: in `n` and not in `miss`. */
export interface NutrientDay {
  day: DayKey;
  n: Nutrients;
  miss: NutrientMiss;
  meals: number;
  untrackedMeals: number;
}
export interface NutrientDaysReply {
  /** Only days with a meal, oldest first. */
  days: NutrientDay[];
  targets: Nutrients;
  /** SNW-113: a kind for every key in `targets`. Absent from a server before it. */
  targetKinds?: TargetKinds;
}

/** GET /nutrients/top?key&from&to (at most 366 days) → 200 NutrientTopReply: the items that gave
 *  the most of one nutrient over the range, most first, at most 3. Facts only, for "Most from". */
export interface NutrientTopQuery {
  key: NutrientKey;
  from: DayKey;
  to: DayKey;
}
export interface NutrientTopReply {
  /** Items named alike (case aside) are one row; `times` counts the items, `amount` sums their figure. */
  items: { name: string; amount: number; times: number }[];
}

// Weekly review (SNW-66)

/** `full`: a normal week. `first`: the account was made inside it, and it holds nothing from
 *  before that day. `empty`: no meal, workout or weigh-in Monday to Sunday. */
export type WeekState = 'full' | 'first' | 'empty';

export interface WeekWorkout {
  day: DayKey;
  kind: WorkoutKind;
  sport: Sport | null;
  minutes: number;
  effort: Effort;
  kcalBurned: number | null;
  /** SNW-120: how many exercises it holds, 0 for none. Absent from a server before it. */
  exercises?: number;
}

/**
 * GET /review/week?start=YYYY-MM-DD (a Monday, of a week already over in the user's zone) →
 * 200 WeekReview. Worked out on each read from the entries; nothing is stored. Numbers only:
 * the app writes the words, so privacy mode can mask every figure. Fields are only ever added
 * (a later nutrients block among them), so an older app reads a newer reply.
 */
export interface WeekReview {
  week: { start: DayKey; end: DayKey };
  /** The first day counted: `week.start`, or the day the account was made in a first week. */
  from: DayKey;
  state: WeekState;
  /** Today's goals: no goal history is kept. */
  goals: { kcalTarget: number | null; workoutsPerWeek: number | null };
  food: {
    /** Days from `from` to `week.end` with at least one meal. */
    loggedDays: number;
    /** Days from `from` to `week.end`. */
    countedDays: number;
    /** Over the logged days only; null when none is. */
    avgKcal: number | null;
    /** Every day from `from` to `week.end`; `kcal` null means no meal that day. */
    days: { day: DayKey; kcal: number | null }[];
  };
  workouts: {
    count: number;
    minutes: number;
    /** Of the workouts with an estimate; null when none has one. */
    burnedKcal: number | null;
    /** How many have an estimate. */
    estimated: number;
    /** Oldest first. */
    items: WeekWorkout[];
  };
  weight: {
    weighIns: number;
    /** The week's last weigh-in. */
    lastG: number | null;
    lastDay: DayKey | null;
    /** The last weigh-in before the week, up to 28 days back. */
    previousG: number | null;
    previousDay: DayKey | null;
    /** lastG − previousG, when both are there. */
    changeG: number | null;
    /** The week's weigh-in is the account's first one ever. */
    firstEver: boolean;
  };
  /** SNW-67: the days from `from` to `week.end` as GET /nutrients/days gives them, and today's
   *  targets. Absent from a server before it. */
  nutrients?: NutrientDaysReply;
}

// Highlights (SNW-68)

export type HighlightRule =
  | 'weight_milestone'
  | 'workouts_month_best'
  | 'logging_best'
  | 'target_run'
  | 'water_run'
  | 'workout_weeks'
  | 'repeat_meal'
  | 'month_logged'
  | 'exercise_best'
  | 'protein_run'
  | 'fibre_run';

/** How the phone fills a token: `days`, `weeks` and `times` never mask; the rest do. `lift`
 *  (grams), `reps` and `seconds` are a set's figures (SNW-120). */
export type FigureKind = 'days' | 'weeks' | 'times' | 'count' | 'kcal' | 'weight' | 'glasses' | 'lift' | 'reps' | 'seconds';

/** `key` is an exercise key, URI-encoded (an own key's `:` is `%3A`). */
export type HighlightRoute =
  | '/progress?view=days'
  | `/progress?view=days&month=${string}`
  | '/progress?view=weight'
  | `/progress?view=exercises&key=${string}`
  | '/progress?view=nutrients&key=prot'
  | '/progress?view=nutrients&key=fib';

/**
 * A fact about the person's own entries. `title` and `body` carry `{token}`s, each filled on the
 * phone from `figures` through its formatter, so privacy mode masks them; a token with no figure,
 * or a figure of a kind the phone doesn't know, drops the highlight. Words that aren't figures (a
 * meal's items, a month's name) are already in the text.
 */
export interface Highlight {
  ruleId: HighlightRule;
  /** Stable per subject and bucket, so a dismissal holds until something new is true. */
  key: string;
  /** Bigger first. Fixed per rule. */
  rank: number;
  title: string;
  body: string | null;
  figures: Record<string, { kind: FigureKind; value: number }>;
  /** Where a tap goes; null for no tap. A route the phone doesn't know is no tap. */
  route: HighlightRoute | null;
  /** `name` is what the usual meal is saved as. */
  action: { label: string; kind: 'saveUsual'; mealId: Id; name: string } | null;
}

/** GET /highlights → 200 HighlightsReply, ranked, every one that fired; the phone shows two. */
export interface HighlightsReply {
  /** Today in the user's zone: a saved copy of another day isn't shown. */
  date: DayKey;
  highlights: Highlight[];
  /** The account's first 7 days, or fewer than 5 days with a meal: no highlights yet. */
  warmingUp: boolean;
}

// Tables (ETag; send `If-None-Match`, a 304 has no body)

export interface FoodPortion {
  unit: string;
  grams: number;
}

export interface Food {
  /** `fdc:<fdcId>` or `recipe:<slug>`. */
  id: string;
  name: string;
  kcal100: number;
  /** Per 100 g in each nutrient's unit, in `FoodTable.nutrients` order; null = not known. Absent in a v1 table. */
  n?: (number | null)[];
  /** v1 tables only. @deprecated read `n`. */
  p100?: number | null;
  /** v1 tables only. @deprecated read `n`. */
  c100?: number | null;
  /** v1 tables only. @deprecated read `n`. */
  f100?: number | null;
  portions: FoodPortion[];
  source: 'usda' | 'recipe';
  /** Recipes only: what the figure is based on. */
  recipe?: { ingredients: { food: string; g: number }[]; cookedYieldG: number; note: string | null };
}

/** GET /foods → 200 ApiOk<FoodTable>, `ETag: "foods-v<version>"`, gzipped when `Accept-Encoding` names gzip. */
export interface FoodTable {
  version: number;
  /** What each place in a food's `n` holds (from v2). */
  nutrients?: NutrientInfo[];
  foods: Food[];
  /** Alias → food ids (more than one for a combined dish). */
  aliases: Record<string, string[]>;
  /** Unit → usual grams, used when a food has no portion of its own. */
  portions: Record<string, number>;
}

export interface Activity {
  /** The Compendium's 5-digit code. */
  code: string;
  met10: number;
  /** The Compendium's own words. */
  description: string;
  kind: WorkoutKind;
  sport: Sport | null;
  effort: Effort;
  /**
   * `bodyweight`: a Gym workout whose exercises are all bodyweight. Rows with a variant come after
   * every row without one, so a first match on kind, sport and effort finds the plain row.
   */
  variant?: 'bodyweight';
}

/** GET /activities → 200 ApiOk<ActivityTable>, `ETag: "activities-v<version>"`. One plain row per kind, sport and effort, then the variant rows. */
export interface ActivityTable {
  version: number;
  activities: Activity[];
}

// Export

/** GET /export?format=json|csv → a file (`Content-Disposition: attachment`), not the envelope. */
export type ExportFormat = 'json' | 'csv';

/** The JSON file. No internal ids beyond `_id`, no password hash, no session. */
export interface ExportFile {
  exportedAt: IsoDateTime;
  user: Omit<User, '_id'>;
  meals: Omit<Meal, '_id'>[];
  usualMeals: Omit<UsualMeal, '_id'>[];
  myFoods: MyFood[];
  workouts: Omit<Workout, '_id'>[];
  /** Absent in files from before exercises. */
  myExercises?: MyExercise[];
  /** Absent in files from before routines. */
  routines?: Omit<Routine, '_id'>[];
  weights: WeightEntry[];
  water: { day: DayKey; glasses: number }[];
  consentLog: { action: 'given' | 'updated'; noticeVersion: number; at: IsoDateTime }[];
  /** What the meals' `nutrients` keys mean; values are in 1/1000 of each unit. */
  nutrients?: Omit<NutrientInfo, 'digits'>[];
  nutrientsNote?: string;
  /** Where the way to the target weight starts (SNW-72); absent before milestones. */
  targetStart?: { day: DayKey; weightG: number } | null;
}
