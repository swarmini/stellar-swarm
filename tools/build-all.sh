#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Builds every deliverable into dist/:
#   stellar-swarm.html   single-file game (web, artifact)
#   StellarSwarm-mac.zip macOS app + README
#   StellarSwarm.apk     Fire TV / Android TV
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/dist"

python3 "$ROOT/tools/bundle.py" "$DIST/stellar-swarm.html"
"$ROOT/macos/build-app.sh" "$DIST/stellar-swarm.html" "$DIST/StellarSwarm-mac.zip"
if command -v aapt >/dev/null && command -v dalvik-exchange >/dev/null; then
  "$ROOT/android/build.sh" "$DIST/stellar-swarm.html" "$DIST/StellarSwarm.apk"
else
  echo "apk: skipped (Android build tools not installed, see README)"
fi
