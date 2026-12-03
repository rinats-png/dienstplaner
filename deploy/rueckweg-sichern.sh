#!/usr/bin/env bash
# =====================================================================
#  CENTRIC — Rückwegsatz vor einem Deploy verschlüsselt sichern (S-6)
#
#  Statt `cp -a data data.vor-<ST>` usw.: je Teil eine verschlüsselte Kopie
#  <name>.vor-<ST>.tar.gpg im App-Verzeichnis, jede mit Gegenprobe
#  (deploy/sicherung/kopien-verschluesseln.sh). Teile: data, zustand, .env
#  (Pflicht) und compose.override.yml (falls vorhanden).
#
#  Aufruf
#    rueckweg-sichern.sh sichern   [--verz DIR] [--schluessel DATEI] [--stempel ST]
#    rueckweg-sichern.sh entpacken [--verz DIR] [--schluessel DATEI] --stempel ST --nach NEUES_VERZEICHNIS
#
#  Vorgaben: --verz /opt/apps/centric-dienstplanung, --schluessel ~/.config/centric-sicherung/kopien.schluessel,
#  --stempel jetzt (UTC, JJJJMMTTTHHMMSSZ). Werkzeug: CENTRIC_KOPIEN_WERKZEUG oder das daneben liegende.
#
#  sichern bei gestopptem Dienst (wie bisher cp -a), sonst ist data kein fester Stand.
#  Scheitert ein Teil, entfernt der Lauf die Teile, die er selbst angelegt hat; vorhandene Kopien
#  mit demselben Stempel werden nie überschrieben (dann Abbruch vor dem ersten Teil).
#
#  Rückweg (docs/BETRIEB-SICHERUNG.md 2.10): entpacken in ein NEUES Verzeichnis, dann tauschen —
#    mv data data.defekt-<ST2> && mv <neu>/data data   (ebenso zustand, .env, compose.override.yml)
#
#  Exit-Codes: 0 gut · 1 Fehler · 2 Aufruf · 78 Konfiguration (Schlüssel)
# =====================================================================
set -Eeuo pipefail
umask 077

HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WERKZEUG="${CENTRIC_KOPIEN_WERKZEUG:-$HIER/sicherung/kopien-verschluesseln.sh}"
VERZ="/opt/apps/centric-dienstplanung"
SCHLUESSEL="$HOME/.config/centric-sicherung/kopien.schluessel"
STEMPEL=""
NACH=""
readonly PFLICHT=(data zustand .env)
readonly OPTIONAL=(compose.override.yml)

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
abbruch() { local c="$1"; shift; log "FEHLER: $*"; exit "$c"; }

befehl="${1:-}"; shift || true
while (($#)); do
  case "$1" in
    --verz) VERZ="${2:-}"; shift 2 ;;
    --schluessel) SCHLUESSEL="${2:-}"; shift 2 ;;
    --stempel) STEMPEL="${2:-}"; shift 2 ;;
    --nach) NACH="${2:-}"; shift 2 ;;
    *) abbruch 2 "unbekannte Angabe: $1" ;;
  esac
done
[[ -x "$WERKZEUG" || -f "$WERKZEUG" ]] || abbruch 78 "Werkzeug fehlt: $WERKZEUG"
[[ -d "$VERZ" ]] || abbruch 2 "Verzeichnis fehlt: $VERZ"
[[ -z "$STEMPEL" || "$STEMPEL" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || abbruch 2 "Stempel muss JJJJMMTTTHHMMSSZ sein: $STEMPEL"

case "$befehl" in
  sichern)
    : "${STEMPEL:=$(date -u +%Y%m%dT%H%M%SZ)}"
    teile=()
    for t in "${PFLICHT[@]}"; do
      [[ -e "$VERZ/$t" ]] || abbruch 1 "Pflichtteil fehlt: $VERZ/$t — nichts angelegt"
      teile+=("$t")
    done
    for t in "${OPTIONAL[@]}"; do [[ -e "$VERZ/$t" ]] && teile+=("$t"); done
    for t in "${teile[@]}"; do
      [[ -e "$VERZ/$t.vor-$STEMPEL.tar.gpg" ]] && abbruch 1 "Kopie mit diesem Stempel existiert schon: $t.vor-$STEMPEL.tar.gpg — nichts angelegt"
    done
    angelegt=()
    # shellcheck disable=SC2317,SC2329
    zurueckrollen() {
      local a
      for a in "${angelegt[@]+"${angelegt[@]}"}"; do rm -f -- "$a"; done
    }
    for t in "${teile[@]}"; do
      ziel="$VERZ/$t.vor-$STEMPEL.tar.gpg"
      if ! bash "$WERKZEUG" verschluesseln --schluessel "$SCHLUESSEL" "$VERZ/$t" "$ziel"; then
        zurueckrollen
        abbruch 1 "Teil $t scheiterte — die Teile dieses Laufs sind entfernt, Originale unberührt"
      fi
      angelegt+=("$ziel")
    done
    log "Rückwegsatz $STEMPEL verschlüsselt: ${teile[*]} (je Gegenprobe bestanden)"
    printf '%s\n' "$STEMPEL"
    ;;
  entpacken)
    [[ -n "$STEMPEL" ]] || abbruch 2 "--stempel fehlt"
    [[ -n "$NACH" ]] || abbruch 2 "--nach fehlt"
    [[ -e "$NACH" ]] && abbruch 1 "Ziel existiert schon — entpackt wird nur in ein neues Verzeichnis: $NACH"
    [[ -f "$VERZ/data.vor-$STEMPEL.tar.gpg" ]] || abbruch 1 "kein Rückwegsatz $STEMPEL in $VERZ"
    mkdir -m 700 -- "$NACH"
    for t in "${PFLICHT[@]}" "${OPTIONAL[@]}"; do
      kopie="$VERZ/$t.vor-$STEMPEL.tar.gpg"
      [[ -f "$kopie" ]] || { [[ " ${OPTIONAL[*]} " == *" $t "* ]] && continue; abbruch 1 "Teil fehlt: $kopie"; }
      zw="$NACH/.teil-$t"
      bash "$WERKZEUG" entschluesseln --schluessel "$SCHLUESSEL" "$kopie" "$zw" || abbruch 1 "Teil $t nicht entschlüsselbar"
      mv -nT -- "$zw/$t" "$NACH/$t"
      [[ ! -e "$zw/$t" ]] || abbruch 1 "Teil $t: Ziel im neuen Verzeichnis existiert schon"
      rmdir -- "$zw"
    done
    log "Rückwegsatz $STEMPEL entpackt nach $NACH — jetzt tauschen (docs/BETRIEB-SICHERUNG.md 2.10)"
    ;;
  *) abbruch 2 "Aufruf: $0 sichern|entpacken [--verz DIR] [--schluessel DATEI] [--stempel ST] [--nach DIR]" ;;
esac
