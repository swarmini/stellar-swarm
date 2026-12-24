#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Opens the game in the default browser (Safari, Chrome, Firefox...).
RESOURCES="$(cd "$(dirname "$0")/../Resources" && pwd)"
open "$RESOURCES/index.html"
