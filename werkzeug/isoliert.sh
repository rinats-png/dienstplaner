#!/usr/bin/env bash
# W247: Führt einen Befehl in eigenem Netz- und PID-Namensraum aus. Darin gibt es nur loopback; mit dem Ende des
# Namensraums sterben alle Prozesse, auch Enkel und setsid-Ausreißer.
#
#   werkzeug/isoliert.sh [--zeit SEKUNDEN] -- befehl [argumente …]      (Vorgabe 900 s)
#
# Exitcode: der des Befehls · 124 Zeitgrenze · 97 Isolation nicht herstellbar (der Befehl lief NICHT) ·
#           2 Aufruffehler · 129/130/143 HUP/INT/TERM an dieses Skript.
# Es gibt keinen Rückfall ohne Isolation. Der Befehl läuft mit UID/GID des Aufrufers und ohne Fähigkeiten: Nur der
# Vorlauf (PID 1) ist abgebildeter Benutzer 0, um loopback einzuschalten; der Befehl bekommt darunter einen eigenen
# Benutzernamensraum, der über Netz und Einhängungen nichts vermag.
set -u
OHNE_ISOLATION=97
RAUM=(unshare --user --map-root-user --net --pid --fork --kill-child --mount-proc)

ohne() { echo "isoliert.sh: Isolation nicht herstellbar ($1) — Befehl nicht ausgeführt." >&2; exit "$OHNE_ISOLATION"; }
aufruf() { echo "Aufruf: werkzeug/isoliert.sh [--zeit SEKUNDEN] -- befehl [argumente …]" >&2; exit 2; }

# Innen: dieses Skript ist PID 1 des neuen Namensraums. Sein Ende beendet alles darin.
if [[ ${1:-} == --innen ]]; then
  zeit=$2; uid=$3; gid=$4; shift 4
  als_aufrufer=(unshare --user "--map-user=$uid" "--map-group=$gid" --)
  [[ $$ == 1 ]] || ohne "kein eigener PID-Namensraum"
  ip link set lo up || ohne "loopback nicht einschaltbar"
  oben=$(ip -o link show up) || ohne "Schnittstellen nicht lesbar"
  [[ $(grep -c . <<<"$oben") == 1 && $oben == *LOOPBACK* ]] || ohne "mehr als loopback aktiv"
  [[ $("${als_aufrufer[@]}" id -u) == "$uid" ]] || ohne "Rückkehr zur Aufrufer-UID nicht möglich"
  if [[ $uid != 0 ]]; then
    faehig=$("${als_aufrufer[@]}" grep -cE '^Cap(Prm|Eff|Amb):[[:space:]]*0+$' /proc/self/status)
    [[ $faehig == 3 ]] || ohne "Befehl behielte Fähigkeiten"
  fi
  # Hintergrundbefehle einer Shell ignorieren INT/QUIT; env stellt die Vorgabe wieder her.
  "${als_aufrufer[@]}" env --default-signal=INT,QUIT -- "$@" <&0 &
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

for w in unshare setpriv ip env id grep; do command -v "$w" >/dev/null 2>&1 || ohne "$w fehlt"; done
uid=$(id -u) && gid=$(id -g) || ohne "eigene UID unbekannt"
"${RAUM[@]}" -- unshare --user "--map-user=$uid" "--map-group=$gid" -- true >/dev/null 2>&1 \
  || ohne "unprivilegierte (verschachtelte) Namensräume fehlen"

selbst=$(readlink -f -- "${BASH_SOURCE[0]}") || ohne "eigener Pfad unbekannt"
kind=
abbruch() { [[ -n $kind ]] && kill -KILL "$kind" 2>/dev/null; wait "$kind" 2>/dev/null; exit "$1"; }
trap 'abbruch 129' HUP
trap 'abbruch 130' INT
trap 'abbruch 143' TERM
# unshare ignoriert INT/TERM, solange es wartet: Beenden deshalb mit KILL; --kill-child räumt den Namensraum ab.
# pdeathsig: Stirbt dieses Skript selbst (auch mit SIGKILL), stirbt unshare mit.
setpriv --pdeathsig KILL -- "${RAUM[@]}" -- "$BASH" "$selbst" --innen "$zeit" "$uid" "$gid" "$@" <&0 &
kind=$!
wait "$kind"
exit $?
