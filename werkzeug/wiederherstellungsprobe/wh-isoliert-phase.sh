#!/usr/bin/env bash
# Usage: wh-isoliert-phase.sh <Ordner mit daten/ und zustand/>   (Parameter in $CENTRIC_WH_PARAM)
set -euo pipefail
REPO="$(node -e 'process.stdout.write(JSON.parse(process.env.CENTRIC_WH_PARAM).repo)')"
HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export CENTRIC_WH_PARAM
d="$(realpath "$1")"
cd "$REPO"
tar -C "$d" -ch daten zustand | "$REPO/werkzeug/isoliert.sh" --zeit "${WH_ZEIT:-300}" --env CENTRIC_WH_PARAM -- \
  node --input-type=module -e "$(cat "$HIER/wh-server-phase.mjs")"
