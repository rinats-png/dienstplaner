#!/usr/bin/env bash
# Trockenuebung Hostverlust (AO-6, Nachweis: docs/acc45/hostverlust-trockenuebung.md).
# Nur synthetische Daten, nur ein Wegwerfverzeichnis unter /tmp (wird am Ende entfernt), nur Loopback, Wegwerf-Pfeffer.
# Beruehrt weder Produktion noch eine echte .env; startet nur eigene Server und beendet nur diese (nach PID).
# restic ist nicht beteiligt: Repository und Kopie ausserhalb des Hosts sind als Verzeichnisse modelliert.
# Aufruf (isoliert): werkzeug/isoliert.sh --zeit 600 -- bash werkzeug/hostverlust-uebung/lauf.sh
set -Eeuo pipefail
umask 077
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
W="$(mktemp -d /tmp/hostverlust-XXXXXX)"
export APP CENTRIC_ABLAGE=dateien NODE_ENV=production CENTRIC_LAUSCHADRESSE=127.0.0.1 CENTRIC_UEBERWACHUNG=aus CENTRIC_AUFRAEUMEN=aus
export CENTRIC_APP_WURZEL="$APP"
T0=$(date +%s.%N); ST=$T0
t() { local n; n=$(date +%s.%N); printf '[%6.1f s] ' "$(echo "$n - $T0" | bc -l)"; }
log() { t; printf '%s\n' "$*"; }
dauer() { local n; n=$(date +%s.%N); printf '%.1f' "$(echo "$n - $ST" | bc -l)"; ST=$n; }
SERVER_PIDS=()
ende() { for p in "${SERVER_PIDS[@]:-}"; do [[ -n "$p" ]] && kill "$p" 2>/dev/null || true; done; rm -rf -- "$W"; }
trap ende EXIT

PFEFFER="$(openssl rand -base64 24)"; FALSCH="$(openssl rand -base64 24)"
# Knoten: Umgebung je Aufruf setzen; ZUSTAND "-" = ohne CENTRIC_ZUSTAND
nd() { local d="$1" z="$2" pf="$3"; shift 3
  if [[ "$z" == - ]]; then env -u CENTRIC_ZUSTAND CENTRIC_DATEN="$d" CENTRIC_PFEFFER="$pf" PORT=1 node "$@"
  else CENTRIC_DATEN="$d" CENTRIC_ZUSTAND="$z" CENTRIC_PFEFFER="$pf" PORT=1 node "$@"; fi; }
WERK="$APP/werkzeug/ablage-sicherung.mjs"

# ---------------------------------------------------------------- 1. alter Host aufbauen
log "1. Alter Host (Modell): data, zustand, lokale Saetze, restic-Repository-Modell, .env mit Wegwerf-Pfeffer"
mkdir -m 700 -p "$W/alt/daten" "$W/alt/zustand" "$W/alt/sicherung/lokal" "$W/alt/restic-repo" "$W/aussen" "$W/verwahrung"
printf 'CENTRIC_PFEFFER=%s\n' "$PFEFFER" > "$W/alt/.env"
printf '%s\n' "$PFEFFER" > "$W/verwahrung/pfeffer"        # Pfeffer-Verwahrung (Passwortmanager-Modell), getrennt vom Host
nd "$W/alt/daten" "$W/alt/zustand" "$PFEFFER" "$APP/deploy/sicherung/ci/befuellte-testdaten.mjs" --erwartung "$W/erwartung.json" 2>&1 | tail -1
nd "$W/alt/daten" "$W/alt/zustand" "$PFEFFER" "$APP/werkzeug/hostverlust-uebung/ereignisse.mjs" seed "$W/seed.json" | tail -1
log "   Dateien in data: $(find "$W/alt/daten" -type f | wc -l), Zustandsdateien: $(ls "$W/alt/zustand" | tr '\n' ' ')"

# ---------------------------------------------------------------- 2. Sicherung und Kopie ausserhalb
log "2. Sicherung erzeugen (ablage-sicherung sichern), pruefen, Kopie ausserhalb des Hosts ablegen und dort gegenpruefen"
ST=$(date +%s.%N)
nd "$W/alt/daten" - "$PFEFFER" "$WERK" sichern --quelle "$W/alt/daten" --ziel "$W/alt/sicherung/lokal" | sed 's/^/   | /'
SATZ="$(basename "$(ls -d "$W"/alt/sicherung/lokal/centric-sicherung-*)")"
cp -a "$W/alt/sicherung/lokal/$SATZ" "$W/alt/restic-repo/"          # Modell: Repository liegt auf dem Host (restic nicht installiert)
cp -a "$W/alt/sicherung/lokal/$SATZ" "$W/aussen/"                    # Modell: Kopie ausserhalb (nur der Satz, Byte-Kopie)
nd "$W/aussen" - "$PFEFFER" "$WERK" pruefen --sicherung "$W/aussen/$SATZ" | sed 's/^/   | /'
log "   Satz $SATZ, Dauer $(dauer) s"

# ---------------------------------------------------------------- 3. Ereignisse nach der Sicherung
log "3. Ereignisse NACH der Sicherung: Zugangscode widerrufen, Konto gesperrt, Verlustfall eingeloest, Einstellung geaendert"
nd "$W/alt/daten" "$W/alt/zustand" "$PFEFFER" "$APP/werkzeug/hostverlust-uebung/ereignisse.mjs" nach "$W/seed.json" | tail -1
nd "$W/alt/daten" "$W/alt/zustand" "$PFEFFER" "$APP/werkzeug/hostverlust-uebung/ereignisse.mjs" lesen "$W/seed.json" | tail -1 | sed 's/^/   alt: /'
mkdir -m 700 "$W/aussen-widerrufbuch"
cp -p "$W/alt/zustand/zugang-widerrufe.json" "$W/alt/zustand/konto-widerrufe.json" "$W/aussen-widerrufbuch/"   # nur fuer Variante 2
cp -p "$W/alt/zustand/verlust-eingeloest.jsonl" "$W/verlustbuch-kopie.jsonl"                                  # nur fuer die Gegenprobe der Blindheit

# ---------------------------------------------------------------- 4. Hostverlust
log "4. HOSTVERLUST: alles auf dem Host (data, zustand, .env, lokale Saetze, Repository-Modell) ist weg"
rm -rf -- "$W/alt"
log "   auffindbare Saetze ausserhalb der Kopie: $(find "$W" -name FERTIG -not -path "$W/aussen/*" | wc -l)  (Variante 0: ohne Kopie ausserhalb ist nichts wiederherstellbar)"

# ---------------------------------------------------------------- 5. Negativfaelle an der Kopie
log "5. Negativfaelle an Kopien der Kopie (Zielverzeichnis bleibt leer)"
neg() { local name="$1"; shift; local d="$W/neg-$name"; mkdir -m 700 -p "$d/daten"
  set +e; "$@" "$d" > "$d/aus.txt" 2>&1; local c=$?; set -e
  log "   $name: Exit $c, Ziel leer: $([[ -z "$(ls -A "$d/daten")" ]] && echo ja || echo NEIN), Meldung: $(grep -m1 -E 'FEHLER|nicht|fehlt' "$d/aus.txt" | cut -c1-150)"; }
f_pfeffer() { nd "$1/daten" - "$FALSCH" "$WERK" wiederherstellen --sicherung "$W/aussen/$SATZ" --ziel "$1/daten" --ohne-serverpruefung; }
cp -a "$W/aussen/$SATZ" "$W/neg-beschaedigt-satz"; mkdir -p "$W/neg-beschaedigt"; mv "$W/neg-beschaedigt-satz" "$W/neg-beschaedigt/$SATZ"
f1="$(find "$W/neg-beschaedigt/$SATZ/daten" -type f | head -1)"; printf 'X' | dd of="$f1" bs=1 seek=3 conv=notrunc status=none
f_beschaedigt() { nd "$1/daten" - "$PFEFFER" "$WERK" wiederherstellen --sicherung "$W/neg-beschaedigt/$SATZ" --ziel "$1/daten" --ohne-serverpruefung; }
mkdir -p "$W/neg-unfertig"; cp -a "$W/aussen/$SATZ" "$W/neg-unfertig/$SATZ"; rm "$W/neg-unfertig/$SATZ/FERTIG"
f_unfertig() { nd "$1/daten" - "$PFEFFER" "$WERK" wiederherstellen --sicherung "$W/neg-unfertig/$SATZ" --ziel "$1/daten" --ohne-serverpruefung; }
f_ohnepfeffer() { env -u CENTRIC_PFEFFER -u CENTRIC_ZUSTAND CENTRIC_DATEN="$1/daten" PORT=1 node "$WERK" wiederherstellen --sicherung "$W/aussen/$SATZ" --ziel "$1/daten" --ohne-serverpruefung; }
neg falscher-pfeffer f_pfeffer; neg ohne-pfeffer f_ohnepfeffer; neg beschaedigter-satz f_beschaedigt; neg satz-ohne-FERTIG f_unfertig

# ---------------------------------------------------------------- Server-Probe
start() { # name daten zustand port  -> setzt SPID
  CENTRIC_DATEN="$2" CENTRIC_ZUSTAND="$3" CENTRIC_PFEFFER="$PFEFFER" PORT="$4" node "$APP/server.mjs" > "$W/$1.log" 2>&1 & SPID=$!
  SERVER_PIDS+=("$SPID")
  for i in $(seq 1 100); do curl -s -o /dev/null "http://127.0.0.1:$4/gesund" && return 0; sleep 0.2; done; echo "Server startet nicht" >&2; return 1; }
sondieren() { local p="$1"
  local g k c
  g="$(curl -s -w ' %{http_code}' "http://127.0.0.1:$p/gesund")"
  k="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -H "origin: http://127.0.0.1:$p" -d '{"email":"uebung-konto@example.org","passwort":"Uebung-Wegwerf-Passwort-1"}' "http://127.0.0.1:$p/api/account/anmelden")"
  c="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -H "origin: http://127.0.0.1:$p" -d '{"zugangscode":"UEB-ZUGANG-0001"}' "http://127.0.0.1:$p/api/anmelden")"
  echo "   /gesund: $g | Anmeldung Konto (nach Sicherung gesperrt): HTTP $k | Anmeldung Zugangscode (nach Sicherung widerrufen): HTTP $c"; }
stoppen() { kill "$SPID" 2>/dev/null || true; wait "$SPID" 2>/dev/null || true; }
protokoll() { grep -E 'Widerrufbuch|Verlustbuch|Sicherungsschl|WARNUNG|KRITISCH' "$W/$1.log" | cut -c1-230 | sed 's/^/   log: /'; }
abgleich() { # satz daten
  mkdir -m 700 -p "$W/hilfen"; for h in abgleich.mjs bestaende-zaehlen.mjs; do sed "s#\"/app/server/lib/#\"$APP/server/lib/#g" "$APP/deploy/sicherung/hilfen/$h" > "$W/hilfen/$h"; done
  nd "$2" "$W/z-leer" "$PFEFFER" "$W/hilfen/abgleich.mjs" "$1" "$2" 2>/dev/null | tail -1 | sed 's/^/   Manifest-Abgleich: /'
  nd "$2" "$W/z-leer" "$PFEFFER" "$W/hilfen/bestaende-zaehlen.mjs" 2>/dev/null | tail -1 | sed 's/^/   Bestaende: /'; }
mkdir -m 700 "$W/z-leer"

# ---------------------------------------------------------------- 6. Variante 1 (Sicherungssaetze ausserhalb, sonst nichts)
log "6. VARIANTE 1: nur der Satz ausserhalb + Pfeffer aus der Verwahrung; keine Kopie der Widerrufbuecher, kein Verlustbuch"
P1="$(cat "$W/verwahrung/pfeffer")"
mkdir -m 700 -p "$W/n1/daten" "$W/n1/zustand"; ST=$(date +%s.%N)
log "6a. naechstliegender Weg laut Anleitung: wiederherstellen --zustand (Buecher fehlen)"
set +e; nd "$W/n1/daten" "$W/n1/zustand" "$P1" "$WERK" wiederherstellen --sicherung "$W/aussen/$SATZ" --ziel "$W/n1/daten" --zustand "$W/n1/zustand" --ohne-serverpruefung 2>&1 | sed 's/^/   | /'; c=${PIPESTATUS[0]}; set -e
log "    Exit $c, data danach leer: $([[ -z "$(ls -A "$W/n1/daten")" ]] && echo ja || echo nein)"
log "6b. Weg, der funktioniert: ohne Zustand zurueckspielen, dann Buecher bewusst neu, dann Schluesselepoche"
nd "$W/n1/daten" - "$P1" "$WERK" pruefen --sicherung "$W/aussen/$SATZ" | sed 's/^/   | /'
nd "$W/n1/daten" - "$P1" "$WERK" wiederherstellen --sicherung "$W/aussen/$SATZ" --ziel "$W/n1/daten" --ohne-serverpruefung 2>&1 | grep -E 'Wiederhergestellt|Hinweis' | cut -c1-140 | sed 's/^/   | /'
log "    Zeit pruefen + wiederherstellen: $(dauer) s"
abgleich "$W/aussen/$SATZ" "$W/n1/daten"
cp -a "$W/n1" "$W/n1c"                                               # Zustand fuer 6d: ohne Buecher
rm -rf -- "$W/n1/zustand"; mkdir -m 700 "$W/n1/zustand"; rm -rf -- "$W/n1c/zustand"; mkdir -m 700 "$W/n1c/zustand"
ST=$(date +%s.%N)
for cmd in kontowiderrufbuch-neu widerrufbuch-neu; do nd "$W/n1/daten" "$W/n1/zustand" "$P1" "$WERK" $cmd --zustand "$W/n1/zustand" --daten "$W/n1/daten" --ohne-serverpruefung | sed 's/^/   | /'; done
nd "$W/n1/daten" "$W/n1/zustand" "$P1" "$WERK" schluessel-erneuern --zustand "$W/n1/zustand" --daten "$W/n1/daten" --ohne-serverpruefung | sed 's/^/   | /'
log "    Zeit Buecher + Epoche: $(dauer) s"
start v1 "$W/n1/daten" "$W/n1/zustand" 4411; log "    Server gestartet nach $(dauer) s"; sondieren 4411; stoppen; protokoll v1
log "    Zustand nach Start: $(cd "$W/n1/zustand"; stat -c '%n %a' * | tr '\n' ' ')"
nd "$W/n1/daten" "$W/n1/zustand" "$P1" "$APP/werkzeug/hostverlust-uebung/ereignisse.mjs" lesen "$W/seed.json" | tail -1 | sed 's/^/   neu (Variante 1): /'
set +e; nd "$W/n1/daten" "$W/n1/zustand" "$P1" "$APP/werkzeug/verlustfaelle-pruefen.mjs" 2>&1 | sed 's/^/   verlustfaelle-pruefen: /'; c=${PIPESTATUS[0]}; set -e
log "    verlustfaelle-pruefen Exit $c (0 = kein Befund; der eingeloeste Fall ist dem neuen Host unbekannt)"
log "6c. Gegenprobe: dieselbe Wiederherstellung, aber der Zustand enthaelt (hypothetisch) eine Kopie des Verlustbuchs"
cp -p "$W/verlustbuch-kopie.jsonl" "$W/n1/zustand/verlust-eingeloest.jsonl"
set +e; nd "$W/n1/daten" "$W/n1/zustand" "$P1" "$APP/werkzeug/verlustfaelle-pruefen.mjs" 2>&1 | sed 's/^/   verlustfaelle-pruefen: /'; c=${PIPESTATUS[0]}; set -e
log "    verlustfaelle-pruefen Exit $c (2 = Befund: ersetzter Faktor gilt wieder)"
log "6d. Folge, wenn die Buecher NICHT neu angelegt werden (Server gegen leeren Zustand)"
start v1c "$W/n1c/daten" "$W/n1c/zustand" 4412; sondieren 4412; stoppen; protokoll v1c

# ---------------------------------------------------------------- 7. Variante 2 (Satz + Kopie der Widerrufbuecher ausserhalb)
log "7. VARIANTE 2 (hypothetisch): zusaetzlich liegt eine Kopie der beiden Widerrufbuecher ausserhalb"
mkdir -m 700 -p "$W/n2/daten" "$W/n2/zustand"; ST=$(date +%s.%N)
nd "$W/n2/daten" "$W/n2/zustand" "$P1" "$WERK" wiederherstellen --sicherung "$W/aussen/$SATZ" --ziel "$W/n2/daten" --zustand "$W/n2/zustand" --widerrufbuch-kopie "$W/aussen-widerrufbuch" --ohne-serverpruefung 2>&1 | grep -E 'Widerrufbuch|Wiederhergestellt' | cut -c1-200 | sed 's/^/   | /'
log "    Zeit wiederherstellen mit Kopie: $(dauer) s"
start v2 "$W/n2/daten" "$W/n2/zustand" 4413; sondieren 4413; stoppen; protokoll v2
nd "$W/n2/daten" "$W/n2/zustand" "$P1" "$APP/werkzeug/hostverlust-uebung/ereignisse.mjs" lesen "$W/seed.json" | tail -1 | sed 's/^/   neu (Variante 2): /'
log "FERTIG, Gesamtdauer $(printf '%.0f' "$(echo "$(date +%s.%N) - $T0" | bc -l)") s"
