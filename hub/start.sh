#!/usr/bin/env bash
# Nour El Bahr hub - macOS / Linux launcher. شغّل التطبيقات الأول، وبعدها الهب.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install Node 20 or newer from https://nodejs.org then run this file again."
  exit 1
fi
exec node hub.js
