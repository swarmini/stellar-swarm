#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Builds the Fire TV / Android TV APK from the single-file game bundle.
#
# Requires (Debian/Ubuntu): aapt dalvik-exchange zipalign apksigner android-sdk-platform-23, JDK 11+.
#
# The app targets Android 15 (targetSdkVersion 35 in AndroidManifest.xml) but
# compiles against the API 23 platform, the newest Debian packages: it calls
# no API added after Android 6, so the older android.jar is enough. Android 11+
# needs resources.arsc stored uncompressed and aligned (aapt stores it,
# zipalign aligns it) and a v2+ signature (apksigner adds v1, v2 and v3).
#
# Signing: set KEYSTORE, KEYSTORE_PASS and KEY_ALIAS, or a local debug key is
# created in android/debug.keystore on first run (never commit keystores).
#
# Usage: android/build.sh <bundle.html> <output.apk>
set -euo pipefail
cd "$(dirname "$0")"

BUNDLE=$(realpath "${1:?bundle.html}")
OUTPUT=$(realpath -m "${2:?output.apk}")
ANDROID_JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
KEYSTORE=${KEYSTORE:-debug.keystore}
KEYSTORE_PASS=${KEYSTORE_PASS:-android}
KEY_ALIAS=${KEY_ALIAS:-stellarswarm}
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/assets" "$WORK/gen" "$WORK/classes"
cp "$BUNDLE" "$WORK/assets/index.html"

# the version comes from package.json, so the manifest does not repeat it
aapt package -f -M AndroidManifest.xml -S res -A "$WORK/assets" -I "$ANDROID_JAR" \
  --version-name "$(../tools/version.sh)" --version-code "$(../tools/version.sh --code)" \
  -F "$WORK/unsigned.apk" -J "$WORK/gen"
javac -nowarn --release 8 -cp "$ANDROID_JAR" -d "$WORK/classes" \
  $(find "$WORK/gen" src -name '*.java') 2>&1 | grep -v 'warning: \[options\]\|^1 warning$' || true
dalvik-exchange --dex --output="$WORK/classes.dex" "$WORK/classes"
(cd "$WORK" && aapt add unsigned.apk classes.dex >/dev/null)
zipalign -f 4 "$WORK/unsigned.apk" "$WORK/aligned.apk"

if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -keystore "$KEYSTORE" -storepass "$KEYSTORE_PASS" -keypass "$KEYSTORE_PASS" \
    -alias "$KEY_ALIAS" -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Stellar Swarm" >/dev/null 2>&1
fi
mkdir -p "$(dirname "$OUTPUT")"
apksigner sign --ks "$KEYSTORE" --ks-pass "pass:$KEYSTORE_PASS" --ks-key-alias "$KEY_ALIAS" \
  --out "$OUTPUT" "$WORK/aligned.apk"
apksigner verify "$OUTPUT"
echo "apk: $OUTPUT ($(( $(stat -c %s "$OUTPUT") / 1024 )) KB)"
