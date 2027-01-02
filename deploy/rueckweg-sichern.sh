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
#    rueckweg-sichern.sh sichern   [--verz DIR] [--ziel DIR] [--schluessel DATEI] [--stempel ST] [--altersvorschau]
#    rueckweg-sichern.sh entpacken [--verz DIR] [--schluessel DATEI] --stempel ST --nach NEUES_VERZEICHNIS [--altersvorschau]
#    rueckweg-sichern.sh pruefen   [--verz DIR] [--schluessel DATEI] --stempel ST [--gegen KLARTEXTSATZ] [--altersvorschau]
#    rueckweg-sichern.sh status    [--verz DIR] [--lokal DIR] [--temp DIR]
#
#  S-9 Block 6.1 (Betreiberentscheidung 01.01.2027) — Altersgrenzen (NUR Vorschau/Status, vor S-2 kein automatisches Löschen!):
#    RUECKWEG_MAX_TAGE=14 (Rückwegkopien) · LOKAL_MAX_TAGE=7 (lokale Serverkopien) · TEMP_RESTORE_MAX_H=24 (Temp-Restore).
#    Die letzte nachweislich brauchbare Sicherung bleibt immer geschützt.
#
#  Vorgaben: --verz /opt/apps/centric-dienstplanung, --schluessel ~/.config/centric-sicherung/kopien.schluessel,
#  --stempel jetzt (UTC, JJJJMMTTTHHMMSSZ). Werkzeug: CENTRIC_KOPIEN_WERKZEUG oder das daneben liegende.
#
#  --ziel (nur sichern): Ablageort der Kopien, Vorgabe --verz. Damit wird ein vorhandener Klartextsatz
#  .vor-<ST>/ (früher `cp -a data zustand .env compose.override.yml .vor-<ST>/`) unter DEMSELBEN Stempel
#  verschlüsselt neben das App-Verzeichnis gelegt: sichern --verz <app>/.vor-<ST> --ziel <app> --stempel <ST>.
#  Der Klartext bleibt; entfernt wird er erst nach `pruefen --gegen` und ausdrücklicher Freigabe (Nr. 11).
#  pruefen: jeder Teil des Stempels wird im Strom entschlüsselt (gpg -d | tar), nie auf die Platte: ohne --gegen
#  nur gelesen (kopien-verschluesseln.sh pruefen), mit --gegen per tar --compare gegen den Klartextsatz (Inhalt,
#  Modus, Eigentümer, Eintragsliste; die Änderungszeit zählt nicht). Ändert nichts.
#  Schlüssel: nie in --verz oder --ziel (Exit 78) — sonst läge er neben den Kopien, die er schützt.
#
#  sichern bei gestopptem Dienst (wie bisher cp -a), sonst ist data kein fester Stand.
#  Alle Teile entstehen zuerst in .unfertig-<ST>-XXXXXX/ und werden erst nach dem letzten Teil an
#  ihre Namen gelegt. Scheitert ein Teil oder kommt SIGTERM/SIGINT, entfernt der Lauf alles, was er
#  angelegt hat (W14 L-1); vorhandene Kopien mit demselben Stempel werden nie überschrieben.
#
#  Rückweg (docs/BETRIEB-SICHERUNG.md 2.10): entpacken in ein NEUES Verzeichnis, dann tauschen —
#    mv data data.defekt-<ST2> && mv <neu>/data data   (ebenso .env, compose.override.yml)
#  Die Schlüsselepoche wird NIE zurückgetauscht (W14 M-1, BETRIEB-SICHERUNG §8): entpacken legt sie
#  nur als <neu>/zustand.nur-ansehen ab — zum Vergleichen, nie an ihre Stelle.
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
ZIEL=""
GEGEN=""
LOKAL_VERZ=""
TEMP_VERZ=""
ALTERSVORSCHAU=0
readonly PFLICHT=(data zustand .env)
readonly OPTIONAL=(compose.override.yml)
# S-9 Block 6.1: Obergrenzen (nur Vorschau/Status — vor S-2 kein automatisches Löschen).
readonly RUECKWEG_MAX_TAGE="${RUECKWEG_MAX_TAGE:-14}"
readonly LOKAL_MAX_TAGE="${LOKAL_MAX_TAGE:-7}"
readonly TEMP_RESTORE_MAX_H="${TEMP_RESTORE_MAX_H:-24}"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
abbruch() { local c="$1"; shift; log "FEHLER: $*"; exit "$c"; }

altersgrenzen_pruefen() {
  [[ "$RUECKWEG_MAX_TAGE" =~ ^[1-9][0-9]{0,2}$ ]] || abbruch 78 "RUECKWEG_MAX_TAGE muss eine Zahl 1–999 sein: $RUECKWEG_MAX_TAGE"
  [[ "$LOKAL_MAX_TAGE" =~ ^[1-9][0-9]{0,2}$ ]] || abbruch 78 "LOKAL_MAX_TAGE muss eine Zahl 1–999 sein: $LOKAL_MAX_TAGE"
  [[ "$TEMP_RESTORE_MAX_H" =~ ^[1-9][0-9]{0,3}$ ]] || abbruch 78 "TEMP_RESTORE_MAX_H muss eine Zahl 1–9999 sein: $TEMP_RESTORE_MAX_H"
}

altersstatus_ausgeben() {
  local verz="$1" lokal="$2" temp="$3"
  local jetzt_s mtime_s alter_d alter_h st juengster_st="" name pfad
  local -a stempel_alle=() vollstaendige=()
  local -A gesehen=()
  jetzt_s="$(date +%s)"
  log "Altersvorschau (NUR Status — vor S-2 kein automatisches Löschen): rueckweg=${RUECKWEG_MAX_TAGE}d lokal=${LOKAL_MAX_TAGE}d temp=${TEMP_RESTORE_MAX_H}h"
  while IFS= read -r -d '' name; do
    if [[ "$name" =~ \.vor-([0-9]{8}T[0-9]{6}Z)\.tar\.gpg$ ]]; then
      st="${BASH_REMATCH[1]}"
      if [[ -z "${gesehen[$st]+x}" ]]; then
        gesehen["$st"]=1
        stempel_alle+=("$st")
      fi
    fi
  done < <(find "$verz" -mindepth 1 -maxdepth 1 -type f -name '*.vor-*.tar.gpg' -printf '%f\0')
  if ((${#stempel_alle[@]} > 0)); then
    mapfile -t stempel_alle < <(printf '%s\n' "${stempel_alle[@]}" | LC_ALL=C sort)
    for st in "${stempel_alle[@]}"; do
      if [[ -f "$verz/data.vor-$st.tar.gpg" && -f "$verz/zustand.vor-$st.tar.gpg" && -f "$verz/.env.vor-$st.tar.gpg" ]]; then
        vollstaendige+=("$st")
      fi
    done
    if ((${#vollstaendige[@]} > 0)); then
      juengster_st="${vollstaendige[${#vollstaendige[@]}-1]}"
    else
      juengster_st="${stempel_alle[${#stempel_alle[@]}-1]}"
      log "WARNUNG: kein vollständiger Rückwegsatz gefunden — jüngster vorhandener Stempel $juengster_st bleibt geschützt"
    fi
    for st in "${stempel_alle[@]}"; do
      pfad="$verz/data.vor-$st.tar.gpg"
      if [[ ! -f "$pfad" ]]; then
        pfad="$(find "$verz" -mindepth 1 -maxdepth 1 -type f -name "*.vor-$st.tar.gpg" | LC_ALL=C sort | sed -n '1p')"
      fi
      [[ -n "$pfad" && -f "$pfad" ]] || continue
      mtime_s="$(stat -c '%Y' "$pfad")"
      alter_d="$(((jetzt_s - mtime_s) / 86400))"
      if [[ "$st" == "$juengster_st" ]]; then
        if ((alter_d > RUECKWEG_MAX_TAGE)); then
          log "WARNUNG: rückweg $st (${alter_d}d > ${RUECKWEG_MAX_TAGE}d) GESCHUETZT (letzte brauchbare Sicherung)"
        else
          log "ok: rückweg $st (${alter_d}d <= ${RUECKWEG_MAX_TAGE}d, letzte brauchbare Sicherung)"
        fi
      elif ((alter_d > RUECKWEG_MAX_TAGE)); then
        log "VORSCHAU: rückweg $st (${alter_d}d > ${RUECKWEG_MAX_TAGE}d) überfällig — nichts gelöscht"
      else
        log "ok: rückweg $st (${alter_d}d <= ${RUECKWEG_MAX_TAGE}d)"
      fi
    done
  fi
  if [[ -n "$lokal" && -d "$lokal" ]]; then
    local -a lokale=()
    mapfile -t lokale < <(find "$lokal" -mindepth 1 -maxdepth 1 \( -type d -name 'centric-sicherung-*' -o -type f -name 'centric-sicherung-*.tar.gpg' \) -printf '%f\n' | LC_ALL=C sort)
    if ((${#lokale[@]} > 0)); then
      local juengste_lokal="${lokale[${#lokale[@]}-1]}"
      for name in "${lokale[@]}"; do
        mtime_s="$(stat -c '%Y' "$lokal/$name")"
        alter_d="$(((jetzt_s - mtime_s) / 86400))"
        if [[ "$name" == "$juengste_lokal" ]]; then
          if ((alter_d > LOKAL_MAX_TAGE)); then
            log "WARNUNG: lokal $name (${alter_d}d > ${LOKAL_MAX_TAGE}d) GESCHUETZT (letzte brauchbare Sicherung)"
          else
            log "ok: lokal $name (${alter_d}d <= ${LOKAL_MAX_TAGE}d, letzte brauchbare Sicherung)"
          fi
        elif ((alter_d > LOKAL_MAX_TAGE)); then
          log "VORSCHAU: lokal $name (${alter_d}d > ${LOKAL_MAX_TAGE}d) überfällig — nichts gelöscht"
        else
          log "ok: lokal $name (${alter_d}d <= ${LOKAL_MAX_TAGE}d)"
        fi
      done
    fi
  fi
  if [[ -n "$temp" && -d "$temp" ]]; then
    while IFS= read -r -d '' name; do
      mtime_s="$(stat -c '%Y' "$temp/$name")"
      alter_h="$(((jetzt_s - mtime_s) / 3600))"
      if ((alter_h > TEMP_RESTORE_MAX_H)); then
        log "VORSCHAU: temp-restore $name (${alter_h}h > ${TEMP_RESTORE_MAX_H}h) überfällig — nichts gelöscht"
      else
        log "ok: temp-restore $name (${alter_h}h <= ${TEMP_RESTORE_MAX_H}h)"
      fi
    done < <(find "$temp" -mindepth 1 -maxdepth 1 \( -name '.unfertig-*' -o -name '.wiederherstellung-*' -o -name '.teil-*' \) -printf '%f\0')
  fi
}

befehl="${1:-}"; shift || true
while (($#)); do
  case "$1" in
    --verz) VERZ="${2:-}"; shift 2 ;;
    --schluessel) SCHLUESSEL="${2:-}"; shift 2 ;;
    --stempel) STEMPEL="${2:-}"; shift 2 ;;
    --nach) NACH="${2:-}"; shift 2 ;;
    --ziel) ZIEL="${2:-}"; shift 2 ;;
    --gegen) GEGEN="${2:-}"; shift 2 ;;
    --lokal) LOKAL_VERZ="${2:-}"; shift 2 ;;
    --temp) TEMP_VERZ="${2:-}"; shift 2 ;;
    --altersvorschau) ALTERSVORSCHAU=1; shift ;;
    *) abbruch 2 "unbekannte Angabe: $1" ;;
  esac
done
altersgrenzen_pruefen
[[ "$befehl" == "status" || -x "$WERKZEUG" || -f "$WERKZEUG" ]] || abbruch 78 "Werkzeug fehlt: $WERKZEUG"
[[ -d "$VERZ" ]] || abbruch 2 "Verzeichnis fehlt: $VERZ"
[[ -z "$STEMPEL" || "$STEMPEL" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || abbruch 2 "Stempel muss JJJJMMTTTHHMMSSZ sein: $STEMPEL"
: "${ZIEL:=$VERZ}"
[[ -d "$ZIEL" ]] || abbruch 2 "Ablageort (--ziel) fehlt: $ZIEL"
VERZ_R="$(realpath -- "$VERZ")"
ZIEL_R="$(realpath -- "$ZIEL")"
# Liegt PFAD in VERZEICHNIS (oder ist es)?
liegt_in() { [[ "$1" == "$2" || "$1" == "$2/"* ]]; }
if [[ "$ZIEL_R" != "$VERZ_R" ]] && liegt_in "$ZIEL_R" "$VERZ_R"; then
  abbruch 2 "--ziel liegt im Quellverzeichnis --verz — die Kopien würden in den Satz geschrieben: $ZIEL"
fi
SCHLUESSEL_R="$(realpath -m -- "$SCHLUESSEL")"
if liegt_in "$SCHLUESSEL_R" "$VERZ_R" || liegt_in "$SCHLUESSEL_R" "$ZIEL_R"; then
  abbruch 78 "Schlüssel liegt im App-Verzeichnis oder im Ablageort der Kopien — er gehört nach ~/.config/centric-sicherung (docs/acc45/S6-WIDERRUFBUCH-BETREIBERSCHRITTE.md)"
fi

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
      [[ -e "$ZIEL/$t.vor-$STEMPEL.tar.gpg" ]] && abbruch 1 "Kopie mit diesem Stempel existiert schon: $t.vor-$STEMPEL.tar.gpg — nichts angelegt"
    done
    # Fallen zuerst, dann das Bauverzeichnis: ein Signal dazwischen hinterlässt nichts.
    bau=""
    angelegt=()
    fertig=0
    # shellcheck disable=SC2317,SC2329
    aufraeumen() {
      local a
      if ((fertig == 0)); then
        for a in "${angelegt[@]+"${angelegt[@]}"}"; do rm -f -- "$a"; done
      fi
      if [[ -n "$bau" ]]; then rm -rf -- "$bau"; fi
    }
    trap aufraeumen EXIT
    trap 'log "abgebrochen (Signal) — Teile dieses Laufs werden entfernt"; exit 143' TERM INT HUP
    bau="$(mktemp -d "$ZIEL/.unfertig-$STEMPEL-XXXXXX")"
    chmod 700 "$bau"
    for t in "${teile[@]}"; do
      bash "$WERKZEUG" verschluesseln --schluessel "$SCHLUESSEL" "$VERZ/$t" "$bau/$t.vor-$STEMPEL.tar.gpg" ||
        abbruch 1 "Teil $t scheiterte — von diesem Lauf bleibt nichts, Originale unberührt"
    done
    for t in "${teile[@]}"; do
      ziel="$ZIEL/$t.vor-$STEMPEL.tar.gpg"
      mv -nT -- "$bau/$t.vor-$STEMPEL.tar.gpg" "$ziel"
      [[ ! -e "$bau/$t.vor-$STEMPEL.tar.gpg" && -f "$ziel" && ! -L "$ziel" ]] ||
        abbruch 1 "Ziel ist inzwischen entstanden, nichts überschrieben: $ziel"
      angelegt+=("$ziel")
    done
    fertig=1
    log "Rückwegsatz $STEMPEL verschlüsselt: ${teile[*]} (je Gegenprobe bestanden)"
    if ((ALTERSVORSCHAU == 1)); then altersstatus_ausgeben "$ZIEL" "$LOKAL_VERZ" "${TEMP_VERZ:-$ZIEL}"; fi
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
      bash "$WERKZEUG" entschluesseln --schluessel "$SCHLUESSEL" "$kopie" "$zw" || abbruch 1 "Teil $t nicht entschlüsselbar — $NACH verwerfen"
      name="$t"
      [[ "$t" == zustand ]] && name="zustand.nur-ansehen"     # nie unter dem Namen zustand (M-1)
      mv -nT -- "$zw/$t" "$NACH/$name"
      [[ ! -e "$zw/$t" ]] || abbruch 1 "Teil $t: Ziel im neuen Verzeichnis existiert schon"
      rmdir -- "$zw"
    done
    log "Rückwegsatz $STEMPEL entpackt nach $NACH — data, .env, compose.override.yml tauschen; zustand.nur-ansehen NIE (docs/BETRIEB-SICHERUNG.md 2.10)"
    if ((ALTERSVORSCHAU == 1)); then altersstatus_ausgeben "$VERZ" "$LOKAL_VERZ" "${TEMP_VERZ:-$VERZ}"; fi
    ;;
  pruefen)
    [[ -n "$STEMPEL" ]] || abbruch 2 "--stempel fehlt"
    [[ -z "$GEGEN" || -d "$GEGEN" ]] || abbruch 2 "--gegen ist kein Verzeichnis: $GEGEN"
    n=0
    for t in "${PFLICHT[@]}"; do   # erst Vollständigkeit, dann lesen
      [[ -f "$VERZ/$t.vor-$STEMPEL.tar.gpg" ]] || abbruch 1 "Teil fehlt: $VERZ/$t.vor-$STEMPEL.tar.gpg"
    done
    for t in "${PFLICHT[@]}" "${OPTIONAL[@]}"; do
      kopie="$VERZ/$t.vor-$STEMPEL.tar.gpg"
      if [[ ! -f "$kopie" ]]; then
        [[ " ${OPTIONAL[*]} " == *" $t "* ]] || abbruch 1 "Teil fehlt: $kopie"
        [[ -z "$GEGEN" || ! -e "$GEGEN/$t" ]] || abbruch 1 "Teil $t liegt im Klartextsatz, aber nicht verschlüsselt vor"
        continue
      fi
      # Im Strom, kein Klartext auf der Platte (Opus-Review W51).
      if [[ -n "$GEGEN" ]]; then
        [[ -e "$GEGEN/$t" ]] || abbruch 1 "Teil $t fehlt im Klartextsatz $GEGEN"
        bash "$WERKZEUG" vergleichen --schluessel "$SCHLUESSEL" "$kopie" "$GEGEN" ||
          abbruch 1 "Teil $t weicht ab vom Klartextsatz (oder ist nicht entschlüsselbar) — Klartext NICHT ersetzen"
      else
        bash "$WERKZEUG" pruefen --schluessel "$SCHLUESSEL" "$kopie" || abbruch 1 "Teil $t nicht entschlüsselbar"
      fi
      n=$((n + 1))
    done
    if [[ -n "$GEGEN" ]]; then
      log "Rückwegsatz $STEMPEL geprüft: $n Teile entschlüsselbar, gleich in Inhalt, Modus und Eigentümer zum Klartextsatz"
    else
      log "Rückwegsatz $STEMPEL geprüft: $n Teile entschlüsselbar"
    fi
    if ((ALTERSVORSCHAU == 1)); then altersstatus_ausgeben "$VERZ" "$LOKAL_VERZ" "${TEMP_VERZ:-$VERZ}"; fi
    ;;
  status)
    altersstatus_ausgeben "$VERZ" "$LOKAL_VERZ" "${TEMP_VERZ:-$VERZ}"
    ;;
  *) abbruch 2 "Aufruf: $0 sichern|entpacken|pruefen|status [--verz DIR] [--ziel DIR] [--schluessel DATEI] [--stempel ST] [--nach DIR] [--gegen DIR] [--lokal DIR] [--temp DIR] [--altersvorschau]" ;;
esac
