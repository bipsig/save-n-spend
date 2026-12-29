# snw-api architecture

Snack n Sweat's API is its own workspace package (`@snack-n-sweat/api`, `apps/snw-api`). It shares one Render process with Save n Spend's API today and can move to its own service later with no code change: the standalone server and the host both mount the same app at `/snw`.

## The request chain

This is the real order, as the code runs it.

```
/snw                                    the app (src/app.ts, export default app)
  cors → helmet → requestLogger → express.json (1 MB; 10 MB for /api/v1/restore) → requireJsonBody
  ├─ GET /health                        liveness, before the database is open
  └─ /api                               routes/router.ts
       ├─ GET /v1/status                outside the gate
       └─ /v1 → snwGate                 503 paused until the database is open
            ├─ /auth/*                  authLimiter | refreshLimiter → validate → authController
            │    └─ /change-password    authLimiter → protect → validate → accountController
            ├─ /me                      protect → (PATCH: requireConsent → validate → withIdempotency)
            │                           (DELETE: authLimiter → protect → validate → deleteMe: closes, never erases)
            ├─ /consent                 protect → validate → withIdempotency
            ├─ GET /export              protect → userLimiter → exportLimiter → validate (no requireConsent: open while a newer notice waits)
            ├─ /diagnostics             client-errors: clientErrorLimiter → validate (no token needed); requests: protect → userLimiter
            ├─ POST /feedback           protect → requireConsent → refuseBlockedReporter → validate → withIdempotency → feedbackLimiter
            ├─ GET /feedback[/:id]      protect → requireConsent → userLimiter → validate
            ├─ /triage/feedback/*       protect → requireTriage (404 unless on SNW_TRIAGE_USER_IDS) → validate
            ├─ POST /restore            protect → requireConsent → restoreLimiter → validate → withIdempotency → restoreService (one transaction)
            └─ data routes              dataRoute = protect → userLimiter → requireConsent
                                        → validate → withIdempotency (writes) → controller → service → model
                 └─ GET /foods          dataRoute → foodsLimiter → the table, read once (ETag, 304)
  routeNotFound → errorHandler          snw-api's own, so a /snw error never reaches the host's
```

- `protect` reads the user once per request (revocation cut-off and notice version) and sets `req.snwUser`, never Save n Spend's `req.user`.
- `validate` makes object bodies strict, drops unknown query keys and turns a bad path into a 404. It passes zod's error map per parse: `z.config` and `setErrorMap` are global to the one zod copy both apps load, so setting them would change Save n Spend's messages.
- `withIdempotency` claims the key before the handler runs. `inTransaction` marks the claim committed inside the write's own transaction, so a write that landed is never run twice.

## Layers

`routes/v1/*Routes.ts` → `controllers/*Controller.ts` (read `req.valid`, shape the reply) → `services/*` (rules, totals, estimates) → `models/*` (each built with `snwConnection.model`). Schemas in `schemas/`, the wire types in `@snack-n-sweat/types` (`packages/snw-types`), caps and notice version in `constants.ts`.

## Isolation from Save n Spend

| Where | How |
|---|---|
| Database | `config/db.ts`: its own `mongoose.createConnection()`, pool of 5. The name guard allows only `snack-n-sweat-dev`, `snack-n-sweat-prod` (with `NODE_ENV=production` only) and `snack-n-sweat-test-*`. It checks before connecting and checks the server's own answer after. `SNW_MONGO_URI` is accepted only on 127.0.0.1 or localhost. |
| Models | Only on `snwConnection`, each with an explicit collection name that starts with `snw_` (`snw_users`, `snw_meals`, ...), so a model bound to the wrong connection can never land in a Save n Spend collection. A test fails on any `mongoose.model` or `mongoose.connect` under `src/`, on a model off `snwConnection`, and on a collection name without the prefix. |
| Imports | A test fails on any import of `apps/api`, `apps/mobile`, `apps/snack-n-sweat` or `@save-n-spend/*`. |
| Tokens | Another secret (at least 32 bytes, never `JWT_SECRET`, checked at load) and a required audience. |
| Middleware | Its own logger, body parser, limiters, 404 and error handler, mounted before Save n Spend's. |
| Work | Everything runs inside a request: no timers, jobs or listeners. Export streams per collection with a cursor. |
| Load | `src/app.ts` throws on import when the settings are unusable, so a host that loads it inside a try/catch can mount a 503 stub instead. `src/index.ts` keeps `createSnwApp()` for the host shim; it returns the same app. `connectSnwDB({ retryForever: true })` never rejects. |

## Tests

`npm test` runs `test/**/*.test.ts` and `src/**/*.test.ts` with `node:test` on one in-memory replica set (`test/globalSetup.cjs`). Each file gets its own `snack-n-sweat-test-*` database, dropped at the end. `test/env.ts` removes every Atlas setting first. `test/harness.ts` mounts the app at `/snw` on a free 127.0.0.1 port, and `api.user()` signs a user up through the API.

## Delete account and erase

DELETE `/me` never erases: it closes the account (`deactivatedAt`, `tokensValidAfter`, every session gone) and keeps the data, as Save n Spend does, and signing in again reopens it. `services/eraseService.ts` is for the dev seed and for an erase asked for through the data-requests address; no route calls it. It lists every collection that holds a user's data (`ERASED_COLLECTIONS`, reports in `snw_feedback` included) and the two kept on purpose (`KEPT_COLLECTIONS`: `snw_consentlogs` and `snw_requestlogs`). A test fails when a model with `userId` is in neither list.
