# Build & shipping guide

How this project runs, and how to get new code onto the iPhone.

There is no paid Apple Developer account. The app reaches the phone by
**sideloading**: an unsigned `.ipa` is built on the Mac, then SideStore re-signs
it on-device with a free Apple ID certificate. Everything below follows from
that constraint.

---

## 1. What runs where

| Piece | Where it runs | Notes |
| --- | --- | --- |
| API (`apps/api`) | Render — `https://save-n-spend.onrender.com/api/v1` | Free tier, so the first request after idle takes about 35 s to cold-start, and up to ~50 s on a bad day. Not a bug — the app shows a waking screen for it. See [Cold-start gate](architecture.md#cold-start-gate). |
| Database | MongoDB Atlas, one cluster, two databases | `save-n-spend-dev` and `save-n-spend-prod`. See §5. |
| Mobile app (`apps/mobile`) | iPhone, sideloaded via SideStore | Also runs in the iOS Simulator and Expo Go. |
| Shared types (`packages/types`) | Compile-time only | npm workspace, `@save-n-spend/types`. |

Node is pinned to **24.20.0** via [`mise.toml`](../mise.toml). Expo 54's Metro
needs Node 20+ for `Array.prototype.toReversed`. A plain shell may resolve an
older Node and fail with `configs.toReversed is not a function` — prefix with
`mise exec node@24.20.0 --` if that happens.

---

## 2. Day-to-day feature loop

Don't rebuild the `.ipa` to test a change. Iterate on the simulator, where the
turnaround is seconds:

```bash
# terminal 1 — API against the dev database
cd apps/api && npm run dev            # :7019, NODE_ENV=development -> save-n-spend-dev

# terminal 2 — app
cd apps/mobile && npm start -- --localhost   # then press `i` for the simulator
```

With no `.env.development` present, [`lib/api.ts`](../apps/mobile/lib/api.ts)
derives the API host from Metro's `hostUri` and hits `:7019`. That's deliberate —
it means dev automatically talks to your local API, and only Release builds go to
Render.

Outside production the API binds to `127.0.0.1`, so only this machine can reach it —
it holds the dev database. That has one consequence: the app finds the API at Metro's
host, and a plain `npm start` serves from the Mac's LAN address, which a loopback-only
server refuses. Pick one:

- `npm start -- --localhost` — Metro hands out `localhost`, the simulator reaches the API
  there. Preferred, and the form used above.
- `HOST=0.0.0.0 npm run dev` — the API listens on every interface. Needed to reach it
  from a phone on the same Wi-Fi; only do that on a network you trust.

The deployed API is unaffected: `NODE_ENV=production`, or Render's own `RENDER`
variable, keeps the bind on every interface, which Render needs to route traffic in.

**Simulator runtime.** The iOS 27.0 simulator runtime is not always installed. If Metro's `i`
cannot boot a device, boot one from the iOS 26.5 runtime instead
(`xcrun simctl list devices available`, then `xcrun simctl boot <udid>`) and press `i` again.

**Simulator Debug builds with `xcodebuild`.** Sign ad hoc for the simulator destination
(`-destination 'platform=iOS Simulator,id=<udid>' CODE_SIGN_IDENTITY=-`), never
`CODE_SIGNING_ALLOWED=NO`: unsigned, the app has no keychain entitlement, so SecureStore fails
and sign-in shows "Something went wrong on our side". If the branch adds a native module that
`ios/` doesn't have yet, run a clean prebuild (`npx expo prebuild --platform ios --clean`) first;
a copied `ios/` builds without it.

Seed data (`npm run seed` in `apps/api`) gives you:

- `sagnik@email.com` / `sagnik123` — ~1 year of activity
- `bipasha@email.com` / `bipasha123` — ~4 months

The seed is **destructive** and refuses to run against a production database.

---

## 3. Shipping a change to the phone

### Release checklist

Tick these in order for every release. The commands are in [Testing](testing.md); run them
with Node 24.

**Before pushing**

1. `cd apps/api && npm test`, then `npm run test:coverage` (exits 1 under the 80% gate).
2. `cd apps/mobile && npm test`.
3. From the repo root: `npx tsc --noEmit -p apps/api`, `npx tsc --noEmit -p apps/api/scripts`
   and `npx tsc --noEmit -p apps/mobile`.
4. Release-time scripts, from `apps/api` against a local API on the **dev** copy (see
   [Release-time checks](testing.md#release-time-checks-scripts-not-tests)):
   `npm run guard:golden` (record on the old code, compare on the new) and
   `npm run guard:contract -- --label <version>`.
5. Only with Sagnik's OK at the time: `npm run check:invariants -- --db save-n-spend-prod
   --prod-readonly`. Read-only; it must report no problems.

**After pushing**

6. Wait for Render's deploy to finish, then open
   `https://save-n-spend.onrender.com/health`: it must answer `{"ok":true,"db":"connected"}`
   (the first request after a deploy can take ~50 s).
7. Build and install the `.ipa` (below). Open the app **online** first, so its first launch
   talks to the new API before you use it offline.

**Rolling back**

- **API:** in the Render dashboard, roll the service back to the previous successful deploy,
  then check `/health` again. Or revert the commit and push (ask first). The phones keep
  working against the older API only if the installed build needs nothing new from it; if it
  does, roll the app back too.
  Wording can then differ between the phone and the bell for as long as the rollback lasts.
  With the API back on 2.8.1, the phone's own digest banners still say "plus ₹X on trips"
  (2.8.1 already sends `tripExpenses`), while the bell row the 2.8.1 server writes says
  "Spent ₹X" with trips inside it. Both figures are right; only the sentence differs. It goes
  away once the API is forward again, and needs no fix.
- **App:** delete it and install the previous `savenspend-<version>.ipa` through SideStore, as
  below. Data lives in the database, so nothing on the phone is lost beyond what the offline
  queue still held.
- **Data:** neither rollback undoes a write. If the release wrote something wrong, stop and
  look (read-only, `check:invariants`) before anyone changes prod.

### Pushing and building

**Push first, so Render deploys the API before you install.** The sideloaded app talks to the
deployed API, and a build that expects an endpoint or a field the API does not have yet fails in
ways that look like an app bug. Render deploys from the pushed branch, so get the API change onto
it, wait for the deploy to finish (the first request after it can take ~50 s, see
[Cold-start gate](architecture.md#cold-start-gate)), and only then build and install the `.ipa`.
An API change that is not pushed cannot be seen by the phone, whatever the local build contains.

```bash
cd apps/mobile
npm run ipa
```

That's [`scripts/build-ipa.sh`](../apps/mobile/scripts/build-ipa.sh). It runs
`expo prebuild --clean` first when `ios/` is missing, or when `package.json`, `app.json`,
`plugins/*.js` or the root `package-lock.json` changed since the last prebuild
([`scripts/prebuild-stamp.sh`](../apps/mobile/scripts/prebuild-stamp.sh) keeps their hash in
`ios/.prebuild-inputs`). Then it builds Release for device **unsigned**,
wraps the `.app` in `Payload/`, zips it to
`~/Desktop/savenspend-<version>.ipa`, then prints the baked `scheme` and API URL
so you can eyeball them before installing. Override the destination with
`IPA_OUT=/some/dir`.

### Version and build number

Two fields in [`app.json`](../apps/mobile/app.json) carry them, and a release bumps both in one
commit titled `chore(mobile): bump version to X.Y.Z`:

| Field | Now | Used by |
|---|---|---|
| `expo.version` | `2.8.1` | The `.ipa` filename (`build-ipa.sh` reads it with `node -p`), the app's own `X-App-Version` header and error reports (`Constants.expoConfig.version`, in `lib/errorReporting.ts`), and the iOS marketing version. |
| `expo.ios.buildNumber` | `24` | The iOS `CFBundleVersion`. The script does not read it; it is bumped by hand, by one per release. |

A bump, in order:

1. **Write the release notes.** Add the version to the top of `RELEASES` in
   [`data/releaseNotes.ts`](../apps/mobile/data/releaseNotes.ts) with the same version, build
   number and today's date. The app reads only that file. See
   [Release notes](#release-notes).
2. Set `expo.version` and `expo.ios.buildNumber` in `app.json`.
3. `npm test` in `apps/mobile`: it checks the notes (order, highlights, links, no amounts).
4. Commit as `chore(mobile): bump version to X.Y.Z`.

A version with no entry in `RELEASES` still runs; it just shows no sheet and no NEW tag.

`eas.json` is not part of this flow: the sideload route never uses EAS builds, and its
`appVersionSource: "remote"` and `autoIncrement` apply only to a cloud `production` build.

There is no Info.plist to sync by hand: `ios/SavenSpend/Info.plist` is written from `app.json`
at prebuild, and a bump changes `app.json`, so the next `npm run ipa` runs a clean prebuild
before it builds.

The API deploys to Render from the pushed branch. Render is configured in its dashboard (there is no `render.yaml`), so the trigger is not visible from the repo — confirm the deploy finished in the dashboard before installing a build that needs a new endpoint.

### Release notes

Settings › What's new lists every version, and the first open after an update shows a
sheet with the new version's highlights. Both read `RELEASES` in
[`data/releaseNotes.ts`](../apps/mobile/data/releaseNotes.ts), bundled with the app, newest
first.

- **Group by what the user sees:** `new`, `improved`, `fixed`. Order within a release is the
  order shown.
- **Split each note** into `title`, its first sentence with its full stop or colon, and
  `detail`, the rest. The sheet and the timeline show only the title.
- **No amounts.** No ₹ figures, examples or thresholds. A masked "₹ ••••" is fine.
- **No times.** Name the period ("daily", "each month"), never the hour something runs.
- **`highlight: true` on at most 3 notes.** Unmarked, a release shows its first three new notes.
- **`link` only to a screen that exists today**, as an expo-router href (`/trips`,
  `/bills?suggestions=1`). The test fails on a link with no file under `app/`.
- **`quiet: true`** for a version that only changed things behind the scenes. It keeps its
  timeline entry, with no highlights, no NEW tag and no sheet.
- **Leave out what users can't notice**, such as server-side checks they could never reach
  from the app.

### The Node version reaches further than the shell

`expo prebuild` writes `ios/.xcode.env.local` from whatever `command -v node`
resolved to at the time, and Xcode's script phases source that file. So an `ios/`
generated from a shell on Node 18 keeps bundling with Node 18 no matter how the
build is launched — `mise exec node@24.20.0 -- npm run ipa` does not fix it — and
fails ten minutes in with `configs.toReversed is not a function`. `npm run ipa`
now checks both the PATH Node and the baked one up front and stops. Either fix
the one line in `ios/.xcode.env.local` or re-run prebuild with Node 24 active.

Then, on the phone:

1. **AirDrop** the `.ipa` from the Desktop to the iPhone → *Save to Files*.
2. **Delete the old app** from the Home Screen first — the free Apple ID allows
   only 3 sideloaded apps.
3. Open **LocalDevVPN** and connect. SideStore cannot install without it.
4. **SideStore → My Apps → `+`** → pick the `.ipa` from Downloads.

Unsigned is intentional. SideStore strips and replaces any signature, so signing
locally would be wasted work — and without a paid account there's no
distribution certificate to sign with anyway.

### Keeping it alive

Free certificates expire after **7 days**. Open SideStore with LocalDevVPN
connected and tap the day counter in *My Apps* to refresh. Miss the window and
the app won't launch until you refresh it — no data is lost.

The Windows laptop was only ever needed to bootstrap SideStore itself over USB
(iLoader + iTunes). That's done. You'd only go back to it after a full device
restore, or if the pairing file goes stale — and the Mac can do both jobs too.

---

## 4. The three build flavours, and why the difference bites

| Flavour | Config loaded | API target |
| --- | --- | --- |
| `npm start -- --localhost` / Expo Go | none | Metro's host (`localhost` with `--localhost`), `:7019` |
| Simulator Release | `.env.production` | Render |
| Device `.ipa` | `.env.production` | Render |

Two consequences worth internalising:

- **`EXPO_PUBLIC_*` is inlined into the JS bundle at build time.** Editing
  [`.env.production`](../apps/mobile/.env.production) does nothing to an
  already-built app; it needs a rebuild. It's also not a secret — it ships in
  plaintext inside the bundle, which is why it's committed.
- **Dev and Release differ in how they handle a JS error.** In dev you get a red
  box. In Release the error goes through `RCTExceptionsManager.reportException`,
  a *void* TurboModule, so it resurfaces as an uncaught Objective-C exception
  and `abort()`s the process — the app dies instantly with a crash log that
  contains no exception message.

  That's how the missing `scheme` bug hid: expo-router calls
  `Linking.createURL()` on first render, which throws in a standalone build with
  no `scheme` in the Expo config. **If a sideloaded build crashes on launch and
  the `.ips` shows only `EXC_CRASH` / `SIGABRT` with no message, reproduce it as
  a Release build on the simulator** — that surfaces the real error:

  ```bash
  cd apps/mobile
  npx expo run:ios --configuration Release
  ```

`apps/mobile/ios/` is **gitignored and regenerated**. Never hand-edit it; the
durable source is [`app.json`](../apps/mobile/app.json), and `expo prebuild`
propagates from there. Anything you patch directly into `Info.plist` is lost on
the next prebuild.

Native changes that `app.json` cannot express live in config plugins under
[`plugins/`](../apps/mobile/plugins), registered in `app.json`, so every prebuild
writes them again:

- [`withSceneLifecycle.js`](../apps/mobile/plugins/withSceneLifecycle.js): the
  `UIApplicationSceneManifest` Info.plist entry, `SceneDelegate.swift`, its
  `project.pbxproj` entry and the `AppDelegate.swift` scene hook. Newer iOS closes an
  app without the UIScene lifecycle right after the splash
  (`UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`), and Expo SDK 54
  has no Scene support of its own.
- [`withPodDeploymentFloor.js`](../apps/mobile/plugins/withPodDeploymentFloor.js): the
  Podfile `post_install` block that raises pod targets below iOS 15.0 to 15.1
  (react-native-svg's `RNSVGFilters` declares 12.4, which Xcode refuses).

These were hand edits to `ios/` until 2.9.1. A clean prebuild for that release
dropped them, and 2.9.1 closed at launch: its Info.plist named
`SavenSpend.SceneDelegate`, but the binary had no such class. `build-ipa.sh` now
reads `UISceneDelegateClassName` from the built app and stops if the binary lacks
that class, so a build like that never becomes an `.ipa`.

---

## 5. Dev vs prod database

[`apps/api/src/config/db.ts`](../apps/api/src/config/db.ts) picks the database:

```ts
if (process.env.DB_NAME) return process.env.DB_NAME;
return process.env.NODE_ENV === 'production' ? 'save-n-spend-prod' : 'save-n-spend-dev';
```

Render sets `NODE_ENV=production` and no `DB_NAME`, so the deployed API — and
therefore the sideloaded app — uses `save-n-spend-prod`, which holds the real
data. Local runs use `save-n-spend-dev`.

**Important**
Never write to `save-n-spend-prod`. Experiment on dev; when you need realistic
data, copy prod into dev with a read-only pass over prod and work on the copy.
The seed script wipes whichever database it reaches, which is why it refuses
anything named `prod`.

The Render service is configured in the dashboard — there is no `render.yaml`,
so its environment is not visible from the repo.

To confirm which database the deployed API is on, check the Render logs for
`MongoDB connected: ... (db: <name>)`.

---

## 6. Push notifications

Push needs three things the rest of the app doesn't. The in-app notification feed
works without any of them — see
[Notifications](architecture.md#notifications) — so nothing below blocks a build.

1. **A native rebuild.** `expo-notifications` has native code. Any build made
   before it was installed will not have it, so run `npm run ipa` (or
   `npx expo prebuild --clean` then `expo run:ios`) once.

2. **An EAS project id.** `getExpoPushTokenAsync` cannot issue a token without
   one, and `app.json` has no `extra.eas.projectId` until you link the project:

   ```bash
   cd apps/mobile
   npx eas init
   ```

   Until then `registerForPush` logs `[push] no EAS project id` and returns
   `null`. That is the designed fallback, not a failure.

3. **A real device.** The iOS Simulator has no APNs registration and can never
   produce a push token. Test the feed, the bell dot, and the badge in the
   simulator; test delivery on hardware.

**Note**
`DISABLE_REMINDERS` must be **unset** on the deployed API or the hourly reminder
job never schedules — and set locally, so a development run cannot claim a
dedupe key that belongs to the deployed instance.

**To verify push end to end**

1. Sideload a build made after `eas init`, sign in, and accept the permission
   prompt.
2. Confirm the token reached the account — the app sends it with
   `PATCH /users/me` on launch.
3. Create a bill due today, then trigger the job on the API rather than waiting
   for the hour to turn:

   ```ts
   // node -e, or a scratch script inside apps/api
   await runReminders(new Date());
   ```

4. The notification should appear on the phone **and** under the bell. If it is
   only under the bell, push is the part that failed — check the API logs for
   `[push]`.

---

## 7. Gotchas checklist

- Run `expo` commands from `apps/mobile`, never the repo root — at the root,
  `expo run:ios` scaffolds a *new* native project and rewrites `package.json`.
- `apps/mobile/build/` is Xcode derived data and reaches ~1.7 GB. Gitignored;
  don't try to commit it.
- `apps/api/.env` holds real credentials and is gitignored. Root `.gitignore`
  matches `.env` and `*.env` but **not** `.env.production` — so a future
  `apps/api/.env.production` would be tracked. Add an explicit rule if you
  create one.
- Bump `expo.version` **and** `expo.ios.buildNumber` in `app.json` for a release; the script reads
  only the version, for the `.ipa` filename. See [Version and build number](#version-and-build-number).
- Write the version's release notes before the bump. See [Release notes](#release-notes).
- Push before you build: the phone talks to the deployed API. See §3.
- Run the [release checklist](#release-checklist) before every push.

---

## 8. The app icon

The sources are **`assets/icon.svg`** (full bleed, opaque — the iOS icon) and
**`assets/glyph.svg`** (transparent — the Android adaptive foreground and the splash
logo). The PNGs beside them are build output that happens to be committed, because
Expo's config can only point at raster files and a fresh clone has to build without
librsvg installed.

```bash
cd apps/mobile
npm run icons          # needs: brew install librsvg
```

Then **prebuild, or the change never reaches the app** — the icon is baked into
`ios/SavenSpend/Images.xcassets/AppIcon.appiconset/` at prebuild time, and
`build-ipa.sh` does not hash the images, so a new icon alone does not trigger a prebuild.
Drop the stamp and the script runs a clean prebuild:

```bash
rm -f ios/.prebuild-inputs
npm run ipa
```

Three constraints worth knowing before editing the artwork:

- **The iOS icon must be opaque and square.** No alpha channel, no rounded corners —
  iOS applies its own squircle mask, and pre-rounding shows dark wedges inside it.
  `build-icons.sh` fails the build if `icon.png` picks up an alpha channel.
- **`glyph.svg` is scaled to 85%** because an Android launcher can crop everything
  outside the central 66% of an adaptive icon. The wrapping transform is the only
  intended difference between the two files; the artwork inside them must stay in
  sync by hand.
- **The ₹ is a `<text>` element**, so rendering needs Arial or Helvetica installed.
  Build-time only — the committed PNGs have no such dependency.

Judge any change at **40–60px**, not at 1024. That is the size the Home Screen
actually draws, and it is where thin strokes and small details disappear.
