#!/usr/bin/env bash
# Build an UNSIGNED .ipa of Snack n Sweat for sideloading via SideStore. A copy of Save n
# Spend's script with Snack n Sweat's scheme and file name; Save n Spend's is not shared.
#
# Unsigned is deliberate: SideStore re-signs with your free Apple ID cert on the device.
#
# Run from apps/snack-n-sweat:  npm run ipa
set -euo pipefail

cd "$(dirname "$0")/.."

SCHEME="SnacknSweat"
APP="$SCHEME.app"
VERSION=$(node -p "require('./app.json').expo.version")
OUT="${IPA_OUT:-$HOME/Desktop}/snacknsweat-$VERSION.ipa"
DERIVED="${DERIVED_DATA:-build}"
PRODUCT="$DERIVED/Build/Products/Release-iphoneos/$APP"

# Expo 54's Metro needs Node 20+. Checked here rather than left to fail ten minutes into
# Xcode's bundling phase as "configs.toReversed is not a function".
require_node_20 () {
  local node_bin="$1" where="$2"
  local major
  major=$("$node_bin" -p "process.versions.node.split('.')[0]" 2>/dev/null) || major=0
  [ "$major" -ge 20 ] && return 0
  echo "Node $("$node_bin" -v 2>/dev/null || echo '?') is too old for Expo's bundler ($where)." >&2
  echo "mise.toml pins 24.20.0. Retry with:  mise exec node@24.20.0 -- npm run ipa" >&2
  exit 1
}

require_node_20 "$(command -v node)" "on PATH"

# `ios/` is gitignored and regenerated from app.json (Info.plist values included). A native
# module added to package.json, or an app.json change, only reaches the build through a fresh
# prebuild; Podfile.lock is written by its pod install, so anything newer has not been built in.
PREBUILD_WHY=""
if [ ! -d ios ]; then
  PREBUILD_WHY="ios/ missing"
elif [ package.json -nt ios/Podfile.lock ]; then
  PREBUILD_WHY="package.json is newer than ios/Podfile.lock (a native module may be missing)"
elif [ app.json -nt ios/Podfile.lock ]; then
  PREBUILD_WHY="app.json is newer than ios/Podfile.lock"
fi
if [ -n "$PREBUILD_WHY" ]; then
  echo "==> $PREBUILD_WHY, running a clean prebuild"
  npx expo prebuild --platform ios --clean
fi

# Prebuild bakes `command -v node` into this file, and the script phases source it.
if [ -f ios/.xcode.env.local ]; then
  BAKED=$(sed -n 's/^export NODE_BINARY=//p' ios/.xcode.env.local)
  [ -n "$BAKED" ] && require_node_20 "$BAKED" "baked into ios/.xcode.env.local by prebuild"
fi

echo "==> Building Release for device (unsigned)"
# Release reads .env.production, which bakes EXPO_PUBLIC_API_URL into the JS bundle.
xcodebuild \
  -workspace "ios/$SCHEME.xcworkspace" \
  -scheme "$SCHEME" \
  -configuration Release \
  -sdk iphoneos \
  -derivedDataPath "$DERIVED" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY= \
  build

[ -d "$PRODUCT" ] || { echo "build succeeded but $PRODUCT is missing" >&2; exit 1; }

echo "==> Packaging $OUT"
# An .ipa is a zip with the .app inside a top-level Payload/ directory.
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/Payload"
cp -R "$PRODUCT" "$STAGE/Payload/"
rm -f "$OUT"
(cd "$STAGE" && zip -qry "$OUT" Payload)

echo
echo "Done: $OUT"
ls -lh "$OUT" | awk '{print "     size: "$5}'
PLIST="$PRODUCT/Info.plist"
echo "     bundle:  $(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$PLIST")"
echo "     version: $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$PLIST") ($(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$PLIST"))"
# A missing `scheme` crashes the app on launch (expo-router calls Linking.createURL first).
echo "     scheme:  $(node -e "
  const c = JSON.parse(require('fs').readFileSync('$PRODUCT/EXConstants.bundle/app.config', 'utf8'));
  console.log(c.scheme || '*** MISSING - app will crash on launch ***');
")"
API_URL=$(sed -n 's/^EXPO_PUBLIC_API_URL=//p' .env.production 2>/dev/null || true)
echo "     api url: ${API_URL:-(unset - falls back to the Metro host)}"
echo
echo "Next: AirDrop it to the iPhone, then SideStore -> + -> pick the file (docs/SHIPPING.md)."
