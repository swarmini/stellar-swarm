#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Prints the project version from package.json, the one place it is written.
# With --code, prints it as an Android versionCode: 1.3.0 -> 10300.
set -euo pipefail
VERSION=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$(dirname "$0")/../package.json")
if [ "${1:-}" = "--code" ]; then
  IFS=. read -r MAJOR MINOR PATCH <<< "$VERSION"
  echo $((MAJOR * 10000 + MINOR * 100 + PATCH))
else
  echo "$VERSION"
fi
