#!/usr/bin/env bash
# Render Snack n Sweat's icon and splash from their SVG sources (a copy of Save n Spend's
# script, iOS outputs only).
#
# assets/*.svg are the source of truth; the PNGs beside them are build output that is
# committed, because Expo's config can only point at raster files and a fresh clone must be
# able to build without this toolchain installed.
#
# Run from apps/snack-n-sweat:  npm run icons
#
# Needs librsvg:  brew install librsvg
set -euo pipefail

cd "$(dirname "$0")/../assets"

if ! command -v rsvg-convert >/dev/null 2>&1; then
  echo "error: rsvg-convert not found. Install it with: brew install librsvg" >&2
  exit 1
fi

# The iOS icon is full bleed, square and opaque: iOS applies its own mask.
render() {
  local src="$1" size="$2" out="$3"
  rsvg-convert -w "$size" -h "$size" "$src" -o "$out"
  echo "  $out  ${size}x${size}"
}

echo "==> Rendering icons"
render icon.svg  1024 icon.png         # expo.icon
render glyph.svg 1024 splash-icon.png  # expo.splash.image

# The iOS icon must have no alpha channel; icon.svg paints an opaque ground, so this checks it still does.
if [ "$(sips -g hasAlpha icon.png | tail -1 | tr -d ' ' | cut -d: -f2)" != "no" ]; then
  echo "error: icon.png has an alpha channel; iOS icons must be opaque." >&2
  exit 1
fi

echo "==> Done. Icons are baked at prebuild, so run 'npx expo prebuild --clean' to pick them up."
