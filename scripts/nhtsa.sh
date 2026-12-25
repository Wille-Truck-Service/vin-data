#!/usr/bin/env bash
# Finds, downloads and loads NHTSA's monthly vehicle database.
#   nhtsa.sh month              prints the newest month NHTSA has posted (YYYY_MM)
#   nhtsa.sh stamp <YYYY_MM>    prints when that month's file was last changed
#   nhtsa.sh load <YYYY_MM>     downloads that month and loads it into the Postgres container
set -euo pipefail
BASE=https://vpic.nhtsa.dot.gov/downloads

url() { echo "$BASE/vPICList_lite_$1.custom.zip"; }

month() {
  local y m try status
  y=$(date -u +%Y); m=$((10#$(date -u +%m)))
  for _ in 1 2 3 4 5 6; do
    try=$(printf '%04d_%02d' "$y" "$m")
    status=$(curl -sI --retry 3 --max-time 60 -o /dev/null -w '%{http_code}' "$(url "$try")") || true
    case "$status" in
      200) echo "$try"; return ;;
      404) ;;
      *) echo "NHTSA answered '$status' for $(url "$try")" >&2; exit 1 ;;
    esac
    m=$((m - 1)); if [ "$m" -eq 0 ]; then m=12; y=$((y - 1)); fi
  done
  echo "No NHTSA database found for the last 6 months" >&2; exit 1
}

# NHTSA has re-posted a month before, so a changed file counts as new
stamp() {
  curl -fsSI --retry 3 --max-time 60 "$(url "$1")" | tr -d '\r' | awk -F': ' 'tolower($1) ~ /^(last-modified|content-length)$/ { print $2 }' | sort | paste -sd' '
}

load() {
  local dir member
  dir=$(mktemp -d)
  curl -fsSL --retry 3 --max-time 900 -o "$dir/db.zip" "$(url "$1")"
  member=$(unzip -Z1 "$dir/db.zip" | head -1)
  unzip -q "$dir/db.zip" -d "$dir"
  docker cp "$dir/$member" "$DB_CONTAINER:/tmp/db.backup"
  docker exec "$DB_CONTAINER" pg_restore -U postgres -d vpic --no-owner --no-privileges -j 4 /tmp/db.backup
  rm -rf "$dir"
}

"$@"
