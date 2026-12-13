#!/usr/bin/env bash
# Exercise the Linux release switch in a disposable directory. Run from the repo root.
set -euo pipefail
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export BASE="$work/site"
mkdir -p "$BASE" "$work/build/assets"
echo legacy > "$BASE/index.html"

bundle() {
  export ID="0123456789abcdef0123456789abcdef01234567-$1-1"
  export ARCHIVE="$work/$ID.tgz"
  echo "$ID" > "$work/build/_release-id"
  echo "$ID" > "$work/build/index.html"
  echo "$ID" > "$work/build/assets/$1.json"
  tar -czf "$ARCHIVE" -C "$work/build" .
  rm "$work/build/assets/$1.json"
}

activate() {
  bash scripts/deploy/activate.sh
  test "$(cat "$BASE/current/index.html")" = "$ID"
  test ! -e "$ARCHIVE"
}

bundle 1
activate
first="$(readlink "$BASE/current")"
bundle 2
activate
second="$(readlink "$BASE/current")"
test -f "$second/assets/1.json"
test "$(cat "$BASE/.previous-release")" = "$first"
bundle 3
activate
test -f "$BASE/current/assets/2.json"
test ! -e "$BASE/current/assets/1.json"
test ! -e "$first"
test -d "$second"
test "$(cat "$BASE/index.html")" = legacy
live="$(readlink "$BASE/current")"

# Reject both an existing release and an archive stamped for another run.
bundle 3
if bash scripts/deploy/activate.sh; then exit 1; fi
bundle 4
ID="${ID%-1}-2"
if bash scripts/deploy/activate.sh; then exit 1; fi
test ! -e "$BASE/releases/$ID"
test ! -e "$ARCHIVE"
test "$(readlink "$BASE/current")" = "$live"
test -s "$live/index.html"

# After manual rollback, keep the release actually in use.
ln -s "$second" "$BASE/rollback"
mv -T "$BASE/rollback" "$BASE/current"
bundle 5
activate
test -f "$BASE/current/assets/2.json"
test "$(cat "$BASE/.previous-release")" = "$second"
test ! -d "$live"
echo 'Release tests passed.'
