#!/usr/bin/env bash
# Lastprüfung Stempeln mit Speichergrenze wie im Container: eigene cgroup (systemd-Nutzerdienst, delegiert), darin
# die isolierte Messung; der Server läuft in einer Unter-cgroup mit memory.max (Vorgabe 512M, ohne Auslagern), der
# Lasterzeuger außerhalb davon.
#   werkzeug/p0-last.sh [--speicher 512M] -- [Argumente für werkzeug/p0-last.mjs]
set -eu
speicher=512M
if [[ ${1:-} == --speicher ]]; then speicher=$2; shift 2; fi
[[ ${1:-} == -- ]] && shift
hier=$(cd "$(dirname "$0")/.." && pwd)
if [[ ${CENTRIC_MESS_INNEN:-} != 1 ]]; then
  exec systemd-run --user --scope -q -p Delegate=yes -- env CENTRIC_MESS_INNEN=1 "$0" --speicher "$speicher" -- "$@"
fi
scope=/sys/fs/cgroup$(sed -n 's/^0:://p' /proc/self/cgroup)
mkdir -p "$scope/last"
for p in $(cat "$scope/cgroup.procs"); do echo "$p" > "$scope/last/cgroup.procs" 2>/dev/null || true; done
echo +memory > "$scope/cgroup.subtree_control"
mkdir -p "$scope/server"
echo "$speicher" > "$scope/server/memory.max"
echo 0 > "$scope/server/memory.swap.max"
export CENTRIC_MESS_CGROUP="$scope/server"
cd "$hier"
# Node 22 wie im Bild (Dockerfile), falls über nvm vorhanden.
for n in "$HOME"/.nvm/versions/node/v22*/bin; do [[ -x $n/node ]] && PATH=$n:$PATH; done
export PATH
exec werkzeug/isoliert.sh --zeit 1800 --env CENTRIC_MESS_CGROUP -- node werkzeug/p0-last.mjs "$@"
