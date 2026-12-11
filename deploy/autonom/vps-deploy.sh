#!/usr/bin/env bash
# =====================================================================
#  vps-deploy.sh — ein auf dem VPS gebautes Bild aus genau einem Commit ausliefern (W226)
#  Weg bei ausgesetzter Digest-Vorgabe (F14a): compose.override.yml mit Bild-Tag centric-dp:<sha8>.
#  deploy.sh/ruecksprung.sh (Digest, Freigabeliste) bleiben der Weg für Registry-Bilder.
#
#  Aufruf (auf dem VPS als admin, ohne sudo; im Regelfall über koordinator.sh):
#    vps-deploy.sh <commit 40 hex> <sha256 des Quellarchivs> [--trocken|--ausfuehren]
#  Ohne --ausfuehren ist es IMMER ein Trockenlauf: nur lesend, keine Datei, kein Protokoll, kein Bau.
#
#  Ablauf mit --ausfuehren (bricht beim ersten Fehler ab):
#    1 Vorprüfung  2 Bau aus dem geprüften Archiv  3 Probe auf Kopien (neu, dann alt auf demselben Stand)
#    4 Sicherung und Wiederherstellungsprobe  5 Dienst anhalten, Rückwegsatz .vor-<ST>  6 Wechsel
#    7 Nachprüfung  8 Sicherungskonfig umstellen, Sicherung und Probe danach
#  Scheitert etwas zwischen 5 und 6 vor dem Start: alter Stand wird wieder gestartet.
#  Scheitert der Start oder irgendeine Nachprüfung: automatischer Rückweg auf das alte Bild.
#  Zurückgesetzt wird NUR compose.override.yml — nie data/, nie zustand/, nie .env.
#  Gelingt der Rückweg nicht: R0 (abschalten.sh).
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
#  Tor-Modus (E-DEPLOY-1, nur über tor/tor.sh): CENTRIC_BILD_ID=sha256:<64 hex> ⇒ kein Bau; das Tor hat
#  das Bild mit seinem eigenen Dockerfile gebaut und abgenommen, hier wird es nur als centric-dp:<sha8> markiert
#  und geprüft (Revision-Label = Commit). CENTRIC_TOR_RUECKWEG=1 (nur zusammen mit CENTRIC_BILD_ID) ⇒ Stufe-A-Rückweg
#  auf den vorigen freigegebenen Stand: die Einmal-Sperre deploy-verwendet.txt gilt dann nicht, alles andere schon.
#  CENTRIC_COMPOSE (freigabe-lib.sh) ersetzt compose.yml durch die Datei des Tors.
#
#  Rückgabe: 0 ausgeliefert / Trockenlauf gut · 1 gescheitert, Rückweg erreicht · 2 Aufruf
#  · 3 ausgeliefert, aber Sicherung danach offen · 4 abgebrochen, alter Stand unverändert
#  · 8 SOFORT von Hand nachsehen (Rückweg nicht sicher)
#
#  Umgebung: CENTRIC_VERZ, CENTRIC_QUELLARCHIV, CENTRIC_SICHERUNG_VERZ, CENTRIC_SICHERUNG_KONFIG,
#    CENTRIC_OEFFENTLICH, VITE_ANWENDUNG_URL, VITE_KONTAKT_MAIL, CENTRIC_WARTEZEIT (150, >= 90),
#    CENTRIC_PROBE_WARTEZEIT (120, >= 90), CENTRIC_PROBE_RUHE (20), CENTRIC_TAKT (2),
#    CENTRIC_FREIGABEN, CENTRIC_KOPIEN_SCHLUESSEL, CENTRIC_RUECKWEG_FRIST_TAGE (14, 1..999)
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
URL_ARG="${VITE_ANWENDUNG_URL:-https://app.centric-dienstplanung.de}"
MAIL_ARG="${VITE_KONTAKT_MAIL:-info@centric-dienstplanung.de}"
WARTEZEIT="${CENTRIC_WARTEZEIT:-150}"
PROBE_WARTEZEIT="${CENTRIC_PROBE_WARTEZEIT:-120}"
PROBE_RUHE="${CENTRIC_PROBE_RUHE:-20}"
TAKT="${CENTRIC_TAKT:-2}"
LOGMUSTER='error|fehler|EACCES|EROFS|unhandled|WARNUNG: Anfrage mit X-Forwarded-For'

PHASE="vor"          # vor → angehalten → gewechselt → fertig
PROTOKOLLDATEI="" LAUFLOG=/dev/null ARBEIT="" V="" GRUND=""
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
[[ -z "$SICH_BENUTZER" || "$SICH_BENUTZER" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || { fehler "CENTRIC_SICHERUNG_BENUTZER ungültig"; exit 2; }
[[ "$FRIST_TAGE" =~ ^[1-9][0-9]{0,2}$ ]] || { fehler "CENTRIC_RUECKWEG_FRIST_TAGE 1 bis 999"; exit 2; }
BILD_ID="${CENTRIC_BILD_ID:-}" TOR_RUECKWEG="${CENTRIC_TOR_RUECKWEG:-}"
[[ -z "$BILD_ID" || "$BILD_ID" =~ ^sha256:[0-9a-f]{64}$ ]] || { fehler "CENTRIC_BILD_ID muss sha256:<64 hex> sein"; exit 2; }
[[ -z "$TOR_RUECKWEG" || ( "$TOR_RUECKWEG" == 1 && -n "$BILD_ID" ) ]] || { fehler "CENTRIC_TOR_RUECKWEG nur als 1 und nur mit CENTRIC_BILD_ID"; exit 2; }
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
  g="$(curl -s -m 15 "$OEFFENTLICH/gesund")" || return 1
  c="$(curl -s -m 15 -o /dev/null -w '%{http_code}' "$OEFFENTLICH/")" || return 1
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

override_zuruecksetzen() { cat "$V/compose.override.yml" >"$CENTRIC_VERZ/compose.override.yml"; }

# Ende aus alt_starten/rueckweg: räumt selbst auf, weil der EXIT-Trap dort schon abgearbeitet sein kann.
ende() { [[ -z "$ARBEIT" ]] || rm -rf -- "$ARBEIT"; exit "$1"; }

# Nach dem Anhalten, aber vor dem Start des neuen Bilds: alten Container wieder starten.
alt_starten() {
  trap '' INT TERM   # zuerst: der Rückweg selbst wird nicht unterbrochen, auch nicht vor dem Phasenwechsel
  PHASE="fertig"
  sag "Vor dem Start gescheitert: $* — alter Stand wird wieder gestartet"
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

rueckweg() {
  local anlass="$*"
  trap '' INT TERM
  PHASE="fertig"
  sag "FEHLGESCHLAGEN: $anlass — automatischer Rückweg auf $ALT (data/ und zustand/ bleiben)"
  protokoll "fehlgeschlagen commit=$COMMIT: $anlass; rueckweg nach=$ALT"
  if override_zuruecksetzen && compose up -d --pull never --force-recreate "$CENTRIC_DIENST" >>"$LAUFLOG" 2>&1; then
    if dienst_pruefen "$ALTID"; then
      sag "Rückweg erreicht: $ALT läuft und besteht alle Nachprüfungen"
      protokoll "rueckweg erfolgreich nach=$ALT bild-id=$ALTID"
      ende 1
    fi
    sag "Rückweg: Nachprüfung auffällig: $GRUND"
    # Läuft das alte Bild gesund und gehärtet, bleibt es an (etwa Störung außerhalb des Dienstes).
    if warten_healthy && [[ "$(dienst_wert '{{.Image}}')" == "$ALTID" ]] && "$HAERTUNG" container >>"$LAUFLOG" 2>&1; then
      sag "$ALT läuft healthy — SOFORT von Hand nachsehen"
      protokoll "rueckweg unvollstaendig: $GRUND"
      ende 8
    fi
  fi
  sag "RÜCKWEG NICHT SICHER — R0 (abschalten.sh)"
  if "$ABSCHALTEN" >>"$LAUFLOG" 2>&1; then protokoll "rueckweg gescheitert, R0 erreicht"; else protokoll "rueckweg gescheitert, R0 NICHT sicher erreicht"; fi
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
  for f in "$envdatei" "$ov" "$CENTRIC_VERZ/compose.yml" "$HAERTUNG" "$ABSCHALTEN" "$SMOKE" "$LESEN" "$ARCHIV" \
    "$SICH_VERZ/sicherung-ausser-haus.sh" "$SICH_VERZ/wiederherstellung-probe.sh" "$SICH_KONFIG"; do
    [[ -f "$f" ]] || abbruch "Datei fehlt: $f"
  done
  [[ -d "$CENTRIC_VERZ/data" && -d "$CENTRIC_VERZ/zustand" ]] || abbruch "data/ oder zustand/ fehlt"
  for f in curl python3 sha256sum flock tar; do command -v "$f" >/dev/null 2>&1 || abbruch "$f fehlt"; done
  [[ "$(sha256sum "$ARCHIV" | cut -d' ' -f1)" == "$SUMME" ]] || abbruch "Quellarchiv stimmt nicht mit der Prüfsumme überein"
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
  if f="$(gesperrt_grund "$ALTID")" || f="$(commit_gesperrt_grund "$ALTREV")"; then
    abbruch "Rückwegbild $ALT ist gesperrt — kein zulässiger Rückweg: $f"
  fi
  [[ "$(dienst_wert '{{.State.Health.Status}}')" == healthy ]] || abbruch "laufender Dienst ist nicht healthy"
  [[ "$(dienst_wert '{{.Image}}')" == "$ALTID" ]] || abbruch "laufendes Bild passt nicht zu compose.override.yml"
  oeffentlich_ok || abbruch "schon vor dem Wechsel nicht erreichbar (/gesund oder Startseite)"
  als_sicherung grep -qx "CENTRIC_PROD_IMAGE=$ALTID" "$SICH_KONFIG" || abbruch "CENTRIC_PROD_IMAGE der Sicherung ist nicht das laufende Bild"
  "$HAERTUNG" config --trocken >/dev/null 2>&1 || abbruch "Härtung der aktuellen Konfiguration weicht ab"

  brauch="$(du -sbc "$CENTRIC_VERZ/data" "$CENTRIC_VERZ/zustand" | awk 'END { print $1 }')"
  for f in "$CENTRIC_VERZ" "$HOME"; do
    frei="$(df -P -B1 "$f" | awk 'NR == 2 { print $4 }')"
    [[ "$brauch" =~ ^[0-9]+$ && "$frei" =~ ^[0-9]+$ ]] || abbruch "Platz nicht ermittelbar"
    # 3 x Daten und mindestens 2 GiB (Bau, Probekopie, Rückwegsatz)
    n=$((3 * brauch + 2147483648))
    ((frei >= ${CENTRIC_MINDEST_FREI:-$n})) || abbruch "zu wenig Platz unter $f"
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
  # öffnet root): stdin leer, Ausgabe nur über eine Pipe, die root weiterschreibt.
  setsid -w runuser -u "$SICH_BENUTZER" -- env -i HOME="$heim" PATH=/usr/local/bin:/usr/bin:/bin LC_ALL=C.UTF-8 "$@" \
    </dev/null 3>&- 4>&- 5>&- 6>&- 7>&- 8>&- 9>&- 2>&1 | cat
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
  sag "Plan: Bau $NEU (Commit $COMMIT), Probe auf Kopien, Sicherung + Probe, Rückwegsatz, Wechsel $ALT -> $NEU, Nachprüfung; Rückweg auf $ALT"
  exit 0
fi

exec 9>"$CENTRIC_VERZ/.deploy.lock" || { fehler "Sperrdatei nicht anlegbar"; exit 4; }
flock -n 9 || { fehler "Eine andere Auslieferung läuft — nichts verändert."; exit 4; }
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
protokoll "start commit=$COMMIT von=$ALT nach=$NEU"
sag "1 Vorprüfung bestanden; alt $ALT $ALTID"

# --- 2. Bau -----------------------------------------------------------
vorhanden="$(bild_id "$NEU")"
if [[ -n "$vorhanden" && "$vorhanden" != "$BILD_ID" ]]; then
  [[ "$(revision "$NEU")" == "$COMMIT" ]] || abbruch "$NEU gibt es schon mit anderer Revision"
fi
if [[ -n "$BILD_ID" ]]; then
  # Tor-Modus: kein Bau. Nur das vom Tor gebaute und abgenommene Bild bekommt den Namen.
  [[ "$(bild_id "$BILD_ID")" == "$BILD_ID" ]] || abbruch "vom Tor freigegebenes Bild fehlt lokal"
  docker tag "$BILD_ID" "$NEU" >>"$LAUFLOG" 2>&1 || abbruch "Bild nicht benennbar"
else
  # umask 022: COPY übernimmt die Dateirechte ins Bild; mit 077 könnte der Benutzer node den Code nicht lesen.
  (umask 022 && mkdir "$ARBEIT/quelle" && tar -xf "$ARCHIV" -C "$ARBEIT/quelle") || abbruch "Quellarchiv nicht entpackbar"
  docker build --label "org.opencontainers.image.revision=$COMMIT" --build-arg "VITE_ANWENDUNG_URL=$URL_ARG" \
    --build-arg "VITE_KONTAKT_MAIL=$MAIL_ARG" -t "$NEU" "$ARBEIT/quelle" >>"$LAUFLOG" 2>&1 || abbruch "Bau scheitert"
fi
NEUID="$(bild_id "$NEU")"
[[ -z "$BILD_ID" || "$NEUID" == "$BILD_ID" ]] || abbruch "Bild-ID weicht von der Freigabe ab"
[[ "$NEUID" =~ ^sha256:[0-9a-f]{64}$ && "$NEUID" != "$ALTID" ]] || abbruch "neues Bild fehlt oder gleicht dem alten"
[[ "$(revision "$NEU")" == "$COMMIT" ]] || abbruch "Revision-Label weicht ab"
if grund="$(gesperrt_grund "$NEUID")"; then abbruch "neues Bild ist gesperrt: $grund"; fi
rm -rf -- "$ARBEIT/quelle"
sag "2 Bau: $NEU $NEUID, Quellarchiv sha256 $SUMME, Registry-Digest: keiner (lokal gebaut)"
[[ -n "$BILD_ID" ]] && sag "Basisbild: Dockerfile des Tors" || sag "Basisbild: $(tar -xOf "$ARCHIV" Dockerfile 2>/dev/null | awk '/^FROM/ { print $2; exit }')"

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
