#!/usr/bin/env bash
# Asks NHTSA's own decoder (inside the database) about every VIN in a list.
#   answers.sh <vins.txt> <answers.jsonl>
set -euo pipefail
work=$(mktemp -d)
split -n r/4 "$1" "$work/part."
for part in "$work"/part.*; do
  {
    echo "set client_min_messages = error;"
    grep -E '^[A-Z0-9]{17}$' "$part" | while read -r vin; do
      echo "select json_build_array('$vin', (select json_agg(json_build_array(itemelementid, value)) from vpic.spvindecode('$vin')));"
    done
  } | docker exec -i "$DB_CONTAINER" psql -X -U postgres -d vpic -qtA > "$part.out" &
done
wait
cat "$work"/part.*.out > "$2"
rm -rf "$work"
