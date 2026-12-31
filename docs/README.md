# Save n Spend Developer Guide

Save n Spend is a personal finance tracker for Indian rupees. You record
transactions against accounts, cap spending with per-category monthly budgets,
track recurring bills, and save toward goals. The product ships as an iOS app
backed by a REST API.

This guide is for developers who build, extend, or operate Save n Spend. It
assumes you are comfortable with TypeScript, React Native, and Express.

## Documentation map

| Document | Read it when you want to |
|---|---|
| [Architecture](architecture.md) | Understand how the repository, the API, and the app fit together, and which invariants you must not break — including trips, the derived investment history, the exports, the shared types and the known issues. |
| [API reference](api-reference.md) | Call an endpoint: its path, request body, query parameters, and response shape. |
| [Design system](design-system.md) | Style a screen with the correct tokens, or add a component that matches the rest of the app. |
| [Mobile patterns](mobile-patterns.md) | Add a screen, a bottom sheet, or a period selector, and follow the conventions the existing screens already use. |
| [Insights engine](insights-engine.md) | Highlights — the fifteen rules, the ranking, the cold-start gate, the permanent history, and why there is no LLM. |
| [Shortcuts and Back Tap](native-shortcuts.md) | Reach the app from outside it — Back Tap, the Action Button, Siri — and why widgets are out. |
| [Testing](testing.md) | Run the tests, write an HTTP test against the in-memory database, read the coverage, and know which checks stay release-time scripts. |
| [Shipping](SHIPPING.md) | Build an `.ipa` and get it onto a physical iPhone, and run the app on the simulator against a local API. |
| [To-do](../to-do.md) | See what has shipped, what is open, and the consistency audit of confirmed problems. |

## Prerequisites

Before you start, install the following.

| Requirement | Version | Notes |
|---|---|---|
| Node.js | 24.20.0 | Pinned in `mise.toml`. Run `mise install` if you use mise. |
| npm | 10 or later | Ships with Node 24. The repository uses npm workspaces. |
| MongoDB Atlas cluster | — | Replica set required. The API uses multi-document transactions. |
| Xcode | 16 or later | iOS builds only. See [Shipping](SHIPPING.md). |

## Set up a development environment

**To run Save n Spend locally**

1. Install dependencies from the repository root. npm workspaces links
   `packages/types` into both applications for you.

   ```bash
   npm install
   ```

2. Create `apps/api/.env` with your own values.

   ```
   PORT=7019
   DB_USERNAME=<atlas cluster user>
   DB_PASSWORD=<atlas cluster password>
   JWT_SECRET=<a long random string>
   SALT_ROUNDS=10
   NODE_ENV="development"
   DISABLE_REMINDERS=true
   ```

   **Important**
   `apps/api/.env` holds real credentials and is excluded from version
   control. Never commit it. `NODE_ENV` is what picks the database —
   `production` resolves to `save-n-spend-prod` and anything else to
   `save-n-spend-dev`, both on the same cluster — so leave it `development`
   locally. See
   [Configuration reference](architecture.md#configuration-reference).

   In development the API listens on `127.0.0.1` only (set `HOST=0.0.0.0` to
   open it to your LAN), so it is reachable from the simulator but not from a
   phone. See [Shipping](SHIPPING.md) for how the app finds it.

   `DISABLE_REMINDERS=true` keeps the hourly reminder job from scheduling. Leave
   it on unless you are working on the job itself. The job writes notifications
   and sends push for real, and because it claims a dedupe key when it does, a
   development run that reaches a shared database also stops the deployed
   instance from sending that same reminder. To exercise it, drop the flag and
   call `runReminders(new Date(...))` directly rather than waiting an hour. See
   [Notifications](architecture.md#notifications).

3. Start the API.

   ```bash
   npm run dev:api
   ```

4. Start the mobile app in a second terminal.

   ```bash
   npm start --workspace=apps/mobile -- --localhost
   ```

   The API binds to loopback, and so does Metro: the `start` and `ios` scripts
   preload `scripts/loopback.cjs`, because Expo otherwise listens on every
   network interface even with `--localhost`, and anyone on the same Wi-Fi could
   fetch the app's source. The preload also makes Metro hand out `localhost`,
   which the simulator reaches; `--localhost` says the same and is kept for
   habit. Snack n Sweat's scripts do the same on port 8082. Check with
   `lsof -nP -iTCP:8081 -sTCP:LISTEN`, which should show `127.0.0.1:8081` only.
   A phone on the LAN can't reach a loopback Metro, which is the point; this is
   the same choice [Shipping](SHIPPING.md) lays out, along with the simulator
   workflow.

5. (Optional) Seed the development database with sample data.

   ```bash
   npm run seed --workspace=apps/api
   ```

   **Warning**
   Seeding **deletes every user, account, category, transaction, budget, bill,
   and goal** in the database it connects to, then rebuilds two test users. It
   refuses to run when `NODE_ENV=production` or when the resolved database name
   contains `prod`. Treat that guard as a backstop, not a substitute for
   confirming which database you are pointed at.

## Verify a change

Run the type checker for each workspace you touched, and the tests.

```bash
npx tsc --noEmit --project apps/mobile
npx tsc --noEmit --project apps/api
npm test --workspace=apps/api
npm test --workspace=apps/mobile
```

The suites are `node:test` and `node:assert/strict`. The API suite runs its unit tests
and its HTTP tests (the real app against an in-memory MongoDB replica set, never Atlas)
and reports line coverage by folder; `npm run test:coverage` also enforces the 80% gate.
`tsconfig.build.json` keeps test files out of `dist/`, so nothing test-related ships to
Render. How the harness works, how to write a test and which checks stay release-time
scripts: [Testing](testing.md).

A release build hides JavaScript errors behind a bare `EXC_CRASH`/`SIGABRT`
with no message, so reproduce runtime problems in a release configuration
before you build an `.ipa`. See [Troubleshoot a launch
crash](SHIPPING.md) for the procedure.
