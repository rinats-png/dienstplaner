#!/usr/bin/env bash
# NUR PROBE "wh": ersetzt `docker run … --entrypoint node <Bild> <Argumente>` der Sicherungsskripte durch das lokale node des
# Worktrees. Volumes (-v Host:Container[:ro]) werden als Pfadersetzung Container->Host auf die Argumente angewendet; in der
# Ausgabe wird Host->Container zurückersetzt (die Skripte lesen "/sicherungen/…" aus der Ausgabe). Aus --env-file wird nur
# CENTRIC_PFEFFER übernommen. Kein Netz, kein Container: Isolation (read-only, cap-drop, user, memory) wird NICHT nachgebildet.
set -uo pipefail
echo "docker $(printf '%s ' "${@:1:3}")…" >> "${WH_SHIM_LOG:-/dev/null}"
[[ "${1:-}" == run ]] || exit 0
shift
von=(); nach=(); envdatei=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    -v) spec="${2%:ro}"; von+=("${spec##*:}"); nach+=("${spec%:*}"); shift 2 ;;
    --env-file) envdatei="$2"; shift 2 ;;
    --name|--network|--tmpfs|--cap-drop|--security-opt|--memory|--user|--entrypoint) shift 2 ;;
    --rm|--read-only) shift ;;
    *) break ;;
  esac
done
shift   # Bild
args=()
for a in "$@"; do
  for i in "${!von[@]}"; do
    c="${von[$i]}"
    if [[ "$a" == "$c" || "$a" == "$c/"* ]]; then a="${nach[$i]}${a#"$c"}"; break; fi
  done
  args+=("$a")
done
pf="$(sed -n 's/^CENTRIC_PFEFFER=//p' "$envdatei")"
aus="$(mktemp)"; fehl="$(mktemp)"
trap 'rm -f "$aus" "$fehl"' EXIT
rc=0
( cd "$WH_REPO" && env -i PATH="$PATH" HOME="$HOME" CENTRIC_PFEFFER="$pf" node "${args[@]}" ) >"$aus" 2>"$fehl" || rc=$?
zurueck() { local t; t="$(cat "$1")"; for i in "${!von[@]}"; do t="${t//"${nach[$i]}"/"${von[$i]}"}"; done; printf '%s' "$t"; [[ -s "$1" ]] && echo; }
zurueck "$aus"
zurueck "$fehl" >&2
exit "$rc"
