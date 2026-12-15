#!/usr/bin/env bash
# =====================================================================
#  VPS-Messung: ABLAUF — startet und beendet ausschließlich Messcontainer (vm-*) mit eigenen Grenzen
#
#  Aufruf auf dem VPS als admin:   ablauf.sh [--trocken] BEFEHL [Name]      (--trocken an jeder Stelle erkannt)
#    vorpruefung   nur lesend: Produktion, Host, Bild, Kit, Reste
#    anlegen       Messordner $BASIS (saat/, lauf/, ergebnisse/) anlegen
#    probe         Wegwerfcontainer mit den Grenzen von Server, Last, Saat und Werkzeug: liest und vergleicht memory.max,
#                  memory.swap.max, cpu.max, cpu.weight, cpuset.cpus.effective, pids.max, io.max (Abweichung = Abbruch); braucht die Wache
#    wache-start   wache.sh im Hintergrund (nice 19); verweigert bei laufender Wache oder ungeklärtem ABBRUCH
#    wache-stop    beendet nur den Prozess aus wache.pid, und nur wenn /proc/<pid>/cmdline wache.sh enthält
#    abbruch-quittieren   benennt ergebnisse/ABBRUCH um (Befund bleibt erhalten), damit eine Wache wieder starten darf
#    saat NAME     Datenstand der Messung NAME erzeugen (Container vm-saat, ohne Netz)
#    messen NAME   Stand nach lauf/ kopieren, vm-server starten, Last (vm-last) fahren, Werte sichern, stoppen
#    werkzeug NAME Werkzeuglauf (vm-werkzeug, ohne Netz) auf einem Datenstand
#                  probe, saat, messen, werkzeug: nur mit frischer, lebender Wache (vor JEDEM docker run und laufend währenddessen);
#                  Wache weg oder ABBRUCH = die Messcontainer werden entfernt und das Skript endet; ein trap räumt auch bei ssh-Abbruch auf
#    aufraeumen    Messcontainer (nur mit Etikett) und lauf/ entfernen (Ergebnisse bleiben)
#    abgeholt      bestätigt, dass ergebnisse/ auf den Lenovo geholt und geprüft wurde (Marke ergebnisse/.abgeholt)
#    rueckbau      alles entfernen: Messcontainer, $BASIS (nur nach „abgeholt“), Messbild
#    plan          Namen der Messungen
#  Umgebung: VM_DOCKER (nur für Prüfungen), CENTRIC_VM_BILD (Pflicht: centric-vm:<hex> oder centric-dp:<hex>), CENTRIC_VM_BILD_SAAT, CENTRIC_VM_BASIS,
#            CENTRIC_VM_BLOCKDEV, CENTRIC_VM_OHNE_ZUSATZ=1 (Messserver ohne die Zusatzschalter des Messplans, z. B. Teilspeicherung)
#  --trocken: gibt jeden Befehl im Wortlaut aus und führt NICHTS aus (auch auf dem Lenovo ohne Docker).
#
#  Grundsätze (geprüft in pruefungen/vps-messung.test.js):
#   - Nur Container mit Namen vm-* und Etikett centric.vm-messung=1 werden gestartet und entfernt (docker rm -f nach Etikettprüfung).
#   - Kein Mount aus /opt/apps/centric-dienstplanung, kein .env, kein --env-file, kein docker exec, kein Netz
#     außer „none“ und dem Netz des Messservers (loopback), kein veröffentlichter Port.
#   - Auf die Produktion wird nur gelesen: docker inspect --format mit festen Feldern.
#   - Jeder Container: Speicher ohne Swap, CPU-Quote, eigene Kerne (4,5) mit kleinstem Gewicht, Prozess-,
#     Platten- und Protokollgrenze, schreibgeschützt, ohne Fähigkeiten, OOM-Wert 500, ohne Gesundheitsprüfung des Bildes.
# =====================================================================
set -euo pipefail
umask 077
export LC_ALL=C

DOCKER="${VM_DOCKER:-docker}"
HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Messordner: CENTRIC_VM_BASIS; sonst der Ordner oberhalb von kit/ (Aufbau des Pakets: <Messordner>/kit/werkzeug/vps-messung/ablauf.sh,
# Name beginnt mit centric-vm); sonst ein neutraler Beispielwert (Trockenlauf, Prüfungen). Der echte Ordner steht nicht im Repository.
BASIS="${CENTRIC_VM_BASIS:-}"
if [ -z "$BASIS" ] && [ "$(basename "$(cd "$HIER/../.." && pwd)")" = kit ]; then
  BASIS="$(cd "$HIER/../../.." && pwd)"; [[ "$(basename "$BASIS")" == centric-vm* ]] || BASIS=""
fi
: "${BASIS:=/opt/apps/centric-vm-beispiel}"
BILD="${CENTRIC_VM_BILD:-}"                       # Bild des Messservers, der Last und der Werkzeuge
BILD_SAAT="${CENTRIC_VM_BILD_SAAT:-$BILD}"        # Bild der Saat (nur nötig, wenn das Messbild die Saat nicht kann)
BLOCKDEV="${CENTRIC_VM_BLOCKDEV:-/dev/vda}"
PROD="centric-dp-web"
MESS_NAMEN=(vm-saat vm-server vm-last vm-werkzeug vm-probe)
ERG="$BASIS/ergebnisse"
PRUEF_TAKT="${VM_PRUEF_TAKT:-2}"                  # Sekunden zwischen den Wache-Prüfungen während einer Messung
KIT="$BASIS/kit"
SK="$KIT/werkzeug/vps-messung"                                   # Pfad im Wortlaut der Befehle (auf dem VPS)
PLAN="$HIER/messplan.json"                                        # gelesen wird die Datei neben diesem Skript
TROCKEN=0
AUFRAEUMEN=0
WATCH=""
SAAT_NEU=""

fehler() { echo "ablauf.sh: $*" >&2; exit 2; }
aufruf() { sed -n '3,/--trocken:/p' "$0" >&2; exit 2; }

# --- Hilfen ----------------------------------------------------------
# Jeder ausgeführte Befehl läuft über run: im Trockenlauf wird er nur im Wortlaut gezeigt.
run() {
  if [ "$TROCKEN" = 1 ]; then
    printf '$'
    local a
    for a in "$@"; do
      if [ "$a" = '$BEZUG_MS' ]; then printf ' "$BEZUG_MS"'
      elif [[ "$a" =~ ^[A-Za-z0-9_@%+=:,./-]+$ ]]; then printf ' %s' "$a"
      else printf " '%s'" "$a"; fi
    done
    printf '\n'
  else "$@" & wait "$!"; fi     # im Hintergrund + wait: ein TERM/INT/HUP wird sofort behandelt (trap), nicht erst nach dem Befehl
}
# Abschnittsüberschrift im Trockenlauf
kopf() { if [ "$TROCKEN" = 1 ]; then printf '# %s\n' "$*"; fi; }
lesen_ok() { [ "$TROCKEN" = 1 ] && return 1; return 0; }

basis_pruefen() {
  [[ "$BASIS" =~ ^/(opt/apps|tmp|home/[a-z0-9]+)/[A-Za-z0-9._/-]*centric-vm[A-Za-z0-9._-]*$ ]] || fehler "BASIS ungeeignet: $BASIS (muss centric-vm… heißen)"
  [[ "$BASIS" != *centric-dienstplanung* && "$BASIS" != *..* ]] || fehler "BASIS ungeeignet: $BASIS"
  [[ "$PRUEF_TAKT" =~ ^[0-9]+(\.[0-9]+)?$ ]] || fehler "VM_PRUEF_TAKT ungültig"
}
bild_pruefen() {
  local b
  for b in "$BILD" "$BILD_SAAT"; do
    [[ "$b" =~ ^(centric-vm|centric-dp):[0-9a-f]{7,40}$ ]] || fehler "CENTRIC_VM_BILD fehlt oder ungültig (centric-vm:<hex> oder centric-dp:<hex>)"
  done
}
name_pruefen() { [[ "${1:-}" =~ ^[a-z][a-z0-9-]{2,60}$ ]] || fehler "Messungsname ungültig: ${1:-}"; jq -e --arg n "$1" '.messungen[] | select(.name == $n)' "$PLAN" >/dev/null || fehler "Messung unbekannt: $1"; }
feld() { jq -r --arg n "$1" ".messungen[] | select(.name == \$n) | $2" "$PLAN"; }

# Grenzen aller Messcontainer (gleich für Saat, Server, Last, Werkzeug; nur Speicher und CPU-Quote unterscheiden sich)
SOLL_LESEN_MB=60; SOLL_SCHREIBEN_MB=30; SOLL_PIDS=256; SOLL_KERNE="4,5"; SOLL_KERNE_ANZEIGE="4-5"; SOLL_SHARES=2; SOLL_GEWICHT=1
profil() { # Profil -> P_MEM, P_CPU (einzige Quelle der Speicher- und CPU-Grenzen)
  case "$1" in
    server) P_MEM=512m; P_CPU=1.5 ;;
    last) P_MEM=256m; P_CPU=0.5 ;;
    saat) P_MEM=1536m; P_CPU=1 ;;
    werkzeug) P_MEM=512m; P_CPU=1 ;;
    *) fehler "Profil unbekannt: $1" ;;
  esac
}
grenzen() { # $1 Speicher, $2 CPU-Quote
  # shellcheck disable=SC2054
  GR=(--pull never --user 1000:1000 --read-only --cap-drop ALL --security-opt no-new-privileges:true
      --pids-limit "$SOLL_PIDS" --memory "$1" --memory-swap "$1" --cpus "$2" --cpuset-cpus "$SOLL_KERNE" --cpu-shares "$SOLL_SHARES"
      --device-read-bps "$BLOCKDEV:${SOLL_LESEN_MB}mb" --device-write-bps "$BLOCKDEV:${SOLL_SCHREIBEN_MB}mb"
      --log-driver json-file --log-opt max-size=2m --log-opt max-file=2
      --label centric.vm-messung=1 --restart no --stop-timeout 20 --oom-score-adj 500 --no-healthcheck
      --tmpfs /tmp:rw,noexec,nosuid,size=64m)
}
grenzen_fuer() { profil "$1"; grenzen "$P_MEM" "$P_CPU"; }
# Umgebung des Messservers: ausgedachte Werte, nie die der Produktion (gemeinsam.mjs: SERVER_UMGEBUNG)
SERVER_ENV=(-e NODE_ENV=production -e PORT=3000 -e CENTRIC_DATEN=/data -e CENTRIC_ZUSTAND=/zustand
  -e CENTRIC_ABLAGE=dateien -e CENTRIC_PFEFFER=pfeffer-nur-zum-pruefen-vps-messung-0123456789
  -e CENTRIC_ADMIN=mess-admin-vps-0123456789012345678901 -e CENTRIC_LAUSCHADRESSE=127.0.0.1 -e CENTRIC_VERTRAUTE_PROXYS=127.0.0.1
  -e CENTRIC_AUFRAEUMEN=aus -e CENTRIC_ZUSTELL_TAKT=aus -e CENTRIC_UEBERWACHUNG=aus)
zusatz_env() { # Zusatzumgebung der Messung aus dem Plan; nur CENTRIC_*-Schalter mit einfachen Werten
  ZUSATZ=()
  [ "${CENTRIC_VM_OHNE_ZUSATZ:-0}" != 1 ] || return 0     # Variante: Messserver nur mit der Grundumgebung (alle Zusatzschalter aus)
  if lesen_ok || [ -f "$PLAN" ]; then
    local z
    while IFS= read -r z; do
      [ -n "$z" ] || continue
      [[ "$z" =~ ^CENTRIC_[A-Z0-9_]+=[A-Za-z0-9_.:-]+$ ]] || fehler "Umgebung im Plan ungültig: $z"
      [[ "$z" =~ (PASSWORT|PASSWORD|TOKEN|SECRET|GEHEIM|SCHLUESSEL|KEY|PFEFFER|ADMIN|CODE) ]] && fehler "Umgebung im Plan ungültig (Geheimnisname): ${z%%=*}"
      ZUSATZ+=(-e "$z")
    done < <(feld "$1" '(.server // {}) | to_entries[] | "\(.key)=\(.value)"')
  fi
}
saat_args() { # Argumente für saat.mjs aus dem Plan
  SAAT=(--personen "$(feld "$1" '.saat.personen')" --monate "$(feld "$1" '.saat.monate')" --abschluss "$(feld "$1" '.saat.abschluss // "keiner"')" --buch "$(feld "$1" '.saat.buch // 0')")
}

# --- Wache: Status frisch UND Prozess lebt UND kein ABBRUCH ----------------------------------------
wache_laeuft() {
  local pid; pid=$(cat "$ERG/wache.pid" 2>/dev/null || true)
  [[ "$pid" =~ ^[0-9]+$ ]] && tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null | grep -q 'wache\.sh'
}
wache_grund() { # gibt im Fehlerfall den Grund aus (Rückgabe 1); sonst nichts
  local zeile; zeile=$(cat "$ERG/wache.status" 2>/dev/null || true)
  [[ "$zeile" =~ ^ok\ ([0-9]+)$ ]] || { sleep 0.3; zeile=$(cat "$ERG/wache.status" 2>/dev/null || true); }   # einmal wiederholen (halb gelesene Datei)
  [[ "$zeile" =~ ^ok\ ([0-9]+)$ ]] || { echo "Wache läuft nicht: keine Messung (Status: ${zeile:-leer})"; return 1; }
  [ $(( $(date +%s) - BASH_REMATCH[1] )) -le 15 ] || { echo "Wache ist abgelaufen (Status älter als 15 s): keine Messung"; return 1; }
  wache_laeuft || { echo "Wache lebt nicht (kein Prozess wache.sh hinter wache.pid): keine Messung"; return 1; }
  [ ! -e "$ERG/ABBRUCH" ] || { echo "Wache hat abgebrochen (ergebnisse/ABBRUCH): erst klären"; return 1; }
}
wache_pruefen() {
  [ "$TROCKEN" = 1 ] && return 0
  local g; g=$(wache_grund) || fehler "$g"
}
# Hilfsprozess während einer Messung: fällt die Wache aus, werden die Messcontainer entfernt und das Skript beendet (TERM).
ueberwachung() {
  [ "$TROCKEN" = 1 ] && return 0
  local haupt=$$
  (
    while sleep "$PRUEF_TAKT"; do
      if ! kill -0 "$haupt" 2>/dev/null; then   # Hauptprozess tot (kill -9): selbst aufräumen, niemandem ein Signal senden
        messcontainer_entfernen >/dev/null 2>&1 || true
        rm -rf "${BASIS:?}/lauf"; [ -z "$SAAT_NEU" ] || rm -rf "${SAAT_NEU:?}"
        exit 0
      fi
      if g=$(wache_grund); then continue; fi
      echo "ablauf.sh: $g: Messung wird abgebrochen, Messcontainer werden entfernt" >&2
      messcontainer_entfernen >/dev/null 2>&1 || true
      kill -TERM "$haupt" 2>/dev/null || true
      exit 0
    done
  ) &
  WATCH=$!
}
sperre() { # nur eine Messung zur Zeit (saat/messen/werkzeug/probe)
  [ "$TROCKEN" = 1 ] && return 0
  [ -d "$ERG" ] || fehler "Messordner fehlt (ablauf.sh anlegen)"
  exec 8> "$ERG/ablauf.lock"
  flock -n 8 || fehler "es läuft schon eine Messung (ergebnisse/ablauf.lock): nicht gleichzeitig"
}
messlauf_beginnen() { sperre; wache_pruefen; AUFRAEUMEN=1; ueberwachung; }

# Etikettprüfung vor dem Entfernen: nur vorhandene Container der festen Namen MIT Etikett; ein Fremdcontainer bleibt (Rückgabe 1)
ETIKETT_FORMAT='{{.Name}} {{index .Config.Labels "centric.vm-messung"}}'
messcontainer_entfernen() {
  if [ "$TROCKEN" = 1 ]; then
    run "$DOCKER" inspect --type container --format "$ETIKETT_FORMAT" "${MESS_NAMEN[@]}"
    run "$DOCKER" rm -f "${MESS_NAMEN[@]}"     # im Ernstfall nur die vorhandenen mit Etikett
    return 0
  fi
  local zeilen n e rc=0 ziele=() fehler="" tmp versuch
  tmp=$(mktemp)
  for versuch in 1 2; do
    fehler=$("$DOCKER" inspect --type container --format "$ETIKETT_FORMAT" "${MESS_NAMEN[@]}" 2>&1 >"$tmp" | grep -v 'No such container' || true)
    [ -z "$fehler" ] && break
    [ "$versuch" = 2 ] || sleep 1
  done
  zeilen=$(cat "$tmp"); rm -f "$tmp"
  if [ -n "$fehler" ]; then echo "ablauf.sh: docker inspect fehlgeschlagen (Messcontainer können nicht geprüft werden, nichts entfernt): $fehler" >&2; return 1; fi
  while read -r n e; do
    [ -n "$n" ] || continue
    n="${n#/}"
    if [ "${e:-}" = 1 ]; then ziele+=("$n"); else echo "ablauf.sh: Etikett centric.vm-messung=1 fehlt an Container $n: wird NICHT entfernt" >&2; rc=1; fi
  done <<<"$zeilen"
  if [ "${#ziele[@]}" -gt 0 ]; then run "$DOCKER" rm -f "${ziele[@]}" || rc=1; fi
  return "$rc"
}
bereinigen() { # EXIT: bei Fehler, Abbruch oder Signal während einer Messung Messcontainer und lauf/ entfernen
  local rc=$?
  trap - EXIT
  [ -z "$WATCH" ] || kill "$WATCH" 2>/dev/null || true
  if [ "$TROCKEN" != 1 ] && [ "$AUFRAEUMEN" = 1 ] && [ "$rc" -ne 0 ]; then
    local j; j=$(jobs -p 2>/dev/null || true)
    # shellcheck disable=SC2086
    [ -z "$j" ] || kill $j 2>/dev/null || true
    messcontainer_entfernen >/dev/null 2>&1 || true
    rm -rf "${BASIS:?}/lauf"
    [ -z "$SAAT_NEU" ] || rm -rf "${SAAT_NEU:?}"      # kein Teilstand einer abgebrochenen Saat
  fi
  exit "$rc"
}

# --- Befehle -----------------------------------------------------------
vorpruefung() {
  kopf "Vorprüfung: nur lesend"
  run nproc
  run free -m
  run uptime
  run df -h "$(dirname "$BASIS")"
  run bash -c 'command -v flock jq sha256sum nice ionice setsid nohup >/dev/null'
  run "$DOCKER" ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
  run "$DOCKER" inspect --format '{{.Id}} {{.Name}} {{.State.Health.Status}} {{.RestartCount}} {{.State.OOMKilled}} {{.State.StartedAt}} Memory={{.HostConfig.Memory}} MemorySwap={{.HostConfig.MemorySwap}} NanoCpus={{.HostConfig.NanoCpus}}' "$PROD"
  run "$DOCKER" stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.PIDs}}'
  run "$DOCKER" image inspect --format '{{.Id}} {{.Created}}' "$BILD"
  [ "$BILD_SAAT" = "$BILD" ] || run "$DOCKER" image inspect --format '{{.Id}} {{.Created}}' "$BILD_SAAT"
  run "$DOCKER" ps -a --filter label=centric.vm-messung=1 --format '{{.Names}} {{.Status}}'
  run "$DOCKER" inspect --type container --format "$ETIKETT_FORMAT" "${MESS_NAMEN[@]}" || true   # fehlende Container: docker meldet Exit 1, das ist hier der Normalfall
  if lesen_ok; then
    [ -z "$("$DOCKER" ps -a -q --filter label=centric.vm-messung=1)" ] || fehler "Reste einer früheren Messung vorhanden (aufraeumen)"
    local vorhanden; vorhanden=$("$DOCKER" inspect --type container --format "$ETIKETT_FORMAT" "${MESS_NAMEN[@]}" 2>/dev/null || true)
    [ -z "$vorhanden" ] || fehler "Container mit festen Messnamen vorhanden (auch ohne Etikett, nicht anfassen): $(tr '\n' ' ' <<<"$vorhanden")"
  fi
  run test -b "$BLOCKDEV"
  run bash -c 'cd "$1" && sha256sum -c SHA256SUMS' _ "$KIT"
}
anlegen() {
  kopf "Messordner anlegen (nur unterhalb von $BASIS)"
  run install -d -m 700 "$BASIS" "$BASIS/saat" "$BASIS/lauf" "$BASIS/ergebnisse"
}
PROBE_SKRIPT='for f in memory.max memory.swap.max cpu.max cpu.weight cpuset.cpus.effective pids.max io.max; do echo "$f=$(cat /sys/fs/cgroup/$f 2>&1)"; done; echo "uid=$(id -u)"; echo "node=$(node -v)"; timeout -s TERM -k 10 5 sleep 1; echo timeout-ok; echo ok'
probe_pruefen() { # $1 Profil, $2 Ausgabe des Probecontainers
  local mb cpus quota f soll fehlt=()
  profil "$1"; mb="${P_MEM%m}"; cpus="$P_CPU"
  quota=$(awk -v c="$cpus" 'BEGIN { printf "%d", c * 100000 }')
  local -A S=([memory.max]=$((mb * 1048576)) [memory.swap.max]=0 [cpu.max]="$quota 100000" [cpu.weight]="$SOLL_GEWICHT"
              [cpuset.cpus.effective]="$SOLL_KERNE_ANZEIGE" [pids.max]="$SOLL_PIDS")
  for f in "${!S[@]}"; do soll="${S[$f]}"; grep -qxF "$f=$soll" <<<"$2" || fehlt+=("$f (soll $soll)"); done
  grep -qE "^io\.max=.*rbps=$((SOLL_LESEN_MB * 1048576)) wbps=$((SOLL_SCHREIBEN_MB * 1048576))( |$)" <<<"$2" || fehlt+=("io.max (soll rbps=$((SOLL_LESEN_MB * 1048576)) wbps=$((SOLL_SCHREIBEN_MB * 1048576)))")
  grep -qx 'uid=1000' <<<"$2" || fehlt+=("uid (soll 1000)")
  grep -qx 'timeout-ok' <<<"$2" || fehlt+=("timeout im Bild")
  [ "${#fehlt[@]}" -eq 0 ] || fehler "Probe $1: Grenze weicht ab oder fehlt: ${fehlt[*]}"
}
probe() {
  kopf "Probecontainer: je ein Wegwerfcontainer mit den Grenzen von Server, Last, Saat und Werkzeug (kein Server, kein Mount); liest und vergleicht die cgroup-Grenzen"
  messlauf_beginnen
  local p out
  for p in server last saat werkzeug; do
    wache_pruefen
    grenzen_fuer "$p"
    out=$(run "$DOCKER" run --rm --name vm-probe "${GR[@]}" --network none "$BILD" sh -c "$PROBE_SKRIPT")
    if [ "$TROCKEN" = 1 ]; then printf '%s\n' "$out"; else probe_pruefen "$p" "$out"; echo "Probe $p: Grenzen wie vorgesehen"; fi
  done
}
WACHE_START_SKRIPT='setsid nohup nice -n 19 bash "$1/wache.sh" --basis "$2" --max-sekunden 10800 >/dev/null 2>&1 </dev/null &'
wache_start() {
  kopf "Wache starten (liest nur; entfernt im Ernstfall nur Messcontainer mit Etikett)"
  if lesen_ok; then
    ! wache_laeuft || fehler "Wache läuft schon (wache-stop zuerst)"
    [ ! -e "$ERG/ABBRUCH" ] || fehler "ungeklärter ABBRUCH (ergebnisse/ABBRUCH): klären, dann ablauf.sh abbruch-quittieren"
  fi
  run bash -c "$WACHE_START_SKRIPT" _ "$SK" "$BASIS"
  if lesen_ok; then
    for _ in $(seq 1 40); do sleep 0.5; wache_grund >/dev/null && return 0; done
    fehler "Wache läuft nicht (ergebnisse/wache.log): $(wache_grund || true)"
  fi
}
WACHE_STOP_SKRIPT='pid=$(cat "$1/wache.pid" 2>/dev/null || true); if [[ "$pid" =~ ^[0-9]+$ ]] && tr "\0" " " < "/proc/$pid/cmdline" 2>/dev/null | grep -q wache.sh; then kill -TERM "$pid"; else echo "keine Wache"; fi'
wache_stop() {
  kopf "Wache beenden (nur der eigene Prozess, nach Prüfung von /proc/<pid>/cmdline auf wache.sh)"
  run bash -c "$WACHE_STOP_SKRIPT" _ "$ERG"
}
abbruch_quittieren() {
  kopf "ABBRUCH klären: Befund bleibt als ABBRUCH.<Zeit> erhalten"
  if lesen_ok; then [ -e "$ERG/ABBRUCH" ] || fehler "kein ABBRUCH vorhanden"; fi
  run mv "$ERG/ABBRUCH" "$ERG/ABBRUCH.$(date +%s)"
}
saat() {
  name_pruefen "$1"; saat_args "$1"
  kopf "Saat $1: synthetischer Datenstand unter Temp-Namen $1.neu, am Ende umbenannt (Container vm-saat, ohne Netz, 1,5 GiB)"
  SAAT_NEU="$BASIS/saat/$1.neu"
  messlauf_beginnen
  grenzen_fuer saat
  run rm -rf "${BASIS:?}/saat/$1.neu"
  wache_pruefen
  run "$DOCKER" run --rm --name vm-saat "${GR[@]}" --network none -e NODE_OPTIONS=--max-old-space-size=1024 \
    -v "$KIT:/mess:ro" -v "$BASIS/saat:/messdaten" "$BILD_SAAT" \
    timeout -s TERM -k 10 900 node /mess/werkzeug/vps-messung/saat.mjs --out "/messdaten/$1.neu" --code /app "${SAAT[@]}"
  run rm -rf "${BASIS:?}/saat/$1"
  run mv "$BASIS/saat/$1.neu" "$BASIS/saat/$1"
  SAAT_NEU=""
}
lastlauf() { # $1 Name, $2 Zeitgrenze, danach Argumente von lauf.mjs
  local n="$1" zg="$2"; shift 2
  grenzen_fuer last
  wache_pruefen
  run "$DOCKER" run --rm --name vm-last "${GR[@]}" --network container:vm-server \
    -v "$KIT:/mess:ro" -v "$BASIS/lauf:/messdaten:ro" -v "$BASIS/ergebnisse:/ergebnisse" "$BILD" \
    timeout -s TERM -k 10 $((zg + 30)) node /mess/werkzeug/vps-messung/lauf.mjs --ziel 127.0.0.1:3000 --daten /messdaten --ausgabe "/ergebnisse/$n.jsonl" --zeitgrenze "$zg" "$@"
}
HOST_SKRIPT='CG=/sys/fs/cgroup/system.slice/docker-$("$1" inspect --format "{{.Id}}" vm-server).scope; { echo "== $3 $(date -u +%FT%TZ)"; for f in memory.peak memory.events cpu.stat; do echo "-- $f"; cat "$CG/$f" 2>&1 || true; done; } >> "$2"'
LOG_SKRIPT='"$1" logs --tail 80 vm-server >> "$2" 2>&1 || true'
messen() {
  local n="$1"; name_pruefen "$n"; [ "$(feld "$n" '.werkzeug // false')" = false ] || fehler "$n ist eine Werkzeugmessung (werkzeug $n)"
  local zg; zg=$(feld "$n" '.zeitgrenze'); [[ "$zg" =~ ^[0-9]+$ ]] || fehler "Zeitgrenze im Plan ungültig"
  zusatz_env "$n"
  [ "$TROCKEN" = 1 ] || [ -d "$BASIS/saat/$n" ] || fehler "Saat fehlt: ablauf.sh saat $n"
  messlauf_beginnen
  kopf "Messung $n: frischer Stand aus der Saat (niedrige Priorität)"
  run rm -rf "${BASIS:?}/lauf"
  run nice -n 19 ionice -c 3 cp -a "$BASIS/saat/$n" "$BASIS/lauf"
  grenzen_fuer server
  kopf "Messserver starten (Speichergrenze 512 MiB wie die Produktion, aber OHNE Swap: strenger als die Produktion, die Swap bis 512 MiB hat)"
  local bezug='$BEZUG_MS'
  if [ "$TROCKEN" = 1 ]; then echo '$ BEZUG_MS=$(date +%s%3N)'; else bezug=$(date +%s%3N); fi
  wache_pruefen
  run "$DOCKER" run -d --name vm-server "${GR[@]}" --network none "${SERVER_ENV[@]}" "${ZUSATZ[@]}" \
    -v "$BASIS/lauf/data:/data" -v "$BASIS/lauf/zustand:/zustand" "$BILD" \
    timeout -s TERM -k 10 $((zg + 120)) node server.mjs
  kopf "Last fahren (Container vm-last im Netz des Messservers; nur loopback)"
  local rc=0 teil
  local erste; mapfile -t erste < <(feld "$n" '.last[]')
  lastlauf "$n" "$zg" --bezug-ms "$bezug" "${erste[@]}" || rc=$?
  if [ "$(feld "$n" '.dann // [] | length')" -gt 0 ] || [ "$TROCKEN" = 1 ]; then
    while IFS= read -r teil; do
      [ -n "$teil" ] || continue
      local a; mapfile -t a < <(jq -r '.[]' <<<"$teil")
      lastlauf "$n" "$zg" "${a[@]}" || rc=$?
    done < <(feld "$n" '(.dann // [])[] | tojson')
  fi
  kopf "Werte des Messservers sichern, dann stoppen und entfernen"
  run bash -c "$HOST_SKRIPT" _ "$DOCKER" "$BASIS/ergebnisse/$n.host.txt" "$n"
  run bash -c "$LOG_SKRIPT" _ "$DOCKER" "$BASIS/ergebnisse/$n.serverlog.txt"
  run "$DOCKER" inspect --format 'OOMKilled={{.State.OOMKilled}} ExitCode={{.State.ExitCode}} Status={{.State.Status}}' vm-server
  run "$DOCKER" stop -t 20 vm-server
  run "$DOCKER" rm vm-server
  run rm -rf "${BASIS:?}/lauf"
  [ "$rc" = 0 ] || echo "ablauf.sh: Last endete mit Code $rc (Abbruch oder Befund: ergebnisse/$n.jsonl)" >&2
  return "$rc"
}
werkzeug() {
  local n="$1"; name_pruefen "$n"; [ "$(feld "$n" '.werkzeug // false')" = true ] || fehler "$n ist keine Werkzeugmessung"
  [ "$TROCKEN" = 1 ] || [ -d "$BASIS/saat/$n" ] || fehler "Saat fehlt: ablauf.sh saat $n"
  messlauf_beginnen
  kopf "Werkzeuglauf $n (Container vm-werkzeug, ohne Netz)"
  run rm -rf "${BASIS:?}/lauf"
  run nice -n 19 ionice -c 3 cp -a "$BASIS/saat/$n" "$BASIS/lauf"
  run install -d -m 700 "$BASIS/lauf/sicherungen"
  grenzen_fuer werkzeug
  wache_pruefen
  run "$DOCKER" run --rm --name vm-werkzeug "${GR[@]}" --network none \
    -v "$KIT:/mess:ro" -v "$BASIS/lauf/data:/data" -v "$BASIS/lauf/sicherungen:/sicherungen" -v "$BASIS/ergebnisse:/ergebnisse" "$BILD" \
    timeout -s TERM -k 10 600 node /mess/werkzeug/vps-messung/werkzeuge.mjs --code /app --daten /data --ziel /sicherungen --ausgabe "/ergebnisse/$n.jsonl"
  run rm -rf "${BASIS:?}/lauf"
}
aufraeumen() {
  kopf "Aufräumen: nur Messcontainer mit Etikett und lauf/ (Ergebnisse und Saat bleiben)"
  local rc=0
  messcontainer_entfernen || rc=$?
  run rm -rf "${BASIS:?}/lauf"
  return "$rc"
}
abgeholt() {
  kopf "Bestätigen: ergebnisse/ ist auf dem Lenovo angekommen und geprüft"
  run touch "$ERG/.abgeholt"
}
rueckbau() {
  kopf "Rückbau: Messcontainer, Messordner (nur nach Abholung der Ergebnisse), Messbild"
  if [ "$TROCKEN" = 1 ]; then run test -e "$ERG/.abgeholt"; fi     # Marke aus „abgeholt“
  if lesen_ok; then [ -e "$ERG/.abgeholt" ] || fehler "ergebnisse/ ist nicht als abgeholt bestätigt (erst holen und prüfen, dann ablauf.sh abgeholt)"; fi
  local rc=0
  messcontainer_entfernen || rc=$?
  [ "$rc" = 0 ] || fehler "Rückbau abgebrochen: ein Container mit Messnamen gehört nicht zur Messung (siehe oben)"
  run rm -rf "${BASIS:?}"
  # Nur das eigens übertragene Messbild; ein Produktionsbild (centric-dp:…) wird nie entfernt.
  if [[ "$BILD" == centric-vm:* ]]; then run "$DOCKER" image rm "$BILD"; else echo "# Bild $BILD bleibt (kein centric-vm-Messbild)"; fi
}

# --- Aufruf ---------------------------------------------------------------
ARGS=()
for a in "$@"; do if [ "$a" = --trocken ]; then TROCKEN=1; else ARGS+=("$a"); fi; done
set -- "${ARGS[@]+"${ARGS[@]}"}"
befehl="${1:-}"; [ $# -eq 0 ] || shift
trap bereinigen EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
trap 'exit 129' HUP
basis_pruefen
keine_args() { [ $# -eq 0 ] || fehler "unbekannte Zusatzargumente: $*"; }
ein_arg() { [ $# -eq 1 ] || fehler "$befehl braucht genau einen Namen (ablauf.sh plan)"; }
case "$befehl" in
  plan) keine_args "$@"; jq -r '.messungen[] | "\(.name)\t\(.gruppe)\t\(.zeitgrenze)"' "$PLAN" ;;
  vorpruefung) keine_args "$@"; bild_pruefen; vorpruefung ;;
  anlegen) keine_args "$@"; anlegen ;;
  probe) keine_args "$@"; bild_pruefen; probe ;;
  wache-start) keine_args "$@"; wache_start ;;
  wache-stop) keine_args "$@"; wache_stop ;;
  abbruch-quittieren) keine_args "$@"; abbruch_quittieren ;;
  saat) ein_arg "$@"; bild_pruefen; saat "$1" ;;
  messen) ein_arg "$@"; bild_pruefen; messen "$1" ;;
  werkzeug) ein_arg "$@"; bild_pruefen; werkzeug "$1" ;;
  aufraeumen) keine_args "$@"; aufraeumen ;;
  abgeholt) keine_args "$@"; abgeholt ;;
  rueckbau) keine_args "$@"; bild_pruefen; rueckbau ;;
  *) aufruf ;;
esac
