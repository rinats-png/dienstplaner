#!/usr/bin/env bash
# W247: Führt einen Befehl in eigenem Netz- und PID-Namensraum aus. Darin gibt es nur loopback; mit dem Ende des
# Namensraums sterben alle Prozesse, auch Enkel und setsid-Ausreißer.
#
#   werkzeug/isoliert.sh [--zeit SEKUNDEN] -- befehl [argumente …]      (Vorgabe 900 s)
#
# Exitcode: der des Befehls · 124 Zeitgrenze · 97 Isolation nicht herstellbar (der Befehl lief NICHT) ·
#           2 Aufruffehler · 129/130/143 HUP/INT/TERM an dieses Skript.
# Es gibt keinen Rückfall ohne Isolation. Im Namensraum ist der Befehl (abgebildeter) Benutzer 0.
set -u
OHNE_ISOLATION=97
RAUM=(unshare --user --map-root-user --net --pid --fork --kill-child --mount-proc)

ohne() { echo "isoliert.sh: Isolation nicht herstellbar ($1) — Befehl nicht ausgeführt." >&2; exit "$OHNE_ISOLATION"; }
aufruf() { echo "Aufruf: werkzeug/isoliert.sh [--zeit SEKUNDEN] -- befehl [argumente …]" >&2; exit 2; }

# Innen: dieses Skript ist PID 1 des neuen Namensraums. Sein Ende beendet alles darin.
if [[ ${1:-} == --innen ]]; then
  zeit=$2; shift 2
  [[ $$ == 1 ]] || ohne "kein eigener PID-Namensraum"
  ip link set lo up || ohne "loopback nicht einschaltbar"
  oben=$(ip -o link show up) || ohne "Schnittstellen nicht lesbar"
  [[ $(grep -c . <<<"$oben") == 1 && $oben == *LOOPBACK* ]] || ohne "mehr als loopback aktiv"
  # Hintergrundbefehle einer Shell ignorieren INT/QUIT; env stellt die Vorgabe wieder her.
  env --default-signal=INT,QUIT -- "$@" <&0 &
  befehl=$!
  sleep "$zeit" &
  uhr=$!
  wait -n -p fertig "$befehl" "$uhr"
  code=$?
  if [[ ${fertig:-} == "$uhr" ]]; then
    echo "isoliert.sh: Zeitgrenze von ${zeit} s erreicht." >&2
    exit 124
  fi
  exit "$code"
fi

zeit=900
if [[ ${1:-} == --zeit ]]; then zeit=${2:-}; shift 2 || aufruf; fi
[[ $zeit =~ ^[1-9][0-9]*$ && ${1:-} == -- && $# -ge 2 ]] || aufruf
shift

for w in unshare setpriv ip env; do command -v "$w" >/dev/null 2>&1 || ohne "$w fehlt"; done
"${RAUM[@]}" -- ip link set lo up >/dev/null 2>&1 || ohne "unprivilegierte Namensräume fehlen"

selbst=$(readlink -f -- "${BASH_SOURCE[0]}") || ohne "eigener Pfad unbekannt"
kind=
abbruch() { [[ -n $kind ]] && kill -KILL "$kind" 2>/dev/null; wait "$kind" 2>/dev/null; exit "$1"; }
trap 'abbruch 129' HUP
trap 'abbruch 130' INT
trap 'abbruch 143' TERM
# unshare ignoriert INT/TERM, solange es wartet: Beenden deshalb mit KILL; --kill-child räumt den Namensraum ab.
# pdeathsig: Stirbt dieses Skript selbst (auch mit SIGKILL), stirbt unshare mit.
setpriv --pdeathsig KILL -- "${RAUM[@]}" -- "$BASH" "$selbst" --innen "$zeit" "$@" <&0 &
kind=$!
wait "$kind"
exit $?
