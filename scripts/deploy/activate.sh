#!/usr/bin/env bash
set -euo pipefail
: "${BASE:?DEPLOY_BASE is empty}" "${ID:?release id is empty}" "${ARCHIVE:?archive path is empty}"
[[ "$ID" =~ ^[a-f0-9]{40}-[0-9]+-[0-9]+$ ]] || exit 1
REL="$BASE/releases/$ID"
TMP_LINK="$BASE/.current.$ID.tmp"
CREATED=0
ACTIVATED=0
# However this script ends: remove the uploaded archive and the temp link, and, if the
# switch never happened, the release this run started to make (never any other). It
# also looks at `current` itself: if the script is killed between the rename and the
# line after it, the release is live and must stay.
cleanup() {
  local live mine
  rm -f "$ARCHIVE" "$TMP_LINK"
  if [ "$CREATED" = 1 ] && [ "$ACTIVATED" != 1 ]; then
    # If either path can't be resolved, keep the release: deleting is the risky side.
    live="$(readlink -f "$BASE/current" 2>/dev/null)" || live=""
    mine="$(readlink -f "$REL" 2>/dev/null)" || mine=""
    if [ -n "$live" ] && [ -n "$mine" ] && [ "$live" != "$mine" ]; then
      rm -rf "$REL"
      rm -f "$BASE/releases/.$ID.assets"
    fi
  fi
}
trap cleanup EXIT

mkdir -p "$BASE/releases"

# One activation at a time on the server, even if a cancelled run's script is still
# going (the workflow's concurrency group only knows about runs GitHub thinks are
# alive). A manual rollback should take the same lock.
exec 9>"$BASE/.deploy.lock"
flock -w 300 9 || { echo "::error::another deploy holds the lock"; exit 1; }

# `current` must be a symlink (or absent) for the rename below to replace it.
if [ -e "$BASE/current" ] && [ ! -L "$BASE/current" ]; then
  echo "::error::current exists but is not a symlink; convert the site to the releases/current layout first"
  exit 1
fi

# The id is unique per run attempt, so an existing directory means something is wrong.
# Never unpack over an existing (possibly live) release.
[ ! -e "$REL" ] || { echo "::error::release $ID already exists"; exit 1; }
mkdir "$REL"
CREATED=1
tar -xzf "$ARCHIVE" -C "$REL"
# tar restores the archive's own mtime onto the directory; make it the deploy time.
touch "$REL"

# Check BEFORE the switch, so `current` never points at a broken release.
test -f "$REL/index.html" || { echo "::error::release is missing index.html"; exit 1; }
test "$(cat "$REL/_release-id")" = "$ID" || { echo "::error::wrong or missing release stamp"; exit 1; }

# What is live now (empty on the first deploy): kept as the rollback target.
PREV=""
if [ -L "$BASE/current" ]; then PREV="$(readlink -f "$BASE/current")"; fi

# An open tab can request a lazy edition, frame or symbol after a deploy.
# Only carry the previous build's own assets so they expire after one generation.
manifest="$BASE/releases/.$ID.assets"
(cd "$REL" && find assets -type f | LC_ALL=C sort) > "$manifest"
test -s "$manifest"
if [ -n "$PREV" ] && [ -f "$BASE/releases/.${PREV##*/}.assets" ]; then
  while IFS= read -r asset; do
    [[ "$asset" == assets/* && "$asset" != *..* ]] || exit 1
    if [ ! -f "$REL/$asset" ]; then
      mkdir -p "$(dirname "$REL/$asset")"
      cp "$PREV/$asset" "$REL/$asset"
    fi
  done < "$BASE/releases/.${PREV##*/}.assets"
fi

# Atomic switch: a new link beside `current`, renamed over it. rename(2) replaces the
# old link in one step on every system (plain `ln -sfn` leaves a gap on BusyBox).
ln -s "$REL" "$TMP_LINK"
mv -T "$TMP_LINK" "$BASE/current"
ACTIVATED=1
NEW="$(readlink -f "$BASE/current")"
printf '%s\n' "$PREV" > "$BASE/.previous-release"

# Keep this release and the one that was live before it; remove the rest. By identity,
# not by age: an mtime sweep can delete the release a manual rollback is serving.
# Caddy serves only `current`, so older releases are never reachable by URL anyway.
for d in "$BASE"/releases/*; do
  [ -d "$d" ] || continue
  r="$(readlink -f "$d")"
  [[ "${d##*/}" =~ ^[a-f0-9]{40}-[0-9]+-[0-9]+$ ]] || continue
  if [ "$r" != "$NEW" ] && [ "$r" != "$PREV" ]; then
    rm -rf "$d"
    rm -f "$BASE/releases/.${d##*/}.assets"
  fi
done
echo "Activated release $ID"
