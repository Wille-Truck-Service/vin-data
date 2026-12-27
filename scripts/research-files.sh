#!/usr/bin/env bash
# Downloads NHTSA's recall, bulletin, complaint, investigation and star rating files into a folder.
# bash scripts/research-files.sh <folder>
set -euo pipefail
to=$1
base=https://static.nhtsa.gov/odi/ffdd
mkdir -p "$to"
get() { curl -fsSL --retry 4 --retry-all-errors --max-time 900 -o "$to/$(basename "$1")" "$1"; }

# Bulletins come in five-year files, and the newest file's name changes with the year
page=$(curl -fsSL --retry 4 --max-time 60 https://www.nhtsa.gov/nhtsa-datasets-and-apis || true)
bulletins=$(grep -oE 'TSBS_RECEIVED_[0-9]{4}-[0-9]{4}\.zip' <<<"$page" | sort -u || true)
if [ "$(wc -l <<<"$bulletins")" -lt 7 ]; then
  year=$(date +%Y)
  bulletins=$(for from in $(seq 1995 5 "$year"); do
    if [ $((from + 4)) -lt "$year" ]; then echo "TSBS_RECEIVED_$from-$((from + 4)).zip"; else echo "TSBS_RECEIVED_$from-$year.zip"; fi
  done)
fi
echo "Bulletin files:" $bulletins

jobs=()
for file in rcl/FLAT_RCL_PRE_2010.zip rcl/FLAT_RCL_POST_2010.zip rcl/FLAT_RCL_Qrtly_Rpts.zip inv/FLAT_INV.zip cmpl/FLAT_CMPL.zip $(sed 's|^|tsbs/|' <<<"$bulletins"); do
  get "$base/$file" & jobs+=($!)
done
get https://static.nhtsa.gov/nhtsa/downloads/Safercar/Safercar_data.csv & jobs+=($!)
for job in "${jobs[@]}"; do wait "$job"; done
for zip in "$to"/*.zip; do unzip -q -o "$zip" -d "$to" && rm "$zip"; done
ls -l "$to"
