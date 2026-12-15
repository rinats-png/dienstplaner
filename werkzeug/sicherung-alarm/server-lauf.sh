#!/usr/bin/env bash
# =====================================================================
#  CENTRIC Sicherungsalarm, Server-Lauf (Host, per cron alle 15 Minuten)
#  Aufruf:  server-lauf.sh            Lauf (senden nur mit ALARM_SENDEN=ja)
#           server-lauf.sh probe      genau eine gekennzeichnete Probemail
#  Liest die Statusdateien unter ~/sicherung NUR lesend, bewertet sie mit
#  werkzeug/sicherung-alarm.mjs in einem kurzlebigen Container aus dem Bild der
#  laufenden Anwendung und mailt über deren vorhandenen Versandweg
#  (server/lib/post-smtp.mjs, dieselben Zugangsdaten; nichts wird kopiert).
#  Ändert weder Anwendung noch Daten noch Sicherung. Meldungen sind feste Texte.
#  Einrichtung, Grenzen, Rückweg: docs/BETRIEB-SICHERUNGSALARM.md
# =====================================================================
set +x # nie mitschreiben: Zugangsdaten stehen zeitweise in der Umgebung dieses Prozesses
set -uo pipefail
umask 077
export LC_ALL=C

A="${ALARM_VERZ:-$HOME/centric-alarm}"
KONFIG="${ALARM_KONFIG:-$A/alarm.env}"
DOCKER="${ALARM_DOCKER:-docker}"

ALARM_SENDEN="nein"
ALARM_AN=""
ALARM_STATUS_VERZ="$HOME/sicherung"
ALARM_PROD_ENV="/opt/apps/centric-dienstplanung/.env"
ALARM_CONTAINER="centric-dp-web"
ALARM_IMAGE=""
ALARM_REPO="$HOME/widerrufbuch-restic-repo"
ALARM_LAGEBERICHT_VEROEFFENTLICHEN="nein"
ALARM_SCHLUESSEL="nein"
ALARM_DATEN="/opt/apps/centric-dienstplanung/data"
ALARM_ZUSTAND_APP="/opt/apps/centric-dienstplanung/zustand"
ALARM_SCHLUESSEL_MODUL="/app/server/lib/sicherungsschluessel-ablauf.mjs"
ALARM_FRIST_S=120

meldung_log() { printf '%s sicherungsalarm: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }

# --- Konfiguration: nur gelesen, nie ausgeführt; eigene Datei mit Rechten 600 ---
konfig_lesen() {
  [[ -e "$KONFIG" || -L "$KONFIG" ]] || return 0
  if [[ ! -f "$KONFIG" || -L "$KONFIG" || ! -O "$KONFIG" || ! "$(stat -c %a "$KONFIG")" =~ ^[46]00$ ]]; then
    meldung_log "Konfiguration verworfen (eigene Datei, kein Verweis, Rechte 600)"
    return 1
  fi
  local zeile name wert
  while IFS= read -r zeile || [[ -n "$zeile" ]]; do
    [[ "$zeile" =~ ^(ALARM_[A-Z_]+)=(.*)$ ]] || continue
    name="${BASH_REMATCH[1]}" wert="${BASH_REMATCH[2]}"
    wert="${wert%$'\r'}"
    [[ "$wert" =~ ^\"(.*)\"$ ]] && wert="${BASH_REMATCH[1]}"
    case "$name" in
      ALARM_SENDEN | ALARM_AN | ALARM_STATUS_VERZ | ALARM_PROD_ENV | ALARM_CONTAINER | ALARM_IMAGE | ALARM_REPO | \
        ALARM_LAGEBERICHT_VEROEFFENTLICHEN | ALARM_SCHLUESSEL | ALARM_DATEN | ALARM_ZUSTAND_APP | ALARM_SCHLUESSEL_MODUL | ALARM_FRIST_S)
        printf -v "$name" '%s' "$wert" ;;
      *) meldung_log "Konfiguration: unbekannter Name $name" ;;
    esac
  done <"$KONFIG"
}

pruefe_werte() {
  local mail='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$' pfad='^/[A-Za-z0-9._/-]+$'
  [[ "$ALARM_SENDEN" == ja || "$ALARM_SENDEN" == nein ]] || { meldung_log "ALARM_SENDEN: ja oder nein"; return 1; }
  [[ "$ALARM_LAGEBERICHT_VEROEFFENTLICHEN" == ja || "$ALARM_LAGEBERICHT_VEROEFFENTLICHEN" == nein ]] || { meldung_log "ALARM_LAGEBERICHT_VEROEFFENTLICHEN: ja oder nein"; return 1; }
  [[ "$ALARM_SCHLUESSEL" == ja || "$ALARM_SCHLUESSEL" == nein ]] || { meldung_log "ALARM_SCHLUESSEL: ja oder nein"; return 1; }
  if [[ "$ALARM_SENDEN" == ja || "${1:-}" == probe ]]; then
    [[ "$ALARM_AN" =~ $mail ]] || { meldung_log "ALARM_AN fehlt oder ist ungültig"; return 1; }
  fi
  local v
  for v in ALARM_STATUS_VERZ ALARM_PROD_ENV ALARM_REPO ALARM_DATEN ALARM_ZUSTAND_APP ALARM_SCHLUESSEL_MODUL; do
    [[ "${!v}" =~ $pfad ]] || { meldung_log "$v ist kein absoluter, einfacher Pfad"; return 1; }
  done
  [[ "$ALARM_CONTAINER" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || { meldung_log "ALARM_CONTAINER ungültig"; return 1; }
  [[ -z "$ALARM_IMAGE" || "$ALARM_IMAGE" =~ ^(sha256:[0-9a-f]{64}|centric-dp:[0-9a-f]{8})$ ]] || { meldung_log "ALARM_IMAGE ungültig"; return 1; }
  if [[ ! "$ALARM_FRIST_S" =~ ^[0-9]{1,3}$ ]] || ((ALARM_FRIST_S < 2 || ALARM_FRIST_S > 600)); then meldung_log "ALARM_FRIST_S: 2 bis 600"; return 1; fi
  [[ -d "$ALARM_STATUS_VERZ" ]] || { meldung_log "Statusverzeichnis fehlt"; return 1; }
  [[ -f "$A/werkzeug/sicherung-alarm.mjs" ]] || { meldung_log "Werkzeug fehlt ($A/werkzeug/sicherung-alarm.mjs)"; return 1; }
}

# Das Bild der laufenden Anwendung (hat den Versandweg und dieselbe Laufzeit); sonst das eingetragene.
bild_bestimmen() {
  local id
  id="$(timeout 20 "$DOCKER" inspect --format '{{.Image}}' "$ALARM_CONTAINER" 2>/dev/null)" || id=""
  if [[ "$id" =~ ^sha256:[0-9a-f]{64}$ ]]; then BILD="$id"; return 0; fi
  if [[ -n "$ALARM_IMAGE" ]]; then BILD="$ALARM_IMAGE"; return 0; fi
  meldung_log "kein Anwendungsbild bestimmbar (Container nicht gefunden, ALARM_IMAGE leer)"
  return 1
}

# Zugangsdaten des Versandwegs aus der .env der Anwendung: nur diese Namen, nur in der Umgebung dieses Prozesses, nie in
# einer Befehlszeile (docker run -e NAME ohne Wert übernimmt aus der Umgebung). Passwörter werden nie ausgegeben.
UMGEBUNG_NAMEN=(CENTRIC_MAIL_WEG CENTRIC_SMTP_HOST CENTRIC_SMTP_PORT CENTRIC_SMTP_SICHER CENTRIC_SMTP_BENUTZER CENTRIC_SMTP_PASSWORT CENTRIC_SMTP_ABSENDER CENTRIC_ABLAGE)
umgebung_lesen() {
  [[ -f "$ALARM_PROD_ENV" && -r "$ALARM_PROD_ENV" ]] || { meldung_log "Umgebungsdatei der Anwendung nicht lesbar"; return 1; }
  local zeile name wert n
  while IFS= read -r zeile || [[ -n "$zeile" ]]; do
    [[ "$zeile" =~ ^([A-Z][A-Z0-9_]*)=(.*)$ ]] || continue
    name="${BASH_REMATCH[1]}" wert="${BASH_REMATCH[2]}"
    wert="${wert%$'\r'}"
    [[ "$wert" =~ ^\"(.*)\"$ || "$wert" =~ ^\'(.*)\'$ ]] && wert="${BASH_REMATCH[1]}"
    for n in "${UMGEBUNG_NAMEN[@]}"; do
      if [[ "$name" == "$n" ]]; then export "$name=$wert"; fi
    done
  done <"$ALARM_PROD_ENV"
}

lageberichtveroeffentlichen() {
  [[ "$ALARM_LAGEBERICHT_VEROEFFENTLICHEN" == ja ]] || return 0
  local quelle="$A/zustand/lagebericht.json" ziel="$ALARM_REPO/lagebericht.json" tmp
  if [[ ! -s "$quelle" ]] || ! jq -e . "$quelle" >/dev/null 2>&1; then meldung_log "Lagebericht nicht veröffentlicht (fehlt oder ungültig)"; return 1; fi
  [[ -d "$ALARM_REPO" && -f "$ALARM_REPO/config" ]] || { meldung_log "Lagebericht nicht veröffentlicht (Repository nicht gefunden)"; return 1; }
  tmp="$ziel.neu.$$"
  cp -- "$quelle" "$tmp" && sync "$tmp" 2>/dev/null; mv -f -- "$tmp" "$ziel" || { rm -f -- "$tmp"; meldung_log "Lagebericht nicht veröffentlicht (Schreibfehler)"; return 1; }
}

haupt() {
  local modus="${1:-lauf}"
  [[ "$modus" == lauf || "$modus" == probe ]] || { meldung_log "Aufruf: server-lauf.sh [probe]"; return 2; }
  if ! mkdir -p "$A/zustand" || ! chmod 700 "$A" "$A/zustand"; then meldung_log "Arbeitsverzeichnis nicht anlegbar"; return 2; fi
  exec 9>"$A/lauf.sperre"
  flock -n 9 || { meldung_log "vorheriger Lauf läuft noch"; return 0; }
  konfig_lesen || return 2
  pruefe_werte "$modus" || return 2
  bild_bestimmen || return 5
  local senden=0
  [[ "$ALARM_SENDEN" == ja || "$modus" == probe ]] && senden=1
  ((senden)) && { umgebung_lesen || return 5; }

  local -a args=(run --rm --pull never --name "centric-alarm-lauf-$$" --user "$(id -u):$(id -g)" --read-only --cap-drop ALL
    --security-opt no-new-privileges --memory 192m --pids-limit 64 --cpus 0.5 --tmpfs "/tmp:rw,noexec,nosuid,size=16m"
    -v "$ALARM_STATUS_VERZ:/status:ro" -v "$A/zustand:/zustand" -v "$A/werkzeug:/alarm:ro")
  local -a werkzeug=(/alarm/sicherung-alarm.mjs server --status-verz /status --zustand-verz /zustand)
  if ((senden)); then
    export ALARM_AN
    args+=(-e ALARM_AN -e ALARM_POST_MODUL=/app/server/lib/post-smtp.mjs)
    local n
    for n in "${UMGEBUNG_NAMEN[@]}"; do [[ -n "${!n:-}" ]] && args+=(-e "$n"); done
    werkzeug+=(--senden)
  fi
  [[ "$modus" == probe ]] && werkzeug+=(--probe)
  if [[ "$ALARM_SCHLUESSEL" == ja ]]; then
    args+=(-v "$ALARM_DATEN:/daten:ro" -v "$ALARM_ZUSTAND_APP:/zustand-app:ro" -e CENTRIC_DATEN=/daten -e CENTRIC_ZUSTAND=/zustand-app)
    [[ -n "${CENTRIC_ABLAGE:-}" ]] || args+=(-e CENTRIC_ABLAGE=dateien)
    werkzeug+=(--schluessel-modul "$ALARM_SCHLUESSEL_MODUL")
  fi
  local rc=0
  timeout "$ALARM_FRIST_S" "$DOCKER" "${args[@]}" --entrypoint node "$BILD" "${werkzeug[@]}" || rc=$?
  if ((rc == 124)); then
    "$DOCKER" rm -f "centric-alarm-lauf-$$" >/dev/null 2>&1
    meldung_log "Lauf nach ${ALARM_FRIST_S}s abgebrochen"
  fi
  # Zugangsdaten sofort aus der Umgebung nehmen
  local u
  for u in "${UMGEBUNG_NAMEN[@]}"; do unset "$u"; done
  # Der Lagebericht wird auch nach einem Versandfehler (Rückgabe 3) veröffentlicht: Er enthält gerade diese Lage.
  if ((rc == 0 || rc == 3)); then lageberichtveroeffentlichen || true; fi
  ((rc == 0)) || meldung_log "Werkzeug endete mit Rückgabe $rc"
  return "$rc"
}

haupt "$@"
