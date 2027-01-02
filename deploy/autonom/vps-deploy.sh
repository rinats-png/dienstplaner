#!/usr/bin/env bash
# =====================================================================
#  vps-deploy.sh — ein vom Tor gebautes Bild aus genau einem Commit ausliefern (W226, Schalter des Tors)
#  Weg bei ausgesetzter Digest-Vorgabe (F14a): compose.override.yml mit Bild-Tag centric-dp:<sha8>.
#  deploy.sh/ruecksprung.sh (Digest, Freigabeliste) bleiben der Weg für Registry-Bilder.
#
#  Aufruf NUR durch tor/tor.sh (E-DEPLOY-1a, H2): ohne CENTRIC_BILD_ID bricht das Skript ab. Es baut nicht.
#    vps-deploy.sh <commit 40 hex> <sha256 des Quellarchivs> [--trocken|--ausfuehren]
#  Ohne --ausfuehren ist es IMMER ein Trockenlauf: nur lesend, keine Datei, kein Protokoll, kein Bau.
#
#  Ablauf mit --ausfuehren (bricht beim ersten Fehler ab):
#    1 Vorprüfung  2 Bild des Tors benennen und prüfen  3 Probe auf Kopien (neu, dann alt auf demselben Stand)
#    4 Sicherung und Wiederherstellungsprobe  5 Dienst anhalten, Rückwegsatz .vor-<ST>  6 Wechsel
#    7 Nachprüfung  8 Sicherungskonfig umstellen, Sicherung und Probe danach
#  Scheitert etwas zwischen 5 und 6 vor dem Start: alter Stand wird wieder gestartet.
#  Scheitert der Start oder irgendeine Nachprüfung, nachdem das neue Bild gestartet wurde: R0, nie ein Rückweg. Der Dienst wird
#  angehalten (abschalten.sh), compose.override.yml und CENTRIC_PROD_IMAGE bleiben auf dem neuen Stand, der Rückwegsatz gilt als
#  verbraucht (nicht zurückspielen), Rückgabe 7 (8, wenn nicht sicher angehalten). Das neue Bild könnte Daten angefasst haben, die das
#  alte nicht liest; die Entscheidung trifft der Betreiber nach Anleitung. Die Datenverträglichkeit (ED-7 A, deploy/rueckweg-daten.py)
#  steuert nur noch den Vermerk rueckweg=erlaubt|gesperrt, den das Tor führt, nicht einen Start des alten Bildes in diesem Lauf.
#  Bevor das neue Bild startet, schreibt das Skript die Marke $CENTRIC_VERZ/.neu-gestartet (Zeit, Bild-ID, Aufrufer; gemeinsam mit
#  ausliefern.sh): Scheitert das Schreiben, startet das neue Bild nicht. Ein Wiederanlauf des bisherigen Bildes geschieht nur, solange
#  die Marke kein anderes Bild nennt.
#
#  Rücksprungschutz (fail-closed): Vor jeder Handlung am Bestand fragt das Skript ruecksprung.sh (--pruefen=ausliefern, für den
#  Neustart des bisherigen Stands --pruefen=neustart) nach dem Bild, das gestartet werden soll: das neue Bild (auch beim Rückweg
#  des Tors), das Rückwegbild für den Vermerk rueckweg=erlaubt und das bisherige Bild vor seinem Wiederanlauf. Jeder Ausgang außer 0,
#  auch ein fehlendes Skript, heißt: dieses Bild wird nicht gestartet. Der Dienst bleibt dann aus (R0, Rückgabe 8).
#
#  Sperren (fail-closed): $CENTRIC_VERZ/FREIGEGEBENE-IMAGES.md muss lesbar und gültig sein; weder der
#  Commit noch das neue Bild noch das Rückwegbild dürfen gesperrt sein. Ein Commit, auf den schon einmal
#  umgeschaltet wurde (deploy-verwendet.txt), wird nicht erneut ausgeliefert.
#
#  Rückwegsatz .vor-<ST> (700/600): Frist CENTRIC_RUECKWEG_FRIST_TAGE; verschlüsselte Fassung über
#  rueckweg-sichern.sh, wenn der Kopienschlüssel besteht. Gelöscht wird hier NIE (F14d: nur mit
#  Freigabe des Betreibers).
#
#  Protokoll: $CENTRIC_VERZ/deploy-protokoll-<ST>.txt (600) — nur eigene Meldungen, Zahlen, Bild-IDs,
#  keine Werte der .env, keine Logzeilen. Ausgaben der Unterprogramme stehen in ~/deploy-logs (600).
#
#  CENTRIC_BILD_ID=sha256:<64 hex> (Pflicht): Das Tor hat
#  das Bild mit seinem eigenen Dockerfile gebaut und abgenommen, hier wird es nur als centric-dp:<sha8> markiert
#  und geprüft (Revision-Label = Commit). CENTRIC_TOR_RUECKWEG=1 ⇒ Stufe-A-Rückweg
#  auf den vorigen freigegebenen Stand: die Einmal-Sperre deploy-verwendet.txt gilt dann nicht, alles andere schon.
#  CENTRIC_COMPOSE (freigabe-lib.sh) ersetzt compose.yml durch die Datei des Tors.
#
#  Rückgabe: 0 ausgeliefert / Trockenlauf gut · 1 gescheitert, Rückweg erreicht · 2 Aufruf
#  · 3 ausgeliefert, aber Sicherung danach offen · 4 abgebrochen, alter Stand unverändert
#  · 7 gescheitert nach dem Start des neuen Bildes: R0, Dienst angehalten, kein Rückweg, Entscheidung des Betreibers
#  · 8 SOFORT von Hand nachsehen (R0 oder Wiederanlauf nicht sicher; Dienst bleibt aus, wenn die Prüfung den Wiederanlauf verweigert)
#
#  Umgebung: CENTRIC_BILD_ID (Pflicht), CENTRIC_VERZ, CENTRIC_QUELLARCHIV, CENTRIC_SICHERUNG_VERZ, CENTRIC_SICHERUNG_KONFIG,
#    CENTRIC_OEFFENTLICH, CENTRIC_WARTEZEIT (150, >= 90),
#    CENTRIC_PROBE_WARTEZEIT (120, >= 90), CENTRIC_PROBE_RUHE (20), CENTRIC_TAKT (2),
#    CENTRIC_FREIGABEN, CENTRIC_KOPIEN_SCHLUESSEL, CENTRIC_RUECKWEG_FRIST_TAGE (14, 1..999),
#    CENTRIC_SPIEGEL (Spiegel des Tors für den Inhaltsvergleich bei „datenumstellung=keine“; ohne ihn gibt es dort keinen
#    automatischen Rückweg), CENTRIC_RW_ERGEBNIS (Datei, in die „ja“ oder „nein“ der Rückweg-Automatik geschrieben wird)
# =====================================================================
# „a && b || abbruch“ ist hier gewollt (abbruch endet immer); Trap-Funktionen gelten shellcheck als unerreichbar.
# shellcheck disable=SC2015,SC2317,SC2329
set -uo pipefail
umask 077

HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export CENTRIC_VERZ="${CENTRIC_VERZ:-/opt/apps/centric-dienstplanung}"
export CENTRIC_PROTOKOLL="${CENTRIC_PROTOKOLL:-$CENTRIC_VERZ/betrieb-protokoll.log}"
# shellcheck source=deploy/freigabe-lib.sh
source "$HIER/../freigabe-lib.sh" || exit 2

HAERTUNG="$HIER/../haertung-pruefen.sh"
ABSCHALTEN="$HIER/../abschalten.sh"
SMOKE="$HIER/../deploy-smoke.mjs"
LESEN="$HIER/bestand-lesen.mjs"
RUECKWEG_SICHERN="$HIER/../rueckweg-sichern.sh"
RUECKWEG_DATEN="$HIER/../rueckweg-daten.py"
RUECKSPRUNG="$HIER/../ruecksprung.sh"
# Pfade, die bei „datenumstellung=keine“ zwischen laufender Revision und Commit mechanisch gleich sein müssen.
INHALT_PFADE=(server.mjs server src package.json package-lock.json)
DATENSTAND_PFAD="deploy/rueckweg-datenstand"
RUECKWEG_VORSCHAU="$HIER/../sicherung/rueckweg-loeschvorschau.sh"
KOPIEN_SCHLUESSEL="${CENTRIC_KOPIEN_SCHLUESSEL:-$HOME/.config/centric-sicherung/kopien.schluessel}"
FRIST_TAGE="${CENTRIC_RUECKWEG_FRIST_TAGE:-14}"
VERWENDET="$CENTRIC_VERZ/deploy-verwendet.txt"
ARCHIV="${CENTRIC_QUELLARCHIV:-$HIER/../../../quelle.tar}"
SICH_VERZ="${CENTRIC_SICHERUNG_VERZ:-$HOME/centric-sicherung}"
SICH_KONFIG="${CENTRIC_SICHERUNG_KONFIG:-$HOME/.config/centric-sicherung/env}"
# Tor-Modus (E-DEPLOY-1 Scheibe 3): Sicherung, Probe und die eine Sicherungskonfiguration gehören dem Betriebskonto
# (Cron als admin). root führt sie nur als dieses Konto aus und folgt keinem Pfad in dessen Verzeichnissen.
SICH_BENUTZER="${CENTRIC_SICHERUNG_BENUTZER:-}"
OEFFENTLICH="${CENTRIC_OEFFENTLICH:-https://app.centric-dienstplanung.de}"
WARTEZEIT="${CENTRIC_WARTEZEIT:-150}"
PROBE_WARTEZEIT="${CENTRIC_PROBE_WARTEZEIT:-120}"
PROBE_RUHE="${CENTRIC_PROBE_RUHE:-20}"
TAKT="${CENTRIC_TAKT:-2}"
LOGMUSTER='error|fehler|EACCES|EROFS|unhandled|WARNUNG: Anfrage mit X-Forwarded-For'

PHASE="vor"          # vor → angehalten → gewechselt → fertig
PROTOKOLLDATEI="" LAUFLOG=/dev/null ARBEIT="" V="" GRUND=""
RW_AUTO=nein RW_GRUND=unbestimmt   # automatischer Rückweg erlaubt? (ED-7 A, rueckweg_daten_bestimmen)
PROBEN=()

# Ausgaben dürfen den Ablauf nie abbrechen (abgerissene SSH-Verbindung).
sag() {
  local z
  z="$(date -u +%T) $*"
  printf '%s\n' "$z" 2>/dev/null || true
  [[ -z "$PROTOKOLLDATEI" ]] || printf '%s\n' "$z" >>"$PROTOKOLLDATEI" 2>/dev/null || true
}
abbruch() { # vor jedem Wechsel
  sag "ABBRUCH (alter Stand unverändert): $*"
  [[ -z "$PROTOKOLLDATEI" ]] || protokoll "abgebrochen commit=$COMMIT: $*"
  exit 4
}

# --- Aufruf -----------------------------------------------------------
(($# >= 2 && $# <= 3)) || { fehler "Aufruf: $0 <commit 40 hex> <sha256 Archiv> [--trocken|--ausfuehren]"; exit 2; }
COMMIT="$1" SUMME="$2" MODUS="${3:---trocken}"
[[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]] || { fehler "Commit muss 40 Hex-Zeichen haben"; exit 2; }
[[ "$SUMME" =~ ^[0-9a-f]{64}$ ]] || { fehler "Prüfsumme muss 64 Hex-Zeichen haben"; exit 2; }
[[ "$MODUS" == --trocken || "$MODUS" == --ausfuehren ]] || { fehler "unbekannter Schalter: $MODUS"; exit 2; }
[[ "$WARTEZEIT" =~ ^[0-9]+$ ]] && ((WARTEZEIT >= 90)) || { fehler "CENTRIC_WARTEZEIT mindestens 90 s"; exit 2; }
[[ "$PROBE_WARTEZEIT" =~ ^[0-9]+$ ]] && ((PROBE_WARTEZEIT >= 90)) || { fehler "CENTRIC_PROBE_WARTEZEIT mindestens 90 s"; exit 2; }
[[ "$PROBE_RUHE" =~ ^[0-9]+(\.[0-9]+)?$ ]] || { fehler "CENTRIC_PROBE_RUHE ungültig"; exit 2; }
[[ "$TAKT" =~ ^[0-9]+(\.[0-9]+)?$ ]] || { fehler "CENTRIC_TAKT ungültig"; exit 2; }
[[ -z "${CENTRIC_MINDEST_FREI:-}" || "$CENTRIC_MINDEST_FREI" =~ ^[0-9]{1,12}$ ]] || { fehler "CENTRIC_MINDEST_FREI ungültig"; exit 2; }
[[ "$OEFFENTLICH" =~ ^https?://[A-Za-z0-9._:-]+$ ]] || { fehler "CENTRIC_OEFFENTLICH ungültig"; exit 2; }
[[ -z "$SICH_BENUTZER" || "$SICH_BENUTZER" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || { fehler "CENTRIC_SICHERUNG_BENUTZER ungültig"; exit 2; }
[[ "$FRIST_TAGE" =~ ^[1-9][0-9]{0,2}$ ]] || { fehler "CENTRIC_RUECKWEG_FRIST_TAGE 1 bis 999"; exit 2; }
BILD_ID="${CENTRIC_BILD_ID:-}" TOR_RUECKWEG="${CENTRIC_TOR_RUECKWEG:-}"
# Vom Tor: sein Spiegel (bare Repository) für den Inhaltsvergleich und eine Datei für das Ergebnis der Rückweg-Automatik.
RW_SPIEGEL="${CENTRIC_SPIEGEL:-}" RW_ERGEBNIS="${CENTRIC_RW_ERGEBNIS:-}"
[[ -z "$RW_SPIEGEL" || ("$RW_SPIEGEL" =~ ^/[A-Za-z0-9._/-]{1,200}$ && "$RW_SPIEGEL" != *..*) ]] || { fehler "CENTRIC_SPIEGEL ungültig"; exit 2; }
[[ -z "$RW_ERGEBNIS" || ("$RW_ERGEBNIS" =~ ^/[A-Za-z0-9._/-]{1,200}$ && "$RW_ERGEBNIS" != *..*) ]] || { fehler "CENTRIC_RW_ERGEBNIS ungültig"; exit 2; }
# H2: Es gibt keinen Weg, hier selbst zu bauen. Ohne das vom Tor freigegebene Bild geschieht nichts (auch kein Trockenlauf).
[[ -n "$BILD_ID" ]] || { fehler "CENTRIC_BILD_ID fehlt: Auslieferung nur über das Tor (tor/tor.sh), eigenes Bauen ist stillgelegt"; exit 2; }
[[ "$BILD_ID" =~ ^sha256:[0-9a-f]{64}$ ]] || { fehler "CENTRIC_BILD_ID muss sha256:<64 hex> sein"; exit 2; }
[[ -z "$TOR_RUECKWEG" || "$TOR_RUECKWEG" == 1 ]] || { fehler "CENTRIC_TOR_RUECKWEG nur als 1"; exit 2; }
NEU="centric-dp:${COMMIT:0:8}"

# --- Hilfen -----------------------------------------------------------
dienst_wert() { docker inspect -f "$1" "$CENTRIC_DIENST" 2>/dev/null; }
revision() { docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1" 2>/dev/null; }
warten_healthy() {
  local start=$SECONDS z
  while :; do
    z="$(dienst_wert '{{.State.Health.Status}}')"
    case "$z" in healthy) return 0 ;; unhealthy | "") return 1 ;; esac
    ((SECONDS - start < WARTEZEIT)) || return 1
    sleep "$TAKT"
  done
}
oeffentlich_ok() {
  local g c
  g="$(curl -q -s -m 15 "$OEFFENTLICH/gesund")" || return 1
  c="$(curl -q -s -m 15 -o /dev/null -w '%{http_code}' "$OEFFENTLICH/")" || return 1
  [[ "$g" == '{"status":"ok"}' && "$c" == 200 ]]
}
# Anzahl auffälliger Logzeilen; Rückgabe 1, wenn das Log nicht lesbar ist. Zeilen werden nie ausgegeben.
logtreffer() {
  local d="$ARBEIT/log"
  docker logs "$1" >"$d" 2>&1 || return 1
  grep -v '^Funktionen:' "$d" | grep -ciE "$LOGMUSTER" || true
  rm -f "$d"
}
manifest() { (cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum) | sha256sum; }

# Alle Nachprüfungen des Dienstes; $1 = erwartete Bild-ID. Setzt GRUND.
dienst_pruefen() {
  local n
  GRUND="nicht healthy innerhalb ${WARTEZEIT}s"; warten_healthy || return 1
  GRUND="laufende Bild-ID weicht ab"; [[ "$(dienst_wert '{{.Image}}')" == "$1" ]] || return 1
  GRUND="Härtung im Container weicht ab"; "$HAERTUNG" container >>"$LAUFLOG" 2>&1 || return 1
  GRUND="Smoke im Container fehlgeschlagen"; docker exec -i "$CENTRIC_DIENST" node --input-type=module - <"$SMOKE" >>"$LAUFLOG" 2>&1 || return 1
  GRUND="öffentlich nicht erreichbar (/gesund oder Startseite)"; oeffentlich_ok || return 1
  GRUND="Log nicht lesbar"; n="$(logtreffer "$CENTRIC_DIENST")" || return 1
  GRUND="Log mit $n auffälligen Zeilen"; [[ "$n" == 0 ]] || return 1
  GRUND="Container neu gestartet"; [[ "$(dienst_wert '{{.RestartCount}}')" == 0 ]] || return 1
  GRUND=""
}

# ED-7 A: Darf nach einem Fehlschlag des Wechsels automatisch auf das alte Bild zurückgegangen werden? Nur wenn der
# Commit selbst ausweist, dass das alte Bild mit den Daten des neuen arbeiten kann, gegen genau die laufende Revision.
# Gelesen wird die Erklärung aus dem Quellarchiv, dessen Prüfsumme die Vorprüfung schon bestätigt hat. Jede Abweichung,
# jeder Fehler, jede fehlende Angabe: nein. Setzt RW_AUTO (ja|nein) und RW_GRUND (festes Vokabular, keine Werte).
# Inhalt gleich? „datenumstellung=keine“ ist nur eine Behauptung der Datei; mechanisch belegt wird sie im Spiegel des Tors:
# Die Pfade des Servers und der Abhängigkeiten dürfen sich zwischen der laufenden Revision und dem Commit nicht
# unterscheiden. Ohne Spiegel, ohne auflösbare Revision, bei Fehler oder Abweichung: nein (Grund im festen Vokabular).
inhalt_gleich() {
  local voll
  [[ -n "$RW_SPIEGEL" && -d "$RW_SPIEGEL" && ! -L "$RW_SPIEGEL" ]] || { RW_GRUND=inhalt-nicht-pruefbar; return 1; }
  voll="$(spiegel_git rev-parse --verify --quiet "${ALTREV}^{commit}" 2>/dev/null)" || true
  [[ "$voll" =~ ^[0-9a-f]{40}$ && "$voll" == "$ALTREV"* ]] || { RW_GRUND=inhalt-nicht-pruefbar; return 1; }
  spiegel_git cat-file -e "${COMMIT}^{commit}" 2>/dev/null || { RW_GRUND=inhalt-nicht-pruefbar; return 1; }
  local rc=0
  spiegel_git diff --quiet "$voll" "$COMMIT" -- "${INHALT_PFADE[@]}" 2>/dev/null || rc=$?
  ((rc == 0)) && return 0
  ((rc == 1)) && RW_GRUND=inhalt-abweichend || RW_GRUND=inhalt-nicht-pruefbar
  return 1
}
spiegel_git() {
  /usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C HOME=/nonexistent GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null \
    GIT_TERMINAL_PROMPT=0 GIT_NO_REPLACE_OBJECTS=1 /usr/bin/timeout 300 git \
    -c core.hooksPath=/dev/null -c core.attributesFile=/dev/null -c protocol.allow=never -c gc.auto=0 \
    --git-dir="$RW_SPIEGEL" "$@" </dev/null
}

# Rücksprungschutz: fragt ruecksprung.sh nach einem lokalen Bild (Bild-ID). Rückgabe 0 nur bei Exit 0; ein fehlendes Skript, ein Fehler
# beim Aufruf und jeder andere Ausgang sind Verweigerung (fail-closed). Es ändert nichts; die Meldungen von ruecksprung.sh bestehen aus
# festen Wörtern und kommen ins Protokoll.
# $1 Art: ausliefern (Name, Inhalt, Spuren) | neustart (nur Spuren und Zustand); $2 Bild-ID; $3 Stelle (nur für das Protokoll).
# Zustandsstellen für das Zustandsmodell des Rückwegs: vorab (vor jedem Schreiben) | wechsel (nach dem Start des neuen Bilds) | angehalten
# (neues Bild nie gestartet) | rueckweg (Ziel des Tors). Das Gate fragt an jeder Stelle dieselbe Schnittstelle; ein unklarer Zustand ist Verweigerung.
GATE_AUS=""
ruecksprung_gate() {
  local rc=0 z
  GATE_AUS=""
  [[ "$1" == ausliefern || "$1" == neustart ]] || { GATE_AUS="Prüfart ungültig"; return 2; }
  [[ "$2" =~ ^sha256:[0-9a-f]{64}$ ]] || { GATE_AUS="Bild-ID ungültig"; return 2; }
  if [[ ! -f "$RUECKSPRUNG" ]]; then GATE_AUS="ruecksprung.sh fehlt"; return 4; fi
  GATE_AUS="$(CENTRIC_BILD_REPO=centric-dp /bin/bash "$RUECKSPRUNG" "--pruefen=$1" "$2" 2>&1 </dev/null)" || rc=$?
  if ((rc != 0)); then
    printf 'Rücksprungschutz (%s, %s): Ausgang %s\n' "$1" "${3:-?}" "$rc" >>"$LAUFLOG" 2>/dev/null || true
    while IFS= read -r z; do printf '  %s\n' "$z" >>"$LAUFLOG" 2>/dev/null || true; done <<<"$GATE_AUS"
  fi
  return "$rc"
}

# Marke des zuletzt gestarteten Bildes (gemeinsam mit ausliefern.sh): letzte Zeile "<Zeit> <Bild-ID> <Aufrufer>". MARKE_ID leer = keine Marke.
# marke_lesen: Rückgabe 1, wenn die Marke vorhanden, aber nicht eindeutig lesbar ist (Verweigerung). marke_erlaubt: Bild $1 ist das zuletzt
# gestartete oder es gibt noch keine Marke; jedes andere Bild wäre ein Rücksprung.
MARKE="$CENTRIC_VERZ/.neu-gestartet"
MARKE_ID=""
marke_lesen() {
  local z
  MARKE_ID=""
  [[ -e "$MARKE" || -L "$MARKE" ]] || return 0
  [[ -f "$MARKE" && ! -L "$MARKE" ]] || return 1
  z="$(tail -n 1 "$MARKE" 2>/dev/null)" || return 1
  [[ "$z" =~ ^[0-9TZ:-]+\ (sha256:[0-9a-f]{64})\ [a-z-]+$ ]] || return 1
  MARKE_ID="${BASH_REMATCH[1]}"
}
marke_erlaubt() { marke_lesen && [[ -z "$MARKE_ID" || "$MARKE_ID" == "$1" ]]; }

rueckweg_daten_bestimmen() {
  local aus nachweis umstellung
  RW_AUTO=nein RW_GRUND=unbestimmt
  if [[ -n "$TOR_RUECKWEG" ]]; then RW_GRUND=rueckweg-ohne-erklaerung; return 0; fi
  [[ -f "$RUECKWEG_DATEN" ]] || { RW_GRUND=hilfsprogramm-fehlt; return 0; }
  # Höchstens zwei Kilobyte; tar liest nur dieses eine Mitglied (ein Verweis oder ein Verzeichnis liefert nichts).
  aus="$(timeout 300 tar -xOf "$ARCHIV" -- "$DATENSTAND_PFAD" 2>/dev/null | head -c 2000 |
    python3 -I -S "$RUECKWEG_DATEN" pruefen --gegen "$ALTREV" 2>/dev/null)" || true
  if [[ "$aus" =~ ^RUECKWEG-AUTO\ ja\ datenumstellung=(keine|ja)\ nachweis=([A-Za-z0-9._/-]{1,120})$ ]]; then
    umstellung="${BASH_REMATCH[1]}" nachweis="${BASH_REMATCH[2]}"
    # Der Nachweis muss relativ im ausgelieferten Baum liegen (kein absoluter Pfad, kein .., kein Verweis ins Leere).
    if [[ "$nachweis" == /* || "$nachweis" == *..* || "$(timeout 300 tar -tf "$ARCHIV" -- "$nachweis" 2>/dev/null | head -n 1)" != "$nachweis" ]]; then
      RW_GRUND="nachweis-fehlt"
    elif [[ "$umstellung" == keine ]] && ! inhalt_gleich; then
      :   # RW_GRUND von inhalt_gleich
    else
      RW_AUTO=ja RW_GRUND="datenumstellung=$umstellung"
      # Auch mit ausgewiesener Datenverträglichkeit geht der Rückweg nur auf ein Bild, das den Rücksprungschutz besteht (Name, Inhalt, Spuren).
      if ! ruecksprung_gate ausliefern "$ALTID" vorab; then RW_AUTO=nein RW_GRUND=ruecksprungschutz; fi
    fi
  elif [[ "$aus" =~ ^RUECKWEG-AUTO\ nein\ (fehlt|ungueltig|widerspruch|nicht-vertraeglich|andere-basis|basis-unbekannt)$ ]]; then
    RW_GRUND="${BASH_REMATCH[1]}"
  fi
  return 0
}

override_zuruecksetzen() { cat "$V/compose.override.yml" >"$CENTRIC_VERZ/compose.override.yml"; }

# Ende aus alt_starten/rueckweg: räumt selbst auf, weil der EXIT-Trap dort schon abgearbeitet sein kann.
ende() { [[ -z "$ARBEIT" ]] || rm -rf -- "$ARBEIT"; exit "$1"; }

# R0: Dienst anhalten und prüfen, dass er steht; Bildzeile, Sicherungskonfiguration und Daten bleiben unverändert. Rückgabe 0 nur, wenn er aus ist.
r0_anhalten() {
  "$ABSCHALTEN" >>"$LAUFLOG" 2>&1 || true
  [[ "$(dienst_wert '{{.State.Running}}')" == false ]]
}
# Rückwegsätze, die nach dem Start eines neuen Bildes nicht mehr zurückgespielt werden (Endmeldung).
saetze_nennen() { local d; for d in "$CENTRIC_VERZ"/.vor-* "$CENTRIC_VERZ"/.rueck-*; do [[ -e "$d" ]] && printf '%s ' "$d"; done; return 0; }

# Nach dem Anhalten, aber vor dem Start des neuen Bilds: alten Container wieder starten, aber nur nach der Prüfung. Die Prüfung steht vor
# jeder Änderung der Bildzeile und vor jedem Start: Verweigert sie, bleiben Bildzeile und Sicherungskonfiguration, wie sie sind, und der
# Dienst wird angehalten (R0).
alt_starten() {
  trap '' INT TERM   # zuerst: der Rückweg selbst wird nicht unterbrochen, auch nicht vor dem Phasenwechsel
  PHASE="fertig"
  sag "Vor dem Start gescheitert: $* — Prüfung für den Wiederanlauf des alten Standes"
  if ! marke_erlaubt "$ALTID" || ! ruecksprung_gate neustart "$ALTID" angehalten; then
    if [[ -n "$MARKE_ID" && "$MARKE_ID" != "$ALTID" ]]; then GATE_AUS="Marke nennt ein anderes Bild als das bisherige"
    elif ! marke_lesen; then GATE_AUS="Marke nicht eindeutig lesbar"; fi
    sag "Der bisherige Stand wird nicht gestartet (Rücksprungschutz: ${GATE_AUS##*$'\n'}) — Bildzeile und Konfiguration bleiben unverändert, Dienst wird angehalten (R0)"
    if r0_anhalten; then
      sag "R0 erreicht: Dienst aus. Sofort von Hand nachsehen."
      protokoll "abgebrochen vor wechsel commit=$COMMIT: $*; alter stand nicht gestartet (ruecksprungschutz), R0 erreicht"
    else
      sag "R0 NICHT sicher erreicht — Dienst sofort von Hand anhalten"
      protokoll "abgebrochen vor wechsel commit=$COMMIT: $*; alter stand nicht gestartet (ruecksprungschutz), R0 NICHT sicher erreicht"
    fi
    ende 8
  fi
  if [[ -f "$V/compose.override.yml" ]]; then override_zuruecksetzen; fi
  if compose start "$CENTRIC_DIENST" >>"$LAUFLOG" 2>&1 && warten_healthy && [[ "$(dienst_wert '{{.Image}}')" == "$ALTID" ]]; then
    sag "ABBRUCH: alter Stand läuft wieder"
    protokoll "abgebrochen vor wechsel commit=$COMMIT: $*"
    ende 4
  fi
  sag "ALTER STAND STARTET NICHT — sofort von Hand nachsehen"
  protokoll "abgebrochen vor wechsel commit=$COMMIT: $*; alter stand NICHT gesund"
  ende 8
}

# Nach dem Start des neuen Bildes: nie ein Rückweg, immer R0. Das neue Bild hat gestartet und kann geschrieben haben (auch ohne sichtbare Spur);
# Bildzeile und Sicherungskonfiguration bleiben auf dem neuen Stand, der Rückwegsatz gilt als verbraucht, der Datenrückweg folgt nach Anleitung.
rueckweg() {
  local anlass="$*"
  trap '' INT TERM
  PHASE="fertig"
  sag "FEHLGESCHLAGEN: $anlass — R0: kein Rückweg nach dem Start des neuen Bildes, der Dienst wird angehalten"
  protokoll "fehlgeschlagen commit=$COMMIT: $anlass; R0 (kein rueckweg nach dem start des neuen bildes)"
  # Konfiguration der Sicherung auf den neuen Stand (data/ und zustand/ stammen jetzt vom neuen Bild); Fehler nur melden
  konfig_umstellen || sag "Hinweis: CENTRIC_PROD_IMAGE der Sicherung von Hand auf $NEUID abgleichen"
  if [[ -d "$V" ]] && mv "$V" "$V.verbraucht" 2>>"$LAUFLOG"; then V="$V.verbraucht"; else sag "Hinweis: Rückwegsatz nicht umbenennbar — nicht zurückspielen: ${V}"; fi
  if r0_anhalten; then
    sag "R0 erreicht: Dienst aus, Bildzeile und Konfiguration auf dem neuen Stand, data/ und zustand/ unverändert."
    sag "Rückwegsätze NICHT zurückspielen (das neue Bild hat gestartet): $(saetze_nennen)"
    protokoll "R0 erreicht nach fehlgeschlagenem wechsel; rueckwegsaetze nicht zurueckspielen"
    ende 7
  fi
  sag "R0 NICHT sicher erreicht — Dienst sofort von Hand anhalten (abschalten.sh); Rückwegsätze NICHT zurückspielen: $(saetze_nennen)"
  protokoll "R0 NICHT sicher erreicht nach fehlgeschlagenem wechsel"
  ende 8
}

am_ende() {
  local code=$? p
  trap - EXIT
  # Ein Signal kann mitten in einer umgeleiteten Funktion eintreffen: zurück auf die Ausgaben des Aufrufs.
  exec 1>&7 2>&8
  trap '' INT TERM
  for p in "${PROBEN[@]+"${PROBEN[@]}"}"; do docker rm -f "$p" >/dev/null 2>&1; done
  case "$PHASE" in
    angehalten) alt_starten "unerwartetes Ende (Code $code)" ;;
    gewechselt) rueckweg "unerwartetes Ende (Code $code)" ;;
  esac
  [[ -z "$ARBEIT" ]] || rm -rf -- "$ARBEIT"
  exit "$code"
}

# --- 1. Vorprüfung (nur lesend) ---------------------------------------
vorpruefung() {
  local f n envdatei="$CENTRIC_VERZ/.env" ov="$CENTRIC_VERZ/compose.override.yml" brauch frei
  [[ -z "${IMAGE_DIGEST+x}" ]] || abbruch "IMAGE_DIGEST ist in der Shell gesetzt"
  freigaben_pruefen && [[ -n "$(freigaben_lesen)" ]] || abbruch "Sperrliste fehlt, ist leer oder ungültig: $CENTRIC_FREIGABEN"
  if f="$(commit_gesperrt_grund "$COMMIT")"; then abbruch "Commit ist gesperrt: $f"; fi
  if [[ -z "$TOR_RUECKWEG" && -e "$VERWENDET" ]]; then
    n=0
    grep -q "^$COMMIT " "$VERWENDET" || n=$?
    ((n == 1)) || abbruch "auf diesen Commit wurde schon einmal umgeschaltet (oder $VERWENDET ist nicht lesbar)"
  fi
  # Rückweg des Tors: das Bild wurde schon ausgeliefert, ein Quellarchiv wird weder verlangt noch gelesen.
  [[ -n "$TOR_RUECKWEG" || (-f "$ARCHIV" && ! -L "$ARCHIV") ]] || abbruch "Datei fehlt oder ist ein Verweis: $ARCHIV"
  for f in "$envdatei" "$ov" "$CENTRIC_VERZ/compose.yml" "$HAERTUNG" "$ABSCHALTEN" "$SMOKE" "$LESEN" "$RUECKWEG_DATEN" \
    "$SICH_VERZ/sicherung-ausser-haus.sh" "$SICH_VERZ/wiederherstellung-probe.sh" "$SICH_KONFIG"; do
    [[ -f "$f" ]] || abbruch "Datei fehlt: $f"
  done
  [[ -d "$CENTRIC_VERZ/data" && -d "$CENTRIC_VERZ/zustand" ]] || abbruch "data/ oder zustand/ fehlt"
  for f in curl python3 sha256sum flock tar; do command -v "$f" >/dev/null 2>&1 || abbruch "$f fehlt"; done
  [[ -n "$TOR_RUECKWEG" || "$(sha256sum -- "$ARCHIV" | cut -d' ' -f1)" == "$SUMME" ]] || abbruch "Quellarchiv stimmt nicht mit der Prüfsumme überein"
  for f in CENTRIC_PFEFFER CENTRIC_VERTRAUTE_PROXYS; do
    [[ -n "$(env_wert "$envdatei" "$f")" ]] || abbruch "$f ist in der .env leer"
  done
  docker_erreichbar || abbruch "Docker antwortet nicht"

  [[ "$(grep -cE '^[[:space:]]*image:' "$ov")" == 1 ]] || abbruch "compose.override.yml braucht genau eine image-Zeile"
  ALT="$(sed -nE 's/^[[:space:]]*image:[[:space:]]*(centric-dp:[A-Za-z0-9._-]+)[[:space:]]*$/\1/p' "$ov")"
  [[ -n "$ALT" ]] || abbruch "image-Zeile ist nicht centric-dp:<tag>"
  [[ "$ALT" != "$NEU" ]] || abbruch "$NEU ist bereits eingetragen"
  ALTID="$(bild_id "$ALT")"
  [[ "$ALTID" =~ ^sha256:[0-9a-f]{64}$ ]] || abbruch "altes Bild $ALT fehlt lokal — kein Rückweg"
  ALTREV="$(revision "$ALT")"
  [[ "$ALTREV" =~ ^[0-9a-f]{40}$ ]] || ALTREV="${ALT#centric-dp:}"
  [[ "$ALTREV" =~ ^[0-9a-f]{7,40}$ ]] || ALTREV=unbekannt
  rueckweg_daten_bestimmen
  if [[ -n "$RW_ERGEBNIS" && ! -L "$RW_ERGEBNIS" ]]; then printf '%s\n' "$RW_AUTO" >"$RW_ERGEBNIS" 2>/dev/null || true; fi
  if f="$(gesperrt_grund "$ALTID")" || f="$(commit_gesperrt_grund "$ALTREV")"; then
    abbruch "Rückwegbild $ALT ist gesperrt — kein zulässiger Rückweg: $f"
  fi
  # Das Bild, das gestartet werden soll (neues Bild; beim Rückweg des Tors das Rückwegziel), besteht den Rücksprungschutz oder es geschieht nichts.
  marke_erlaubt "$ALTID" || abbruch "Marke $MARKE nennt ein anderes Bild als das laufende ($ALT) oder ist nicht eindeutig lesbar: Zustand unklar (Rücksprungschutz), nichts verändert"
  ruecksprung_gate ausliefern "$BILD_ID" vorab || abbruch "Rücksprungschutz: das Zielbild $BILD_ID wird nicht ausgeliefert (${GATE_AUS##*$'\n'})"
  [[ "$(dienst_wert '{{.State.Health.Status}}')" == healthy ]] || abbruch "laufender Dienst ist nicht healthy"
  [[ "$(dienst_wert '{{.Image}}')" == "$ALTID" ]] || abbruch "laufendes Bild passt nicht zu compose.override.yml"
  oeffentlich_ok || abbruch "schon vor dem Wechsel nicht erreichbar (/gesund oder Startseite)"
  als_sicherung grep -qx "CENTRIC_PROD_IMAGE=$ALTID" "$SICH_KONFIG" || abbruch "CENTRIC_PROD_IMAGE der Sicherung ist nicht das laufende Bild"
  widerrufbuch_pin_pruefen
  "$HAERTUNG" config --trocken >/dev/null 2>&1 || abbruch "Härtung der aktuellen Konfiguration weicht ab"

  brauch="$(du -sbc "$CENTRIC_VERZ/data" "$CENTRIC_VERZ/zustand" | awk 'END { print $1 }')"
  for f in "$CENTRIC_VERZ" "$HOME"; do
    frei="$(df -P -B1 "$f" | awk 'NR == 2 { print $4 }')"
    [[ "$brauch" =~ ^[0-9]+$ && "$frei" =~ ^[0-9]+$ ]] || abbruch "Platz nicht ermittelbar"
    # 3 x Daten und mindestens 2 GiB (Bau, Probekopie, Rückwegsatz)
    n=$((3 * brauch + 2147483648))
    ((frei >= 10#${CENTRIC_MINDEST_FREI:-$n})) || abbruch "zu wenig Platz unter $f"
  done
}

# --- 3. Probe auf Kopien ------------------------------------------------
probe_starten() { # $1 Bild, $2 Name
  local start=$SECONDS lesbar n
  PROBEN+=("$2")
  docker rm -f "$2" >/dev/null 2>&1
  docker run -d --name "$2" --network none --read-only --cap-drop ALL --security-opt no-new-privileges:true \
    --user 1000:1000 --tmpfs /tmp --env-file "$CENTRIC_VERZ/.env" -e NODE_ENV=production -e PORT=3000 \
    -e CENTRIC_DATEN=/data -e CENTRIC_ABLAGE=dateien -e CENTRIC_ZUSTAND=/zustand \
    -v "$ARBEIT/data:/data" -v "$ARBEIT/zustand:/zustand" "$1" >>"$LAUFLOG" 2>&1 || abbruch "Probe $2: Start scheitert"
  # Die Kopie enthält .prozess: der Server wartet bis etwa 50 s auf die Sperre.
  until docker logs "$2" 2>&1 | grep "CENTRIC läuft auf Port" >/dev/null; do
    ((SECONDS - start < PROBE_WARTEZEIT)) || abbruch "Probe $2: nach ${PROBE_WARTEZEIT}s nicht bereit"
    [[ "$(docker inspect -f '{{.State.Running}}' "$2" 2>/dev/null)" == true ]] || abbruch "Probe $2: beendet sich beim Start"
    sleep "$TAKT"
  done
  sleep "$PROBE_RUHE"
  [[ "$(docker inspect -f '{{.State.Running}}' "$2" 2>/dev/null)" == true ]] || abbruch "Probe $2: läuft nicht"
  [[ "$(docker inspect -f '{{.RestartCount}}' "$2" 2>/dev/null)" == 0 ]] || abbruch "Probe $2: Neustart"
  docker exec -i "$2" node --input-type=module - <"$SMOKE" >>"$LAUFLOG" 2>&1 || abbruch "Probe $2: Smoke"
  lesbar="$(docker exec -i "$2" node --input-type=module - <"$LESEN" 2>>"$LAUFLOG")" || abbruch "Probe $2: Bestand nicht prüfbar"
  # Die Ablage meldet sich selbst auf stdout: nur die Ergebniszeile zählt.
  lesbar="$(grep -x 'LESBAR [0-9]* [0-9]*' <<<"$lesbar")"
  [[ "$lesbar" =~ ^LESBAR\ ([1-9][0-9]*)\ 0$ ]] || abbruch "Probe $2: Bestand nicht vollständig lesbar"
  n="$(logtreffer "$2")" || abbruch "Probe $2: Log nicht lesbar"
  [[ "$n" == 0 ]] || abbruch "Probe $2: $n auffällige Logzeilen"
  docker stop -t 30 "$2" >>"$LAUFLOG" 2>&1 || abbruch "Probe $2: Anhalten scheitert"
  [[ "$(docker inspect -f '{{.State.ExitCode}}' "$2" 2>/dev/null)" == 0 ]] || abbruch "Probe $2: Exitcode beim Anhalten"
  docker rm "$2" >>"$LAUFLOG" 2>&1
  sag "Probe $1 auf Kopien bestanden (lesbar/nicht lesbar: ${lesbar#LESBAR })"
}

als_sicherung() { # Befehl als Betriebskonto (Tor-Modus), sonst unverändert
  local heim
  if [[ -z "$SH_BENUTZER_GEPRUEFT" ]]; then "$@"; return; fi
  heim="$(getent passwd "$SICH_BENUTZER" | cut -d: -f6)"
  # Eigene Sitzung (setsid -w), keine geerbten Deskriptoren außer 0-2 (7/8 halten die Aufrufausgabe, das Protokoll
  # öffnet root; dazu alles, was der Aufrufer offen übergibt): stdin leer, Ausgabe nur über eine Pipe, die root
  # weiterschreibt. Geschlossen wird in der Teilshell alles über 2 außer 255 (Skriptdeskriptor der Shell).
  (
    for fd in /proc/"$BASHPID"/fd/*; do
      fd="${fd##*/}"
      [[ "$fd" =~ ^[0-9]+$ ]] && ((fd > 2 && fd != 255)) && exec {fd}>&-
    done
    exec setsid -w runuser -u "$SICH_BENUTZER" -- env -i HOME="$heim" PATH=/usr/local/bin:/usr/bin:/bin LC_ALL=C.UTF-8 "$@"
  ) </dev/null 2>&1 | cat
  return "${PIPESTATUS[0]}"
}
SH_BENUTZER_GEPRUEFT=""
if [[ -n "$SICH_BENUTZER" ]]; then
  [[ "$(getent passwd "$SICH_BENUTZER" | cut -d: -f3)" =~ ^[1-9][0-9]*$ ]] || { fehler "CENTRIC_SICHERUNG_BENUTZER unbekannt oder root"; exit 2; }
  SH_BENUTZER_GEPRUEFT=1
fi
sicherung_und_probe() {
  als_sicherung bash "$SICH_VERZ/sicherung-ausser-haus.sh" "$SICH_KONFIG" >>"$LAUFLOG" 2>&1 || return 1
  als_sicherung bash "$SICH_VERZ/wiederherstellung-probe.sh" "$SICH_KONFIG" >>"$LAUFLOG" 2>&1
}
# Nur lesende Warnprüfung für widerrufbuch.env neben der Sicherungskonfiguration (als Betriebskonto).
# Bricht die Auslieferung bewusst nicht ab, damit der Betreiber einen gedrifteten Stand nachziehen kann.
# Gibt neben der festen Kennung höchstens einen geprüften öffentlichen Bildverweis aus, nie andere .env-Inhalte.
widerrufbuch_pin_pruefen() {
  local wb aus anz wert
  wb="$(dirname "$SICH_KONFIG")/widerrufbuch.env"
  # shellcheck disable=SC2016
  aus="$(als_sicherung bash -c 'wb="$1" alt="$2"
    [[ -f "$wb" && ! -L "$wb" && -r "$wb" ]] || exit 0
    zeilen=0
    wert=""
    {
      while IFS= read -r z || [[ -n "$z" ]]; do
        case "$z" in
          CENTRIC_PROD_IMAGE=*)
            zeilen=$((zeilen + 1))
            wert="${z#CENTRIC_PROD_IMAGE=}"
            ;;
        esac
      done <"$wb"
    } 2>/dev/null || exit 0
    if ((zeilen == 0)); then
      printf "WB_PIN:fehlt\n"
    elif ((zeilen > 1)); then
      printf "WB_PIN:mehrdeutig:%d\n" "$zeilen"
    elif [[ "$wert" != "$alt" ]]; then
      if [[ -z "$wert" ]]; then
        printf "WB_PIN:abweichend:(leer)\n"
      elif ((${#wert} <= 256)) && [[ "$wert" =~ ^sha256:[0-9a-f]{64}$ || "$wert" =~ ^centric-dp:[A-Za-z0-9._-]{1,128}$ || "$wert" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)*(:[0-9]+)?(/[a-z0-9._-]+)+(@sha256:[0-9a-f]{64}|:[A-Za-z0-9._-]{1,128})$ ]]; then
        printf "WB_PIN:abweichend:%s\n" "$wert"
      else
        printf "WB_PIN:abweichend:(nicht darstellbarer Wert)\n"
      fi
    fi' _ "$wb" "$ALTID" 2>/dev/null)" || return 0
  case "$aus" in
    "") ;;
    "WB_PIN:fehlt")
      sag "WARNUNG: $wb enthält kein CENTRIC_PROD_IMAGE (erwartet: $ALTID) — konfig_umstellen() überspringt die Datei; von Hand auf das laufende Bild abgleichen (siehe docs/acc45/ABLOESEBUCH-STATUSBEREITSTELLUNG-1218.md) und danach widerrufbuch-sicherung.sh sowie widerrufbuch-probe.sh einmal von Hand ausführen"
      ;;
    "WB_PIN:mehrdeutig:"*)
      anz="${aus#WB_PIN:mehrdeutig:}"
      [[ "$anz" =~ ^[0-9]+$ ]] || return 0
      sag "WARNUNG: $wb enthält $anz Zeilen mit CENTRIC_PROD_IMAGE= (erwartet genau eine: $ALTID) — konfig_umstellen() aktualisiert mehrdeutige Stände nicht zuverlässig; von Hand bereinigen (siehe docs/acc45/ABLOESEBUCH-STATUSBEREITSTELLUNG-1218.md) und danach widerrufbuch-sicherung.sh sowie widerrufbuch-probe.sh einmal von Hand ausführen"
      ;;
    "WB_PIN:abweichend:"*)
      wert="${aus#WB_PIN:abweichend:}"
      sag "WARNUNG: $wb pinnt CENTRIC_PROD_IMAGE=$wert statt $ALTID — konfig_umstellen() überspringt abweichende *.env-Dateien (veralteter Stand in widerrufbuch-sicherung.sh/widerrufbuch-probe.sh); von Hand in $wb abgleichen (siehe docs/acc45/ABLOESEBUCH-STATUSBEREITSTELLUNG-1218.md) und danach widerrufbuch-sicherung.sh sowie widerrufbuch-probe.sh einmal von Hand ausführen"
      ;;
  esac
}
# CENTRIC_PROD_IMAGE alt → neu in der Sicherungskonfiguration und den *.env daneben (als Betriebskonto).
konfig_umstellen() {
  # shellcheck disable=SC2016
  als_sicherung bash -c 'k="$1" alt="$2" neu="$3" st="$4" offen=0
    for f in "$k" "$(dirname "$k")"/*.env; do
      [[ -f "$f" && ! -L "$f" ]] && grep -qx "CENTRIC_PROD_IMAGE=$alt" "$f" || continue
      cp -p "$f" "$f.vor-$st" && sed -i "s|^CENTRIC_PROD_IMAGE=$alt\$|CENTRIC_PROD_IMAGE=$neu|" "$f" || offen=1
    done
    exit "$offen"' _ "$SICH_KONFIG" "$ALTID" "$NEUID" "$ST"
}

# ======================================================================
if [[ "$MODUS" == --trocken ]]; then
  ARBEIT=""
  vorpruefung
  printf 'LAUFEND %s\n' "$ALTREV"
  sag "TROCKENLAUF — nichts verändert. Vorprüfung bestanden."
  sag "Plan: Bild $BILD_ID als $NEU (Commit $COMMIT), Probe auf Kopien, Sicherung + Probe, Rückwegsatz, Wechsel $ALT -> $NEU, Nachprüfung; Rückweg auf $ALT"
  sag "RUECKWEG-AUTOMATIK $RW_AUTO ($RW_GRUND)"
  exit 0
fi

deploy_sperre_nehmen 4 nein || exit $?
exec 7>&1 8>&2
trap '' HUP PIPE
trap 'exit 143' INT TERM
trap am_ende EXIT

ST="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$HOME/deploy-logs" && chmod 700 "$HOME/deploy-logs" || abbruch "Logverzeichnis nicht anlegbar"
LAUFLOG="$HOME/deploy-logs/deploy-$ST.log"
: >"$LAUFLOG" || abbruch "Laufprotokoll nicht schreibbar"
: >"$CENTRIC_VERZ/deploy-protokoll-$ST.txt" || abbruch "Protokoll nicht schreibbar"
PROTOKOLLDATEI="$CENTRIC_VERZ/deploy-protokoll-$ST.txt"
ARBEIT="$(mktemp -d "$HOME/deploy-arbeit.XXXXXX")" || abbruch "Arbeitsverzeichnis nicht anlegbar"

vorpruefung
protokoll "start commit=$COMMIT von=$ALT nach=$NEU rueckweg-automatik=$RW_AUTO ($RW_GRUND)"
sag "1 Vorprüfung bestanden; alt $ALT $ALTID"
sag "RUECKWEG-AUTOMATIK $RW_AUTO ($RW_GRUND)"

# --- 2. Bild des Tors ---------------------------------------------------
vorhanden="$(bild_id "$NEU")"
if [[ -n "$vorhanden" && "$vorhanden" != "$BILD_ID" ]]; then
  [[ "$(revision "$NEU")" == "$COMMIT" ]] || abbruch "$NEU gibt es schon mit anderer Revision"
fi
# Kein Bau: Nur das vom Tor gebaute und abgenommene Bild bekommt den Namen.
[[ "$(bild_id "$BILD_ID")" == "$BILD_ID" ]] || abbruch "vom Tor freigegebenes Bild fehlt lokal"
docker tag "$BILD_ID" "$NEU" >>"$LAUFLOG" 2>&1 || abbruch "Bild nicht benennbar"
NEUID="$(bild_id "$NEU")"
[[ "$NEUID" == "$BILD_ID" ]] || abbruch "Bild-ID weicht von der Freigabe ab"
[[ "$NEUID" != "$ALTID" ]] || abbruch "neues Bild fehlt oder gleicht dem alten"
# Einzige Ausnahme: Rückweg auf den Stand vor dem Tor (Startvermerk ohne Revision, Commit aus lauter Nullen).
[[ -n "$TOR_RUECKWEG" && "$COMMIT" =~ ^0{40}$ ]] || [[ "$(revision "$NEU")" == "$COMMIT" ]] || abbruch "Revision-Label weicht ab"
if grund="$(gesperrt_grund "$NEUID")"; then abbruch "neues Bild ist gesperrt: $grund"; fi
sag "2 Bild: $NEU $NEUID, Quellarchiv sha256 $SUMME, Registry-Digest: keiner (lokal gebaut, Dockerfile des Tors)"

# --- 3. Probe auf Kopien ------------------------------------------------
cp -a "$CENTRIC_VERZ/data" "$CENTRIC_VERZ/zustand" "$ARBEIT/" || abbruch "Probekopie scheitert"
probe_starten "$NEU" centric-probe-neu
probe_starten "$ALT" centric-probe-rueck
rm -rf -- "$ARBEIT/data" "$ARBEIT/zustand"
sag "3 Proben bestanden (neues Bild, danach altes Bild auf demselben Stand)"

# --- 4. Sicherung -------------------------------------------------------
sicherung_und_probe || abbruch "Sicherung oder Wiederherstellungsprobe scheitert"
sag "4 Sicherung und Wiederherstellungsprobe bestanden"

# --- 5. anhalten, Rückwegsatz --------------------------------------------
cd "$CENTRIC_VERZ" || abbruch "Verzeichnis fehlt"
V="$CENTRIC_VERZ/.vor-$ST"
mkdir -m 700 "$V" || abbruch "Rückwegsatz nicht anlegbar"
PHASE="angehalten"
sag "5 Dienst anhalten"
compose stop -t 30 "$CENTRIC_DIENST" >>"$LAUFLOG" 2>&1 || alt_starten "compose stop scheitert"
[[ "$(dienst_wert '{{.State.Running}}')" == false ]] || alt_starten "Dienst läuft trotz stop"
cp -a data zustand .env compose.override.yml "$V/" || alt_starten "Rückwegsatz: Kopie scheitert"
for t in data zustand; do
  a="$(manifest "$t")" && b="$(manifest "$V/$t")" && [[ "$a" == "$b" ]] || alt_starten "Rückwegsatz: $t weicht ab"
done
cmp -s .env "$V/.env" && cmp -s compose.override.yml "$V/compose.override.yml" || alt_starten "Rückwegsatz: .env/override weicht ab"
find "$V" -type d -exec chmod 700 {} + && find "$V" -type f -exec chmod 600 {} + || alt_starten "Rückwegsatz: Rechte nicht setzbar"
printf '%s ALT=%s (%s) NEU=%s (%s)\n' "$ST" "$ALT" "$ALTID" "$NEU" "$NEUID" >>"$HOME/letzte-umstellung.txt" ||
  alt_starten "letzte-umstellung.txt nicht schreibbar"
sag "Rückwegsatz $V vollständig (Klartext; Frist bis $(date -u -d "+$FRIST_TAGE days" +%F), Löschung nur mit Freigabe)"

# --- 6. Wechsel ---------------------------------------------------------
sed -E "s|^([[:space:]]*image:[[:space:]]*)${ALT//./\\.}[[:space:]]*\$|\\1$NEU|" "$V/compose.override.yml" >"$ARBEIT/override" &&
  grep -qE "image:[[:space:]]*${NEU}\$" "$ARBEIT/override" && cat "$ARBEIT/override" >compose.override.yml ||
  alt_starten "compose.override.yml nicht umstellbar"
"$HAERTUNG" config >>"$LAUFLOG" 2>&1 || alt_starten "Härtung der neuen Konfiguration weicht ab"
# Einmalige Verwendung: vor dem Start festgehalten, gilt auch nach einem Rückweg.
printf '%s %s\n' "$COMMIT" "$ST" >>"$VERWENDET" || alt_starten "deploy-verwendet.txt nicht schreibbar"
# Marke vor dem Start: scheitert das Schreiben, startet das neue Bild nicht (Phase angehalten: Wiederanlauf nach Prüfung)
printf '%s %s vps-deploy\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$NEUID" >>"$MARKE" || alt_starten "Marke $MARKE nicht schreibbar"
PHASE="gewechselt"
sag "6 Wechsel auf $NEU"
compose up -d --pull never --force-recreate "$CENTRIC_DIENST" >>"$LAUFLOG" 2>&1 || rueckweg "compose up scheitert"

# --- 7. Nachprüfung -------------------------------------------------------
dienst_pruefen "$NEUID" || rueckweg "$GRUND"
PHASE="fertig"
sag "7 Nachprüfung bestanden: healthy, Bild-ID, Härtung, Smoke, öffentlich, Log, keine Neustarts"
protokoll "erfolgreich commit=$COMMIT bild-id=$NEUID rueckwegsatz=.vor-$ST"

# --- 8. danach: Das Bild bleibt auch bei einem Fehler hier ----------------
offen=0
konfig_umstellen || offen=1
((offen == 0)) && sicherung_und_probe || offen=1

# Verschlüsselte Fassung des Rückwegsatzes (F14d). Der Schlüssel wird nie angelegt: er braucht eine
# zweite Ablage außerhalb des Servers (Betreiber).
verschluesselt=ohne
if [[ -f "$KOPIEN_SCHLUESSEL" ]]; then
  if bash "$RUECKWEG_SICHERN" sichern --verz "$V" --ziel "$CENTRIC_VERZ" --schluessel "$KOPIEN_SCHLUESSEL" --stempel "$ST" >>"$LAUFLOG" 2>&1 &&
    bash "$RUECKWEG_SICHERN" pruefen --verz "$CENTRIC_VERZ" --schluessel "$KOPIEN_SCHLUESSEL" --stempel "$ST" --gegen "$V" >>"$LAUFLOG" 2>&1; then
    verschluesselt=ja
    sag "Rückwegsatz zusätzlich verschlüsselt und gegen den Klartext geprüft (Stempel $ST)"
  else
    verschluesselt=fehler
    sag "OFFEN: verschlüsselte Fassung des Rückwegsatzes gescheitert"
  fi
else
  sag "OFFEN: keine verschlüsselte Fassung des Rückwegsatzes (Kopienschlüssel fehlt)"
fi
# Nur lesend: zeigt fällige Sätze an, löscht nichts.
faellig="$(bash "$RUECKWEG_VORSCHAU" --verzeichnis "$CENTRIC_VERZ" --hoechstalter-tage "$FRIST_TAGE" 2>>"$LAUFLOG" |
  sed -n 's/.*"faellig":\([0-9]*\),.*/\1/p')"
sag "Rückwegsätze über der Frist: ${faellig:-nicht ermittelbar} (Löschvorschau, nichts gelöscht)"
protokoll "rueckwegsatz=.vor-$ST verschluesselt=$verschluesselt faellig=${faellig:-unbekannt}"

# Nach erfolgreicher Lieferung gilt der Rückwegsatz als verbraucht (nicht als Altstand zurückspielen). Scheitert das Umbenennen, wird nur
# gemeldet: die Lieferung bleibt erfolgreich, der Satz bleibt unberührt.
if [[ -d "$V" ]] && mv "$V" "$V.verbraucht" 2>>"$LAUFLOG"; then
  V="$V.verbraucht"
  sag "Rückwegsatz als verbraucht gekennzeichnet — nicht zurückspielen: $V"
  protokoll "rueckwegsatz verbraucht"
else
  sag "Hinweis: Rückwegsatz nicht umbenennbar — nicht zurückspielen: ${V}"
  protokoll "hinweis: rueckwegsatz nicht als verbraucht umbenennbar"
fi

if ((offen)); then
  sag "8 AUSGELIEFERT, aber Sicherung/Probe danach NICHT bestanden — Ursache klären, .vor-$ST bleibt"
  protokoll "nacharbeit offen: sicherung nach dem wechsel"
  exit 3
fi
if [[ "$verschluesselt" == fehler ]]; then
  sag "8 AUSGELIEFERT und gesichert, aber der Rückwegsatz ist nur im Klartext vorhanden — nacharbeiten"
  protokoll "nacharbeit offen: rueckwegsatz verschluesseln"
  exit 3
fi
sag "8 Sicherung und Probe nach dem Wechsel bestanden. Ausgeliefert. Rückwegsatz bleibt (Löschung nur mit Freigabe)."
exit 0
