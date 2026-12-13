#!/usr/bin/env bash
set -euo pipefail
cb="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
fail=0
err() { echo "::error::$*"; fail=1; }

got=""
for i in $(seq 1 10); do
  got="$(curl -fsS --max-time 10 "$SITE_URL/_release-id?cb=$cb-$i" | tr -d '[:space:]' || true)"
  if [ "$got" = "$RELEASE_ID" ]; then break; fi
  sleep 3
done
if [ "$got" != "$RELEASE_ID" ]; then
  echo "::error::the live site is not serving this release (got '${got:-nothing}')"
  exit 1
fi
echo "ok   the live site serves $RELEASE_ID"

# probe PATH -> "<status> <cache-control>" of the final response ("000 -" if curl failed)
probe() {
  local headers code
  headers="$(mktemp)"
  if code="$(curl -sS --max-time 30 --retry 3 --retry-all-errors --retry-delay 3 \
      -o /dev/null -D "$headers" -w '%{http_code}' "$SITE_URL$1")"; then
    printf '%s %s\n' "$code" "$(tr -d '\r' < "$headers" | grep -i '^cache-control:' | tail -1 | cut -d' ' -f2-)"
  else
    echo "000 -"
  fi
  rm -f "$headers"
}

read -r code cc < <(probe "/?cb=$cb")
if [ "$code" = 200 ] && [[ "$cc" == no-store* ]]; then echo "ok   / is 200, no-store"; else
  err "/ returned $code with Cache-Control '$cc', expected 200 no-store"; fi

# The first hashed file the page references: found, and cached for good.
asset="$({ grep -oE '/assets/[^"]+' "$BUILD_DIR/index.html" || true; } | head -1)"
if [ -z "$asset" ]; then err "No hashed asset in index.html"; else
  read -r code cc < <(probe "$asset?cb=$cb")
  if [ "$code" = 200 ] && [[ "$cc" == *immutable* ]]; then echo "ok   $asset is 200, immutable"; else
    err "$asset returned $code with Cache-Control '$cc', expected 200 immutable"; fi
fi

# Stable icons and social previews must resolve and expire.
for path in /favicon.svg /mtg-quiz-1200x630.jpg /mtg-quiz-1200x600.jpg; do
  read -r code cc < <(probe "$path?cb=$cb")
  if [ "$code" != 200 ] || [[ "$cc" != *max-age=86400* || "$cc" == *immutable* ]]; then
    err "$path returned $code with Cache-Control '$cc', expected 200 with one-day cache"
  fi
done

# A missing file is a real 404 that says no-store. No header at all isn't enough:
# Cloudflare keeps a 404 without one for a few minutes. (The Caddy block's
# `handle_errors` sets it.)
read -r code cc < <(probe "/assets/no-such-file-$cb.js")
if [ "$code" = 404 ] && [[ "$cc" == *no-store* ]]; then echo "ok   a missing file is a 404, no-store"; else
  err "a missing file returned $code with Cache-Control '$cc', expected 404 no-store"; fi

exit "$fail"
