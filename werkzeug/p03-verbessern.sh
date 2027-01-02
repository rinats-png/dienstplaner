#!/usr/bin/env bash
# Messung „Plan verbessern“ mit Speichergrenze wie im Container (Aufbau wie werkzeug/p0-last.sh): eigene cgroup, darin die
# isolierte Messung; der Server läuft in einer Unter-cgroup mit memory.max 512M ohne Auslagern, der Lasterzeuger außerhalb.
#   werkzeug/p03-verbessern.sh [Argumente für werkzeug/p03-verbessern.mjs]
set -eu
hier=$(cd "$(dirname "$0")/.." && pwd)
if [[ ${CENTRIC_MESS_INNEN:-} != 1 ]]; then
  exec systemd-run --user --scope -q -p Delegate=yes -- env CENTRIC_MESS_INNEN=1 "$0" "$@"
fi
scope=/sys/fs/cgroup$(sed -n 's/^0:://p' /proc/self/cgroup)
mkdir -p "$scope/last"
for p in $(cat "$scope/cgroup.procs"); do echo "$p" > "$scope/last/cgroup.procs" 2>/dev/null || true; done
echo +memory > "$scope/cgroup.subtree_control"
mkdir -p "$scope/server"
echo 512M > "$scope/server/memory.max"
echo 0 > "$scope/server/memory.swap.max"
export CENTRIC_MESS_CGROUP="$scope/server"
cd "$hier"
for n in "$HOME"/.nvm/versions/node/v22*/bin; do [[ -x $n/node ]] && PATH=$n:$PATH; done
export PATH
exec werkzeug/isoliert.sh --zeit 1800 --env CENTRIC_MESS_CGROUP -- node werkzeug/p03-verbessern.mjs "$@"
