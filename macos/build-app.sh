#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Packages the single-file game as a macOS app bundle plus a zip for download.
# Usage: macos/build-app.sh <bundle.html> <output.zip>
set -euo pipefail
cd "$(dirname "$0")"

BUNDLE=$(realpath "${1:?bundle.html}")
OUTPUT=$(realpath -m "${2:?output.zip}")
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

APP="$WORK/Stellar Swarm.app/Contents"
mkdir -p "$APP/MacOS" "$APP/Resources"
# the version comes from package.json, so Info.plist does not repeat it
sed "s/@VERSION@/$(../tools/version.sh)/g" Info.plist > "$APP/Info.plist"
cp launcher.sh "$APP/MacOS/StellarSwarm"
chmod 755 "$APP/MacOS/StellarSwarm"
cp icon.icns "$APP/Resources/icon.icns"
cp "$BUNDLE" "$APP/Resources/index.html"
cp "$BUNDLE" "$WORK/Stellar Swarm (play in browser).html"
cp README.txt "$WORK/README.txt"
cp ../LICENSE "$WORK/LICENSE.txt"

mkdir -p "$(dirname "$OUTPUT")"
rm -f "$OUTPUT"
(cd "$WORK" && zip -qry "$OUTPUT" .)
echo "mac: $OUTPUT ($(( $(stat -c %s "$OUTPUT") / 1024 )) KB)"
