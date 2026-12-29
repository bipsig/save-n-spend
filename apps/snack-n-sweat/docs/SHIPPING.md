# Shipping Snack n Sweat

Snack n Sweat ships on its own version line (0.1.0, build 1), bundle id `com.bipsig.snacknsweat`, scheme `snacknsweat`, Xcode scheme `SnacknSweat`. Save n Spend's release flow is not affected.

## Server first

1. Merge and push the snw-api changes; Render deploys the one service that hosts both apps.
2. Snack n Sweat only answers on Render once `SNW_ENABLED=true` and its `SNW_*` settings are set there (design 13, steps 6 and 7). Until then every `/snw` path answers 503 `paused` and the app says "Snack n Sweat is paused".
3. Check `https://save-n-spend.onrender.com/snw/health`.

## Build the ipa

```
cd apps/snack-n-sweat
mise exec node@24.20.0 -- npm run ipa
```

- Writes `~/Desktop/snacknsweat-<version>.ipa` (`IPA_OUT` to put it elsewhere, `DERIVED_DATA` for Xcode's build folder, default `build/`).
- Runs `expo prebuild --clean` first when `ios/` is missing, or when `package.json`, `app.json`, `plugins/*.js` or the root `package-lock.json` changed since the last prebuild (`scripts/prebuild-stamp.sh` keeps their hash in `ios/.prebuild-inputs`). `ios/` is generated and not tracked: the name, bundle id, version, build number and every Info.plist value come from `app.json`. After changing the icons, run `npx expo prebuild --platform ios --clean`.
- Release reads `.env.production`, which sets `EXPO_PUBLIC_API_URL=https://save-n-spend.onrender.com/snw/api/v1`.
- Check the printout: bundle `com.bipsig.snacknsweat`, the version and build, scheme `snacknsweat` (a missing scheme crashes the app on launch), and the API URL.

Icons: `npm run icons` renders `assets/icon.png` and `assets/splash-icon.png` from the SVGs beside them (needs `brew install librsvg`).

## Version bumps

Only when asked. Change `expo.version` and `expo.ios.buildNumber` in `app.json` and commit `chore(snw): bump version to X.Y.Z`. There is no tracked Info.plist to sync: prebuild writes it from `app.json`.

## Install on the phone

1. SideStore > My Apps must show a free slot (SideStore, Save n Spend and Snack n Sweat take all 3 on a free account).
2. AirDrop the ipa, then SideStore > + > pick it. The first install registers one App ID of the 10 per 7 days; later installs and refreshes reuse it.
3. Every 7 days, SideStore's Refresh All covers both apps.

## Roll back

1. `SNW_ENABLED=false` on Render: the app shows "paused", nothing of snw-api loads, no data is touched.
2. `git revert` the snw-api change and push.
3. A new ipa only when the app's own code is the problem. Deleting the app frees the slot at once.
