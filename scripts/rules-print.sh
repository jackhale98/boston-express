#!/bin/sh
# A fingerprint of the game's rules: every engine source file the app and the Dispatcher both run (tests
# left out). Both deploys stamp it in (VITE_RULES for the app, RULES for the Dispatcher), so an app can tell
# when the server runs other rules than it does and pick up the new version.
cd "$(dirname "$0")/.." && git ls-files src/lib/game src/lib/feed.ts src/lib/netbuild.ts src/lib/schedule.ts src/lib/geo.ts \
  | grep -v '\.test\.ts$' | sort | xargs sha256sum | sha256sum | cut -c1-12
