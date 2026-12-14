#!/usr/bin/env bash
# Trockenuebung Hostverlust (AO-6, Nachweis: docs/acc45/hostverlust-trockenuebung.md).
# Nur synthetische Daten, nur ein Wegwerfverzeichnis unter /tmp (wird am Ende entfernt), nur Loopback, Wegwerf-Pfeffer.
# Beruehrt weder Produktion noch eine echte .env; startet nur eigene Server und beendet nur diese (nach PID).
# restic ist nicht beteiligt: Repository und Kopie ausserhalb des Hosts sind als Verzeichnisse modelliert.
# Aufruf (isoliert): werkzeug/isoliert.sh --zeit 600 -- bash werkzeug/hostverlust-uebung/lauf.sh
set -Eeuo pipefail
umask 077
HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="$(cd "$HIER/../.." && pwd)"
W="$(mktemp -d /tmp/hostverlust-XXXXXX)"
export APP CENTRIC_ABLAGE=dateien NODE_ENV=production CENTRIC_LAUSCHADRESSE=127.0.0.1 CENTRIC_UEBERWACHUNG=aus CENTRIC_AUFRAEUMEN=aus
export CENTRIC_APP_WURZEL="$APP"
T0=$(date +%s.%N); ST=$T0
log() { local n; n=$(date +%s.%N); printf '[%6.1f s] %s\n' "$(echo "$n - $T0" | bc -l)" "$*"; }
dauer() { local n; n=$(date +%s.%N); printf '%.1f' "$(echo "$n - $ST" | bc -l)"; ST=$n; }
SERVER_PIDS=()
fehl() { log "FEHLER: $*"; exit 1; }
ende() { for p in "${SERVER_PIDS[@]:-}"; do [[ -n "$p" ]] && kill "$p" 2>/dev/null || true; done; rm -rf -- "$W"; }
trap ende EXIT

PFEFFER="$(openssl rand -base64 24)"; FALSCH="$(openssl rand -base64 24)"
# Node-Aufruf mit Umgebung; Zustand "-" = ohne CENTRIC_ZUSTAND
nd() { local d="$1" z="$2" pf="$3"; shift 3
  if [[ "$z" == - ]]; then env -u CENTRIC_ZUSTAND CENTRIC_DATEN="$d" CENTRIC_PFEFFER="$pf" PORT=1 node "$@"
  else CENTRIC_DATEN="$d" CENTRIC_ZUSTAND="$z" CENTRIC_PFEFFER="$pf" PORT=1 node "$@"; fi; }
WERK="$APP/werkzeug/ablage-sicherung.mjs"

log "1. Ausgangshost (Modell): Ablage, Zustand, lokale Saetze, Repository-Modell; Pfeffer in getrennter Verwahrung"
mkdir -m 700 -p "$W/alt/daten" "$W/alt/zustand" "$W/alt/sicherung/lokal" "$W/alt/restic-repo" "$W/aussen" "$W/verwahrung"
printf '%s\n' "$PFEFFER" > "$W/verwahrung/pfeffer"
nd "$W/alt/daten" "$W/alt/zustand" "$PFEFFER" "$APP/deploy/sicherung/ci/befuellte-testdaten.mjs" --erwartung "$W/erwartung.json" 2>&1 | tail -1
nd "$W/alt/daten" "$W/alt/zustand" "$PFEFFER" "$HIER/testdaten-zusatz.mjs" | tail -1
log "   Dateien in der Ablage: $(find "$W/alt/daten" -type f | wc -l)"

log "2. Sicherung erzeugen, pruefen, Kopie ausserhalb des Hosts ablegen und dort gegenpruefen"
ST=$(date +%s.%N)
nd "$W/alt/daten" - "$PFEFFER" "$WERK" sichern --quelle "$W/alt/daten" --ziel "$W/alt/sicherung/lokal" | sed 's/^/   | /'
SATZ="$(basename "$(ls -d "$W"/alt/sicherung/lokal/centric-sicherung-*)")"
cp -a "$W/alt/sicherung/lokal/$SATZ" "$W/alt/restic-repo/"
cp -a "$W/alt/sicherung/lokal/$SATZ" "$W/aussen/"
mkdir -m 700 "$W/aussen-buecher"
for b in zugang-widerrufe.json konto-widerrufe.json loeschungen.json; do [[ -f "$W/alt/zustand/$b" ]] && cp -p "$W/alt/zustand/$b" "$W/aussen-buecher/"; done
nd "$W/aussen" - "$PFEFFER" "$WERK" pruefen --sicherung "$W/aussen/$SATZ" | sed 's/^/   | /'
log "   Satz $SATZ, Dauer $(dauer) s"

log "3. Hostverlust: alles auf dem Ausgangshost wird entfernt"
rm -rf -- "$W/alt"
[[ "$(find "$W" -name FERTIG -not -path "$W/aussen/*" | wc -l)" == 0 ]] || { log "FEHLER: Modell nicht sauber"; exit 1; }
log "   Kontrolle Modell: ausser der Kopie ausserhalb liegt kein Satz mehr vor"

log "4. Abgelehnte Eingaben (Zielverzeichnis bleibt leer)"
neg() { local name="$1"; shift; local d="$W/neg-$name"; mkdir -m 700 -p "$d/daten"
  set +e; "$@" "$d" > "$d/aus.txt" 2>&1; local c=$?; set -e
  local leer; leer="$([[ -z "$(ls -A "$d/daten")" ]] && echo ja || echo nein)"
  log "   $name: Ausgang $c, Ziel leer: $leer"
  [[ "$c" != 0 && "$leer" == ja ]] || fehl "Negativfall $name wurde nicht abgelehnt"; }
f_pfeffer() { nd "$1/daten" - "$FALSCH" "$WERK" wiederherstellen --sicherung "$W/aussen/$SATZ" --ziel "$1/daten" --ohne-serverpruefung; }
f_ohnepfeffer() { env -u CENTRIC_PFEFFER -u CENTRIC_ZUSTAND CENTRIC_DATEN="$1/daten" PORT=1 node "$WERK" wiederherstellen --sicherung "$W/aussen/$SATZ" --ziel "$1/daten" --ohne-serverpruefung; }
mkdir -p "$W/neg-beschaedigt"; cp -a "$W/aussen/$SATZ" "$W/neg-beschaedigt/$SATZ"
f1="$(find "$W/neg-beschaedigt/$SATZ/daten" -type f | head -1)"; printf 'X' | dd of="$f1" bs=1 seek=3 conv=notrunc status=none
f_beschaedigt() { nd "$1/daten" - "$PFEFFER" "$WERK" wiederherstellen --sicherung "$W/neg-beschaedigt/$SATZ" --ziel "$1/daten" --ohne-serverpruefung; }
mkdir -p "$W/neg-unfertig"; cp -a "$W/aussen/$SATZ" "$W/neg-unfertig/$SATZ"; rm "$W/neg-unfertig/$SATZ/FERTIG"
f_unfertig() { nd "$1/daten" - "$PFEFFER" "$WERK" wiederherstellen --sicherung "$W/neg-unfertig/$SATZ" --ziel "$1/daten" --ohne-serverpruefung; }
neg falscher-pfeffer f_pfeffer; neg ohne-pfeffer f_ohnepfeffer; neg veraenderte-datei f_beschaedigt; neg satz-ohne-FERTIG f_unfertig

start() { # name daten zustand port
  ! curl -s -o /dev/null "http://127.0.0.1:$4/gesund" || fehl "Port $4 ist schon belegt"
  CENTRIC_DATEN="$2" CENTRIC_ZUSTAND="$3" CENTRIC_PFEFFER="$PFEFFER" PORT="$4" node "$APP/server.mjs" > "$W/$1.log" 2>&1 & SPID=$!
  SERVER_PIDS+=("$SPID")
  # Der Port muss frei gewesen sein: ein fremder Server auf demselben Port zaehlt nicht als Erfolg.
  for i in $(seq 1 100); do
    kill -0 "$SPID" 2>/dev/null || fehl "Server $1 beendet sich (Port $4 belegt?): $(tail -n 2 "$W/$1.log" | tr '\n' ' ')"
    curl -s -o /dev/null "http://127.0.0.1:$4/gesund" && kill -0 "$SPID" 2>/dev/null && return 0; sleep 0.2
  done; fehl "Server $1 startet nicht"; }
stoppen() { kill "$SPID" 2>/dev/null || true; wait "$SPID" 2>/dev/null || true; }
sondieren() { local p="$1" g k c
  g="$(curl -s -w ' %{http_code}' "http://127.0.0.1:$p/gesund")"
  k="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -H "origin: http://127.0.0.1:$p" -d '{"email":"uebung-konto@example.org","passwort":"Uebung-Wegwerf-Passwort-1"}' "http://127.0.0.1:$p/api/account/anmelden")"
  c="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -H "origin: http://127.0.0.1:$p" -d '{"zugangscode":"UEB-ZUGANG-0001"}' "http://127.0.0.1:$p/api/anmelden")"
  echo "   /gesund: $g | Anmeldung Konto: HTTP $k | Anmeldung Zugangscode: HTTP $c"
  [[ "$g" == *'"status":"ok"'*200 && "$k" == 200 && "$c" == 200 ]] || fehl "Anmeldeprobe auf Port $p nicht wie erwartet"; }
abgleich() { # satz daten
  mkdir -m 700 -p "$W/hilfen" "$W/z-leer"
  for h in abgleich.mjs bestaende-zaehlen.mjs; do sed "s#\"/app/server/lib/#\"$APP/server/lib/#g" "$APP/deploy/sicherung/hilfen/$h" > "$W/hilfen/$h"; done
  nd "$2" "$W/z-leer" "$PFEFFER" "$W/hilfen/abgleich.mjs" "$1" "$2" 2>/dev/null | tail -1 | sed 's/^/   Manifest-Abgleich: /'
  nd "$2" "$W/z-leer" "$PFEFFER" "$W/hilfen/bestaende-zaehlen.mjs" 2>/dev/null | tail -1 | sed 's/^/   Bestaende: /'; }

P1="$(cat "$W/verwahrung/pfeffer")"
log "5. Durchlauf A: neuer Host, Satz und Pfeffer aus der Verwahrung; ohne Zustand zurueckspielen, Buecher neu, Schluesselepoche"
mkdir -m 700 -p "$W/n1/daten" "$W/n1/zustand"; ST=$(date +%s.%N)
nd "$W/n1/daten" - "$P1" "$WERK" wiederherstellen --sicherung "$W/aussen/$SATZ" --ziel "$W/n1/daten" --ohne-serverpruefung 2>&1 | grep -E 'Wiederhergestellt' | sed 's/^/   | /'
log "   Zeit wiederherstellen: $(dauer) s"
abgleich "$W/aussen/$SATZ" "$W/n1/daten"
for cmd in kontowiderrufbuch-neu widerrufbuch-neu; do nd "$W/n1/daten" "$W/n1/zustand" "$P1" "$WERK" $cmd --zustand "$W/n1/zustand" --daten "$W/n1/daten" --ohne-serverpruefung --alte-zugaenge-freigeben UEBUNG-A | sed 's/^/   | /'; done
nd "$W/n1/daten" "$W/n1/zustand" "$P1" "$WERK" schluessel-erneuern --zustand "$W/n1/zustand" --daten "$W/n1/daten" --ohne-serverpruefung | sed 's/^/   | /'
log "   Zeit Buecher und Epoche: $(dauer) s"
start a "$W/n1/daten" "$W/n1/zustand" 4411; log "   Server bereit nach $(dauer) s"; sondieren 4411; stoppen

log "6. Durchlauf B: neuer Host, Satz und Kopie der Buecher; ein Schritt mit --zustand und --widerrufbuch-kopie"
mkdir -m 700 -p "$W/n2/daten" "$W/n2/zustand"; ST=$(date +%s.%N)
nd "$W/n2/daten" "$W/n2/zustand" "$P1" "$WERK" wiederherstellen --sicherung "$W/aussen/$SATZ" --ziel "$W/n2/daten" --zustand "$W/n2/zustand" --widerrufbuch-kopie "$W/aussen-buecher" --ohne-serverpruefung 2>&1 | grep -E 'Wiederhergestellt' | sed 's/^/   | /'
log "   Zeit wiederherstellen mit Kopie: $(dauer) s"
start b "$W/n2/daten" "$W/n2/zustand" 4413; sondieren 4413; stoppen
log "FERTIG, Gesamtdauer $(printf '%.0f' "$(echo "$(date +%s.%N) - $T0" | bc -l)") s"
