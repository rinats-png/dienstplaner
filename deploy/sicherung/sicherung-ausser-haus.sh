#!/usr/bin/env bash
# =====================================================================
#  CENTRIC — tägliche Sicherung außer Haus (WP-04)
#
#  Aufruf:  sicherung-ausser-haus.sh [KONFIG]
#           KONFIG Vorgabe: ~/.config/centric-sicherung/env (Modus 600)
#
#  Ablauf
#    0. Konfiguration lesen und prüfen, Sperre nehmen, Start-Ping
#    1. Zugang zum restic-Repository prüfen (Passwort, Erreichbarkeit)
#    2. ablage-sicherung sichern  — Produktionsbild, Daten read-only, kein Netz
#    2a Plausibilität: nicht leer, Store centric nicht leer, kein Schwund
#       über SCHWUND_GRENZE_PROZENT, Pfeffer vom Werkzeug gesehen
#    3. ablage-sicherung pruefen
#    4. restic backup (Tags: centric, datum=…, bild=sha256:…)
#    5. restic forget <Regel> --prune — RESTIC_AUFBEWAHRUNG: ist (Vorgabe) = --keep-daily 7 --keep-weekly 4
#       --keep-monthly 12; hoechstalter = --keep-within-daily 14d --keep-within-weekly 60d (S-2, nach Freigabe);
#       opt-in CENTRIC_RESTIC_STAFFEL=variante1 (S-9 Block 6.1, erst nach S-2-Erstfreigabe) =
#       --keep-daily 14 --keep-within-weekly 18d (0 monatliche Kundensnapshots).
#    6. restic check --read-data-subset 5%
#    6a lokale Kopie verschlüsseln (S-6, nur mit LOKAL_VERSCHLUESSELN=ja; Klartext erst nach Gegenprobe weg)
#    7. lokale Kopien bis auf LOKAL_BEHALTEN löschen (Verzeichnisse und .tar.gpg je für sich);
#       mit LOKAL_HOECHSTALTER_TAGE zusätzlich alles Ältere (außer der Kopie dieses Laufs)
#    8. status.json schreiben, Erfolgs-Ping (nach einem Fehler in 6a: ergebnis warnung, Ping an /fail)
#  Jeder Fehler (auch Zeitüberschreitung): status.json mit ergebnis=fehler
#  und Ping an <URL>/fail.
#
#  Exit-Codes: 0 gut · 75 anderer Lauf aktiv · 78 Konfiguration ·
#              sonst Fehler (Code des fehlgeschlagenen Befehls, 124 = Zeitgrenze)
#  Einrichtung und Grenzen: docs/BETRIEB-SICHERUNG.md
# =====================================================================
set -Eeuo pipefail
umask 077

# shellcheck source=SCRIPTDIR/gemeinsam.sh
. "$(dirname "${BASH_SOURCE[0]}")/gemeinsam.sh"

KONFIG="${1:-$HOME/.config/centric-sicherung/env}"
konfig_laden "$KONFIG"

START_S="$(date +%s)"
START_ISO="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
SCHRITT="konfiguration"
ERGEBNIS=""          # "" = noch offen, "ok", "gesperrt"
SICHERUNG_NAME=""
DATEIEN=0
BYTES=0
SNAPSHOT_ID=""
DATEN_HINZU=0
STATUS_DATEI=""
LETZTE_DATEI=""
WERKZEUG_FEHLER=""
BACKUP_JSON=""
LOKAL_STAND="klartext"   # S-6: klartext | verschluesselt | fehler-verschluesselung (status.json „lokal“)
RUECKWEG_STAND="aus"     # W13 D-1: aus | ok | fehler (status.json „rueckweg“)

# beenden wird über trap aufgerufen
# shellcheck disable=SC2317,SC2329
beenden() {
  local code=$?
  trap - EXIT
  set +e
  pfeffer_env_weg
  rm -f -- "${WERKZEUG_FEHLER:-}" "${BACKUP_JSON:-}" 2>/dev/null
  if [[ "$ERGEBNIS" == "gesperrt" ]]; then exit "$CODE_GESPERRT"; fi
  if [[ "$ERGEBNIS" != "ok" ]]; then
    [[ $code -eq 0 ]] && code=1
    log "FEHLER: Sicherung abgebrochen in Schritt '$SCHRITT' (Code $code)"
    if [[ -n "$STATUS_DATEI" ]]; then status_schreiben "fehler"; fi
    ping_senden "$ALARM_PING_URL" "/fail" "centric-sicherung: fehler in schritt $SCHRITT (code $code)"
  fi
  log_abschliessen
  exit "$code"
}
trap beenden EXIT

status_schreiben() {
  local dauer=$(($(date +%s) - START_S))
  status_ablegen "$STATUS_DATEI" "$(printf '{"art":"sicherung","zeit":"%s","ergebnis":"%s","schritt":"%s","sicherung":"%s","dateien":%d,"bytes":%d,"snapshot_id":"%s","daten_hinzugefuegt":%d,"dauer_s":%d,"bild":"%s","lokal":"%s","rueckweg":"%s"}' \
    "$START_ISO" "$1" "$SCHRITT" "$SICHERUNG_NAME" "$DATEIEN" "$BYTES" "$SNAPSHOT_ID" "$DATEN_HINZU" "$dauer" "${CENTRIC_PROD_IMAGE##*@}" "$LOKAL_STAND" "$RUECKWEG_STAND")"
}

konfig_pruefen
# $1 dieses Skripts ist KONFIG; aufbewahrung_optionen wird hier bewusst ohne Argumente gerufen.
# shellcheck disable=SC2119
aufbewahrung_optionen
# S-9 Block 6.1 (Betreiberentscheidung 01.01.2027): opt-in Sicherungsstaffel Variante 1.
# Die Altregel aus gemeinsam.sh bleibt unverändert Vorgabe, bis S-2 ausdrücklich freigegeben ist.
STAFFEL_MODUS="${CENTRIC_RESTIC_STAFFEL:-}"
if [[ -n "$STAFFEL_MODUS" ]]; then
  case "$STAFFEL_MODUS" in
    variante1)
      # Die beiden Routen sind Alternativen. Niemals eine bereits gesetzte
      # individuelle Höchstaltersregel durch eine zweite Staffel überstimmen.
      [[ "$RESTIC_AUFBEWAHRUNG" == ist ]] ||
        abbruch_konfig "Nur eine Aufbewahrungsregel wählen (S-2)"
      AUFBEWAHRUNG_OPTS=(--keep-daily 14 --keep-within-weekly 18d)
      ;;
    *)
      abbruch_konfig "CENTRIC_RESTIC_STAFFEL muss leer oder variante1 sein (erhalten: $STAFFEL_MODUS)"
      ;;
  esac
fi
STATUS_DATEI="$STATUS_VERZEICHNIS/status.json"
LETZTE_DATEI="$STATUS_VERZEICHNIS/letzte-erfolgreiche.json"

SCHRITT="sperre"
if ! sperre_nehmen; then ERGEBNIS="gesperrt"; exit "$CODE_GESPERRT"; fi

LOG="$STATUS_VERZEICHNIS/log/sicherung-$(date -u +%Y%m%dT%H%M%SZ).log"
log_umleiten "$LOG"
logs_ausduennen
log "Sicherung außer Haus beginnt (Bild ${CENTRIC_PROD_IMAGE##*@}, Host-Kennung $RESTIC_HOST)"
if [[ "$STAFFEL_MODUS" == "variante1" ]]; then
  log "Aufbewahrungsstaffel Variante 1 aktiv (CENTRIC_RESTIC_STAFFEL=variante1): ${AUFBEWAHRUNG_OPTS[*]} (0 monatliche Kundensnapshots; S-2-Opt-in)"
else
  log "Aufbewahrungsstaffel: $RESTIC_AUFBEWAHRUNG (${AUFBEWAHRUNG_OPTS[*]}) — Variante 1 erst nach S-2-Freigabe via CENTRIC_RESTIC_STAFFEL=variante1"
fi
ping_senden "$ALARM_PING_URL" "/start" || true

# --- 0a. Altersgrenzen (W13 D-1) — VOR dem Backup, unabhängig vom Erfolg des Laufs ----------------
# Lokale Kopien: älter als LOKAL_HOECHSTALTER_TAGE fällt, außer der jüngsten (letzter Erfolg) — so hält das Alter
# auch bei Ausfall, bis auf diese eine. Rückwegkopien: nur verschlüsselte *.vor-*.tar.gpg im RUECKWEG_VERZ, hart
# nach RUECKWEG_HOECHSTALTER_TAGE (höchstens RUECKWEG_BEHALTEN je Art); Klartext-*.vor-* nie (Löschfreigabe).
# Fehler hier halten das Backup nicht auf: Warnung, am Ende ergebnis „warnung“.
SCHRITT="altersgrenzen"
if [[ -n "${LOKAL_HOECHSTALTER_TAGE:-}" && -d "$LOKAL_ZIEL" ]]; then
  JUENGSTE=""
  while IFS= read -r kand; do
    [[ -n "$kand" ]] || continue
    if [[ "$kand" == *.tar.gpg ]]; then
      [[ -f "$LOKAL_ZIEL/$kand" && ! -L "$LOKAL_ZIEL/$kand" ]] && JUENGSTE="$kand"
    elif [[ -d "$LOKAL_ZIEL/$kand" && ! -L "$LOKAL_ZIEL/$kand" && -f "$LOKAL_ZIEL/$kand/FERTIG" ]]; then
      JUENGSTE="$kand"
    fi
  done < <(find "$LOKAL_ZIEL" -mindepth 1 -maxdepth 1 \( -type d -name 'centric-sicherung-*' -o -type f -name 'centric-sicherung-*.tar.gpg' \) -printf '%f\n' | LC_ALL=C sort)
  while IFS= read -r -d '' alt; do
    [[ -n "$JUENGSTE" && "$alt" == "$JUENGSTE" ]] && continue
    rm -rf -- "${LOKAL_ZIEL:?}/$alt"
    log "lokale Kopie älter als $LOKAL_HOECHSTALTER_TAGE Tage entfernt (vor dem Backup): $alt"
  done < <(find "$LOKAL_ZIEL" -mindepth 1 -maxdepth 1 \( -type d -name 'centric-sicherung-*' -o -type f -name 'centric-sicherung-*.tar.gpg' \) \
    -mmin +$((LOKAL_HOECHSTALTER_TAGE * 1440)) -printf '%f\0')
fi
if [[ -n "${RUECKWEG_HOECHSTALTER_TAGE:-}" ]]; then
  RUECKWEG_STAND="ok"
  for muster in 'data.vor-*.tar.gpg' 'zustand.vor-*.tar.gpg' '.env.vor-*.tar.gpg' 'compose.override.yml.vor-*.tar.gpg'; do
    if ! bash "$SICHERUNG_VERZ/kopien-verschluesseln.sh" aufraeumen --verzeichnis "$RUECKWEG_VERZ" --muster "$muster" \
      --behalten "${RUECKWEG_BEHALTEN:-3}" --hoechstalter-tage "$RUECKWEG_HOECHSTALTER_TAGE" \
      --ausfuehren; then
      RUECKWEG_STAND="fehler"
      log "WARNUNG: Rückwegkopien nicht aufgeräumt ($muster) — von Hand prüfen"
    fi
  done
fi

# --- 1. Repository erreichbar und Passwort richtig? --------------------
SCHRITT="repository-zugang"
restic_lauf cat config >/dev/null
log "restic-Repository erreichbar, Passwort passt"

# --- 2. sichern ----------------------------------------------------------
SCHRITT="sichern"
pfeffer_env_anlegen
WERKZEUG_FEHLER="$(mktemp "$STATUS_VERZEICHNIS/.werkzeug-XXXXXX")"
# Schreib-Halt (WP-28c): Den Halte-Ordner legt der laufende Server in seinem
# Zustandsverzeichnis an. Nur dieser Ordner wird beschreibbar eingebunden
# (nicht die Schlüsselepoche daneben). Fehlt er, sichert das Werkzeug wie
# bisher mit Ruhezeit.
HALT_OPTS=()
HALT_ARGS=()
HALT_PFAD="${CENTRIC_SCHREIBHALT_PFAD:-$(dirname "$CENTRIC_DATEN_PFAD")/zustand/schreibhalt}"
if [[ -d "$HALT_PFAD" ]]; then
  HALT_OPTS=(-v "$HALT_PFAD:/schreibhalt")
  HALT_ARGS=(--schreibhalt /schreibhalt)
  log "Schreib-Halt: Kanal $HALT_PFAD"
else
  log "Schreib-Halt: kein Kanal ($HALT_PFAD fehlt) — Sicherung mit Ruhezeit"
fi
AUSGABE="$(im_bild -v "$CENTRIC_DATEN_PFAD:/data:ro" -v "$LOKAL_ZIEL:/sicherungen" ${HALT_OPTS[@]+"${HALT_OPTS[@]}"} -- \
  werkzeug/ablage-sicherung.mjs sichern --quelle /data --ziel /sicherungen ${HALT_ARGS[@]+"${HALT_ARGS[@]}"} 2>"$WERKZEUG_FEHLER")" ||
  { cat "$WERKZEUG_FEHLER" >&2; exit 1; }
cat "$WERKZEUG_FEHLER" >&2
printf '%s\n' "$AUSGABE"
SICHERUNG_NAME="$(printf '%s\n' "$AUSGABE" | sed -n 's|^Sicherung vollständig: /sicherungen/\(centric-sicherung-[0-9TZ]*\)$|\1|p')"
[[ -n "$SICHERUNG_NAME" && -f "$LOKAL_ZIEL/$SICHERUNG_NAME/FERTIG" ]] ||
  { log "Ausgabe des Werkzeugs nicht erkannt oder Sicherung ohne FERTIG"; exit 1; }
read -r DATEIEN BYTES < <(printf '%s\n' "$AUSGABE" | sed -n 's/^  \([0-9]*\) Dateien, \([0-9]*\) Bytes$/\1 \2/p') || true
[[ "${DATEIEN:-}" =~ ^[0-9]+$ && "${BYTES:-}" =~ ^[0-9]+$ ]] || { log "Dateizahl/Bytes nicht erkannt"; exit 1; }

# --- 2a. Plausibilität: nie eine leere, geschrumpfte oder pfefferlose
#         Sicherung als Erfolg melden ------------------------------------
SCHRITT="plausibilitaet"
if grep -q "CENTRIC_PFEFFER ist nicht gesetzt" "$WERKZEUG_FEHLER"; then
  log "Das Werkzeug sah keinen CENTRIC_PFEFFER — Sicherung nicht gegenprüfbar"
  exit 1
fi
CENTRIC_N="$(printf '%s\n' "$AUSGABE" | sed -n 's/^  centric (A): \([0-9]*\) Dateien$/\1/p')"
: "${CENTRIC_N:=0}"
if [[ "$DATEIEN" -eq 0 || "$CENTRIC_N" -eq 0 ]]; then
  log "Leere Sicherung ($DATEIEN Dateien, Store centric: $CENTRIC_N) — falscher Datenpfad oder Datenverlust?"
  exit 1
fi
if [[ -f "$LETZTE_DATEI" && "$SCHWUND_GRENZE_PROZENT" -lt 100 ]]; then
  VORHER_N="$(json_zahl dateien <"$LETZTE_DATEI" || true)"
  if [[ "${VORHER_N:-}" =~ ^[0-9]+$ && "$VORHER_N" -gt 0 ]] &&
    ((DATEIEN * 100 < VORHER_N * (100 - SCHWUND_GRENZE_PROZENT))); then
    log "Dateizahl fiel von $VORHER_N auf $DATEIEN (Rückgang über $SCHWUND_GRENZE_PROZENT %) — Abbruch."
    log "Gewollt (z. B. Betrieb gelöscht)? Dann $LETZTE_DATEI entfernen und erneut sichern."
    exit 1
  fi
fi

# --- 3. pruefen ----------------------------------------------------------
SCHRITT="pruefen"
im_bild -v "$LOKAL_ZIEL:/sicherungen:ro" -- \
  werkzeug/ablage-sicherung.mjs pruefen --sicherung "/sicherungen/$SICHERUNG_NAME"

# --- 4. restic backup ----------------------------------------------------
SCHRITT="restic-backup"
DATUM="$(date -u +%Y-%m-%d)"
BACKUP_JSON="$(mktemp "$STATUS_VERZEICHNIS/.backup-XXXXXX")"
# restic legt den absoluten Pfad ab (…/lokal/centric-sicherung-<UTC>/…);
# die Probe findet die Sicherung im Restore über FERTIG, nicht über den Pfad.
restic_lauf backup --json --host "$RESTIC_HOST" \
  --tag centric --tag "datum=$DATUM" --tag "bild=${CENTRIC_PROD_IMAGE##*@}" \
  "$LOKAL_ZIEL/$SICHERUNG_NAME" >"$BACKUP_JSON"
ZUSAMMENFASSUNG="$(grep '"message_type":"summary"' "$BACKUP_JSON" | tail -n1 || true)"
SNAPSHOT_ID="$(printf '%s' "$ZUSAMMENFASSUNG" | json_text snapshot_id)"
DATEN_HINZU="$(printf '%s' "$ZUSAMMENFASSUNG" | json_zahl data_added)"
: "${DATEN_HINZU:=0}"
[[ "$SNAPSHOT_ID" =~ ^[0-9a-f]{8,64}$ ]] || { log "restic meldete keinen Snapshot"; exit 1; }
log "restic-Snapshot $SNAPSHOT_ID angelegt ($DATEN_HINZU Bytes neu im Repository)"

# --- 5. Aufbewahrung -----------------------------------------------------
# Gruppiert nur nach Host-Kennung: Pfad und Tags (Datum, Bild) ändern sich
# bei jedem Lauf und dürfen keine eigenen Gruppen bilden.
# Live `restic forget --prune` nur nach lesbarer, bestandener probe-status.json
# (sonst fail-closed überspringen — Backup und check laufen weiter).
SCHRITT="restic-forget"
PROBE_STATUS_DATEI="$STATUS_VERZEICHNIS/probe-status.json"
PROBE_OK="nein"
if [[ -f "$PROBE_STATUS_DATEI" && ! -L "$PROBE_STATUS_DATEI" && -r "$PROBE_STATUS_DATEI" ]] && command -v python3 >/dev/null 2>&1; then
  if python3 - "$PROBE_STATUS_DATEI" <<'PYEOF'
import json, re, sys
try:
    with open(sys.argv[1], "r", encoding="utf-8") as f:
        d = json.load(f)
except Exception:
    sys.exit(1)
if not isinstance(d, dict):
    sys.exit(1)
if d.get("ergebnis") != "ok":
    sys.exit(1)
if d.get("art") not in ("probe", "wiederherstellungsprobe"):
    sys.exit(1)
if "healthy" in d and d.get("healthy") != "ja":
    sys.exit(1)
sid = d.get("snapshot_id")
if not isinstance(sid, str) or not re.fullmatch(r"[0-9a-f]{8,64}", sid):
    sys.exit(1)
sys.exit(0)
PYEOF
  then
    PROBE_OK="ja"
  fi
fi
if [[ "$PROBE_OK" == "ja" ]]; then
  restic_lauf forget --host "$RESTIC_HOST" --tag centric --group-by host \
    "${AUFBEWAHRUNG_OPTS[@]}" --prune
else
  log "WARNUNG: restic forget --prune übersprungen — keine lesbare, bestandene probe-status.json ($PROBE_STATUS_DATEI)"
fi

# --- 6. Stichprobe der Daten im Repository ------------------------------
SCHRITT="restic-check"
restic_lauf check --read-data-subset "$CHECK_ANTEIL"

# --- 6a. lokale Kopie verschlüsseln (S-6) ---------------------------------
# Erst nach restic (das den Klartext-Pfad …/lokal/centric-sicherung-<UTC> sichert, die Probe hängt daran).
# Die Gegenprobe macht kopien-verschluesseln.sh; nur wenn sie besteht, fällt der Klartext dieser Kopie.
# Ältere Klartext-Kopien bleiben bis zur Freigabe (S-6/S-10) und unterliegen weiter LOKAL_BEHALTEN.
# Scheitert das Verschlüsseln (W14 L-4), ist die Sicherung außer Haus trotzdem gültig: Warnung, status.json „lokal“:
# „fehler-verschluesselung“, der Klartext dieser Kopie bleibt, Schritt 7 läuft weiter. Am Ende kein „ok“
# (W14 L-3): ergebnis „warnung“ und Ping an <URL>/fail mit „warnung“ im Text — es braucht einen Handgriff.
if [[ "$LOKAL_VERSCHLUESSELN" == "ja" ]]; then
  SCHRITT="lokal-verschluesseln"
  if bash "$SICHERUNG_VERZ/kopien-verschluesseln.sh" verschluesseln --schluessel "$KOPIEN_SCHLUESSEL" \
    "$LOKAL_ZIEL/$SICHERUNG_NAME" "$LOKAL_ZIEL/$SICHERUNG_NAME.tar.gpg"; then
    rm -rf -- "${LOKAL_ZIEL:?}/$SICHERUNG_NAME"
    LOKAL_STAND="verschluesselt"
    log "lokale Kopie verschlüsselt: $SICHERUNG_NAME.tar.gpg (Klartext entfernt)"
  else
    LOKAL_STAND="fehler-verschluesselung"
    log "WARNUNG: lokale Kopie nicht verschlüsselt — Klartext $SICHERUNG_NAME bleibt; Sicherung außer Haus gültig"
  fi
fi

# --- 7. lokale Kopien ausdünnen ------------------------------------------
SCHRITT="lokal-ausduennen"
mapfile -t LOKALE < <(find "$LOKAL_ZIEL" -mindepth 1 -maxdepth 1 -type d -name 'centric-sicherung-*' -printf '%f\n' | sort)
if ((${#LOKALE[@]} > LOKAL_BEHALTEN)); then
  for alt in "${LOKALE[@]:0:${#LOKALE[@]}-LOKAL_BEHALTEN}"; do
    [[ "$alt" == "$SICHERUNG_NAME" ]] && continue
    rm -rf -- "${LOKAL_ZIEL:?}/$alt"
    log "lokale Kopie entfernt: $alt"
  done
fi
mapfile -t VERSCHLUESSELT < <(find "$LOKAL_ZIEL" -mindepth 1 -maxdepth 1 -type f -name 'centric-sicherung-*.tar.gpg' -printf '%f\n' | sort)
if ((${#VERSCHLUESSELT[@]} > LOKAL_BEHALTEN)); then
  for alt in "${VERSCHLUESSELT[@]:0:${#VERSCHLUESSELT[@]}-LOKAL_BEHALTEN}"; do
    [[ "$alt" == "$SICHERUNG_NAME.tar.gpg" ]] && continue
    rm -f -- "${LOKAL_ZIEL:?}/$alt"
    log "verschlüsselte lokale Kopie entfernt: $alt"
  done
fi
# W13 K-2: hartes Höchstalter (LOKAL_HOECHSTALTER_TAGE, Vorgabe leer = aus) — auch für Kopien unter den
# LOKAL_BEHALTEN neuesten (Änderungszeit). Die Kopie dieses Laufs bleibt immer.
if [[ -n "${LOKAL_HOECHSTALTER_TAGE:-}" ]]; then
  while IFS= read -r -d '' alt; do
    [[ "$alt" == "$SICHERUNG_NAME" || "$alt" == "$SICHERUNG_NAME.tar.gpg" ]] && continue
    rm -rf -- "${LOKAL_ZIEL:?}/$alt"
    log "lokale Kopie älter als $LOKAL_HOECHSTALTER_TAGE Tage entfernt: $alt"
  done < <(find "$LOKAL_ZIEL" -mindepth 1 -maxdepth 1 \( -type d -name 'centric-sicherung-*' -o -type f -name 'centric-sicherung-*.tar.gpg' \) \
    -mmin +$((LOKAL_HOECHSTALTER_TAGE * 1440)) -printf '%f\0')
fi

# --- 8. Status und Erfolgs-Ping ------------------------------------------
SCHRITT="fertig"
WARNUNG_TEXT=""
[[ "$LOKAL_STAND" == "fehler-verschluesselung" ]] && WARNUNG_TEXT="lokale kopie NICHT verschluesselt — schluessel pruefen, klartext $SICHERUNG_NAME entfernen"
[[ "$RUECKWEG_STAND" == "fehler" ]] && WARNUNG_TEXT="${WARNUNG_TEXT:+$WARNUNG_TEXT; }rueckwegkopien nicht aufgeraeumt"
if [[ -n "$WARNUNG_TEXT" ]]; then status_schreiben "warnung"; else status_schreiben "ok"; fi
status_ablegen "$LETZTE_DATEI" "$(printf '{"zeit":"%s","dateien":%d,"bytes":%d,"snapshot_id":"%s"}' \
  "$START_ISO" "$DATEIEN" "$BYTES" "$SNAPSHOT_ID")"
ERGEBNIS="ok"
# Optionaler Projektions-Hook (SURGE-W66 / W57 P2-3 / W32) für CENTRIC_SICHERUNG_STATUS im Container (kein dritter Mount).
# Bleibt innerhalb von SCHRITT="fertig" und fail-soft, damit Exit-Code und bestehender Sicherungsablauf unverändert bleiben.
# Im Repo-Checkout läuft das Skript direkt per node; standalone auf dem VPS (z. B. ~/centric-sicherung/) via gehärtetem im_bild.
PROJEKTION_SKRIPT="$SICHERUNG_VERZ/../../werkzeug/sicherung-status-projektion.mjs"
if [[ -z "${CENTRIC_ZUSTAND_PFAD:-}" ]]; then
  log "WARNUNG: CENTRIC_ZUSTAND_PFAD nicht gesetzt — Statusprojektion übersprungen"
elif [[ ! -d "$CENTRIC_ZUSTAND_PFAD" ]]; then
  log "WARNUNG: CENTRIC_ZUSTAND_PFAD ist kein Verzeichnis ($CENTRIC_ZUSTAND_PFAD) — Statusprojektion übersprungen"
else
  PROJ_Z_REAL="$(realpath -e -- "$CENTRIC_ZUSTAND_PFAD" 2>/dev/null || true)"
  PROJ_Z_NOFOLLOW="$(realpath -s -- "$CENTRIC_ZUSTAND_PFAD" 2>/dev/null || true)"
  PROJ_D_REAL="$(realpath -e -- "$CENTRIC_DATEN_PFAD" 2>/dev/null || true)"
  PROJ_E_REAL="$(realpath -e -- "$LETZTE_DATEI" 2>/dev/null || true)"
  PROJ_E_NOFOLLOW="$(realpath -s -- "$LETZTE_DATEI" 2>/dev/null || true)"
  if [[ -z "$PROJ_Z_REAL" || "$PROJ_Z_REAL" != "$PROJ_Z_NOFOLLOW" || -L "$CENTRIC_ZUSTAND_PFAD" ]]; then
    log "WARNUNG: Statusprojektion fehlgeschlagen (Symlink im Zustandspfad) — Sicherung außer Haus bleibt gültig"
  elif [[ -z "$PROJ_E_REAL" || "$PROJ_E_REAL" != "$PROJ_E_NOFOLLOW" || -L "$LETZTE_DATEI" ]]; then
    log "WARNUNG: Statusprojektion fehlgeschlagen (Symlink in Eingabedatei) — Sicherung außer Haus bleibt gültig"
  elif [[ -z "$PROJ_D_REAL" || "$PROJ_Z_REAL" == "$PROJ_D_REAL" || "$PROJ_Z_REAL" == "$PROJ_D_REAL/"* || "$PROJ_D_REAL" == "$PROJ_Z_REAL/"* ]]; then
    log "WARNUNG: Statusprojektion fehlgeschlagen (Zustands- und Datenpfad überlappen) — Sicherung außer Haus bleibt gültig"
  elif [[ -f "$PROJEKTION_SKRIPT" ]] && command -v node >/dev/null 2>&1; then
    if ! node "$PROJEKTION_SKRIPT" --zustand "$PROJ_Z_REAL" --eingabe "$PROJ_E_REAL"; then
      log "WARNUNG: Statusprojektion fehlgeschlagen — Sicherung außer Haus bleibt gültig"
    fi
  elif ! im_bild -v "$PROJ_Z_REAL:/zustand" -v "$PROJ_E_REAL:/eingabe/letzte-erfolgreiche.json:ro" -- \
    werkzeug/sicherung-status-projektion.mjs --zustand /zustand --eingabe /eingabe/letzte-erfolgreiche.json; then
    log "WARNUNG: Statusprojektion fehlgeschlagen — Sicherung außer Haus bleibt gültig"
  fi
fi
log "Sicherung außer Haus vollständig: $SICHERUNG_NAME, $DATEIEN Dateien, $BYTES Bytes, Snapshot $SNAPSHOT_ID, $(($(date +%s) - START_S)) s"
if [[ -n "$WARNUNG_TEXT" ]]; then
  ping_senden "$ALARM_PING_URL" "/fail" "centric-sicherung warnung: sicherung ausser haus ok (snapshot $SNAPSHOT_ID), $WARNUNG_TEXT" ||
    log "WARNUNG: Warn-Ping fehlgeschlagen"
else
  ping_senden "$ALARM_PING_URL" "" "centric-sicherung ok: $DATEIEN dateien, $BYTES bytes, snapshot $SNAPSHOT_ID, lokal $LOKAL_STAND" ||
    log "WARNUNG: Erfolgs-Ping fehlgeschlagen — der Totmannschalter wird Alarm geben"
fi
exit 0
