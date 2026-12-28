# Snack n Sweat app

The Expo app for Snack n Sweat: food, workouts, weight and water for yourself. Its own app, ipa, icon, palette and accounts, beside Save n Spend in this repository. It shares no code with Save n Spend (`apps/mobile`): it copies patterns, never imports (checked by `lib/boundary.test.ts`).

The API it talks to is `apps/snw-api` (its own docs live there); the wire types come from `packages/snw-types` (`@snack-n-sweat/types`, types only, shared with the API), and the food search is a verbatim copy of `apps/snw-api/src/data/findFood.ts` in `lib/api/data/findFood.ts`. Change the two copies together.

## Run it

```
cd apps/snack-n-sweat
mise exec node@24.20.0 -- npm start
```

Metro runs on 8082 (Save n Spend's 8081 is left alone). The app talks to `EXPO_PUBLIC_API_URL` when it is set, else to the host Metro serves from on port 7020, where `apps/snw-api`'s standalone server listens in dev. To use another port: `EXPO_PUBLIC_API_URL=http://127.0.0.1:<port>/snw/api/v1 npm start`.

A Debug build for the simulator: `npx expo prebuild --platform ios`, then `npm run ios` (or `xcodebuild` with `RCT_METRO_PORT=8082`). `ios/` is generated and not tracked; every Info.plist value lives in `app.json`.

## Checks

- `npm test`: `node --test` over `lib/**/*.test.ts` through this app's own ts-node (`test/node.ts` maps `@/` and lets a test fake a native module).
- `npm run typecheck`: `tsc --noEmit`.

## Layout

| Path | What |
|---|---|
| `app/` | expo-router screens: `(auth)` Welcome, sign-up, sign-in; `(app)` the signed-in screens, with `(tabs)` Today, Food, Progress, More |
| `components/` | `ui` primitives in Save n Spend's prop API, `shell` (wake gate, headers, status strip), `food`, `rows`, `sheets`, `today`, `account` |
| `lib/api/` | the client (token, one refresh, envelope, saved copies), errors, the contract and findFood copies |
| `lib/food/`, `lib/workout/` | the rule parser, meal rows and kcal, drafts; the burned estimate and weights. Pure and tested |
| `lib/tables.ts` | the food and activity tables from GET /foods and GET /activities (ETag, saved copy, daily check) |
| `lib/format/health.ts` | `formatHealth`: every figure, masked in privacy mode |
| `lib/notice.ts` | the notice, its version and the data-request address (placeholders until Sagnik approves) |
| `store/` | zustand: session, connectivity (offline, paused), wake, settings |
| `theme/` | one dark palette (warm charcoal, coral and amber), dark only like Save n Spend; screens read it with `useColors()` |
| `scripts/` | `build-ipa.sh`, `build-icons.sh` |

## Rules the code keeps

- Every figure goes through `formatHealth`; a component showing one calls `usePrivacyMask()`.
- Times and days are cut in the account's zone (`user.timeZone`), never the phone's.
- Every kcal from the table is worked out on the phone from kcal per 100 g and grams; the burned figure is the server's, the entry screen only previews it.
- Burned kcal is shown beside the food figure and never taken off "left" (D7).
- No figure in a notification (the app sends none), no advice or reward words (`lib/copy.test.ts`).

Shipping: [SHIPPING.md](SHIPPING.md).
