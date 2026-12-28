#!/usr/bin/env bash
# Does ios/ still match what `expo prebuild` makes it from? build-ipa.sh asks before building.
#
#   prebuild-stamp.sh why     prints why a fresh prebuild is needed, or nothing
#   prebuild-stamp.sh record  notes what this ios/ was made from (after a prebuild)
#
# A content hash, not mtimes: `git checkout` resets those, and a native module can arrive
# through the root package-lock.json alone, or a config plugin can change on its own.
set -euo pipefail

cd "$(dirname "$0")/.."

STAMP=ios/.prebuild-inputs

inputs_hash () {
  shasum -a 256 package.json app.json plugins/*.js ../../package-lock.json | shasum -a 256 | cut -d' ' -f1
}

case "${1:-}" in
  why)
    if [ ! -d ios ]; then
      echo "ios/ missing"
    elif [ ! -f "$STAMP" ]; then
      echo "ios/ has no record of what it was made from"
    elif [ "$(cat "$STAMP")" != "$(inputs_hash)" ]; then
      echo "package.json, app.json, plugins/ or the root package-lock.json changed since the last prebuild"
    fi
    ;;
  record)
    inputs_hash > "$STAMP"
    ;;
  *)
    echo "usage: $0 why|record" >&2
    exit 2
    ;;
esac
