#!/usr/bin/env bash
# =====================================================================
#  CENTRIC — Geheimnisse der Sicherung verdeckt anlegen (W63, S-6 + Widerrufbuch)
#
#  Aufruf (nur der Betreiber, im Terminal, als admin — NICHT mit sudo):
#    geheimnis-anlegen.sh anlegen K|W     Wert verdeckt einfügen, Datei anlegen
#    geheimnis-anlegen.sh gegenprobe K|W  Wert noch einmal einfügen: GLEICH/VERSCHIEDEN
#    geheimnis-anlegen.sh pruefen         Modus, Länge, Trennung — nie ein Wert
#
#    K  Kopienschlüssel (S-6)            ~/.config/centric-sicherung/kopien.schluessel
#    W  restic-Passwort Widerrufbuch     ~/.config/centric-sicherung/widerrufbuch-restic-passwort
#
#  Regeln (Betreiberentscheidung 04.12. 09:00 Nr. 3, docs/acc45/S6-WIDERRUFBUCH-BETREIBERSCHRITTE.md):
#   - Das Geheimnis kommt nur über die verdeckte Eingabe (read -rs) herein: nie als
#     Argument, nie aus der Umgebung, nie aus einer Umleitung (stdin muss ein
#     Terminal sein). Nichts wird angezeigt oder geloggt.
#   - Genau 40 Buchstaben/Ziffern (Generator des Passwortmanagers); W verschieden
#     von K und vom Passwort der Sicherung der Ablage — sonst ABBRUCH, nichts geschrieben.
#   - Die Datei entsteht direkt mit Modus 600 (umask 077, noclobber): keine
#     Zwischendatei, auch nicht unter /tmp. Eine vorhandene Datei wird nie
#     überschrieben.
#   - Kontrollzeilen beginnen mit „KONTROLLE“; der Betreiber meldet sie zurück.
#   - W65: W nur mit lesbarer Konfiguration der Ablage-Sicherung (~/.config/centric-sicherung/env mit
#     RESTIC_PASSWORD_FILE, Datei lesbar) — sonst ließe sich „W verschieden vom Passwort der Ablage“ nicht
#     prüfen: ABBRUCH mit Code 78 (EX_CONFIG), vor der Eingabe, nichts geschrieben (wie widerrufbuch-init.sh).
#  Exit: 0 gut · 1 Abbruch (nichts geschrieben) bzw. VERSCHIEDEN · 2 Aufruf · 3 Datei besteht schon
#        · 78 W ohne lesbare Ablage-Konfiguration (nichts geschrieben)
# =====================================================================
set -Eeuo pipefail
set +x
umask 077
ulimit -c 0 2>/dev/null || true

readonly VERZ="$HOME/.config/centric-sicherung"
readonly ABLAGE_KONFIG="$VERZ/env"
readonly LAENGE=40
S=""
trap 'S=""; unset S' EXIT

abbruch() {
  printf 'ABBRUCH: %s\n' "$1"
  exit "${2:-1}"
}
aufruf() {
  printf 'Aufruf: %s anlegen K|W · gegenprobe K|W · pruefen\n' "${0##*/}" >&2
  exit 2
}

datei_von() {
  case "$1" in
    K) printf '%s' "$VERZ/kopien.schluessel" ;;
    W) printf '%s' "$VERZ/widerrufbuch-restic-passwort" ;;
    *) aufruf ;;
  esac
}

# Passwortdatei der Sicherung der Ablage (RESTIC_PASSWORD_FILE in ~/.config/centric-sicherung/env); leer, wenn keine.
ablage_passwortdatei() {
  local zeile wert
  [[ -f "$ABLAGE_KONFIG" && -r "$ABLAGE_KONFIG" ]] || return 0
  zeile="$(grep -E '^RESTIC_PASSWORD_FILE=' "$ABLAGE_KONFIG" | tail -n1 || true)"
  wert="${zeile#RESTIC_PASSWORD_FILE=}"
  wert="${wert%$'\r'}"
  wert="${wert#\"}"; wert="${wert%\"}"; wert="${wert#\'}"; wert="${wert%\'}"
  case "$wert" in \~/*) wert="$HOME/${wert#\~/}" ;; esac
  [[ -n "$wert" && -f "$wert" && -r "$wert" ]] && printf '%s' "$wert"
  return 0
}

# Vergleich mit dem Inhalt einer Datei, ohne Ausgabe (Zeilenende am Schluss zählt nicht).
gleich_wie() {
  [[ -n "$2" && -f "$2" && -r "$2" ]] || return 1
  [[ "$1" == "$(<"$2")" ]]
}

verzeichnis_pruefen() {
  [[ "$(id -u)" -ne 0 ]] || abbruch "nicht mit sudo/als root ausführen — als admin, sonst gehört die Datei root"
  [[ -d "$VERZ" ]] || abbruch "$VERZ fehlt (Voraussetzung V3, Koordinator)"
  [[ -O "$VERZ" ]] || abbruch "$VERZ gehört nicht dem ausführenden Benutzer"
  [[ "$(stat -c '%a' "$VERZ")" == 700 ]] || abbruch "$VERZ hat nicht Modus 700 (Voraussetzung V3)"
}

verdeckt_lesen() {
  [[ -t 0 ]] || abbruch "Eingabe nur direkt im Terminal (keine Umleitung, keine Pipe) — nichts geschrieben"
  IFS= read -rs -p "$1" S || S=""
  printf '\n'
}

anlegen() {
  local was="$1" ziel name
  ziel="$(datei_von "$was")"
  name="${ziel##*/}"
  verzeichnis_pruefen
  [[ ! -e "$ziel" ]] || abbruch "$name besteht schon — nichts geschrieben, dem Koordinator melden" 3
  # W65: ohne vergleichbares Passwort der Ablage kein W (sonst würde still ohne diese Prüfung geschrieben).
  if [[ "$was" == W && -z "$(ablage_passwortdatei)" ]]; then
    abbruch "Ablage-Konfiguration nicht lesbar ($ABLAGE_KONFIG mit RESTIC_PASSWORD_FILE, Datei lesbar) — W nicht angelegt, nichts geschrieben" 78
  fi
  verdeckt_lesen ">>> JETZT $was einfügen (unsichtbar), dann Enter: "
  if [[ ${#S} -ne $LAENGE || ! "$S" =~ ^[A-Za-z0-9]+$ ]]; then
    S=""
    abbruch "nicht $LAENGE Buchstaben/Ziffern — nichts geschrieben"
  fi
  if [[ "$was" == W ]]; then
    ! gleich_wie "$S" "$(datei_von K)" || { S=""; abbruch "W gleicht K — W muss ein eigenes, neues Passwort sein; nichts geschrieben"; }
    ! gleich_wie "$S" "$(ablage_passwortdatei)" || { S=""; abbruch "W gleicht dem Passwort der Sicherung der Ablage — eigenes Passwort ist Pflicht; nichts geschrieben"; }
  else
    ! gleich_wie "$S" "$(datei_von W)" || { S=""; abbruch "K gleicht W — nichts geschrieben"; }
  fi
  # Direkt in die Zieldatei, exklusiv (noclobber = O_EXCL), Modus 600 über umask — keine Zwischendatei.
  if ! (set -o noclobber; printf '%s' "$S" >"$ziel") 2>/dev/null; then
    S=""
    abbruch "$name konnte nicht angelegt werden (besteht schon?) — nichts überschrieben" 3
  fi
  S=""
  chmod 600 "$ziel"
  printf 'KONTROLLE %s: GESCHRIEBEN %s %s %s\n' "$was" "$(stat -c '%a' "$ziel")" "$(stat -c '%s' "$ziel")" "$name"
}

gegenprobe() {
  local was="$1" ziel
  ziel="$(datei_von "$was")"
  verzeichnis_pruefen
  [[ -f "$ziel" ]] || abbruch "${ziel##*/} fehlt"
  verdeckt_lesen ">>> JETZT $was noch einmal einfügen (unsichtbar), dann Enter: "
  if gleich_wie "$S" "$ziel"; then
    S=""
    printf 'KONTROLLE %s: GLEICH\n' "$was"
  else
    S=""
    printf 'KONTROLLE %s: VERSCHIEDEN\n' "$was"
    exit 1
  fi
}

pruefen() {
  local was ziel ok=0 ablage
  verzeichnis_pruefen
  for was in K W; do
    ziel="$(datei_von "$was")"
    if [[ -f "$ziel" ]]; then
      printf 'KONTROLLE %s: %s %s %s\n' "$was" "$(stat -c '%a' "$ziel")" "$(stat -c '%s' "$ziel")" "${ziel##*/}"
      [[ "$(stat -c '%a' "$ziel")" == 600 && "$(stat -c '%s' "$ziel")" == "$LAENGE" && -O "$ziel" ]] || ok=1
    else
      printf 'KONTROLLE %s: FEHLT %s\n' "$was" "${ziel##*/}"
      ok=1
    fi
  done
  if [[ -f "$(datei_von K)" && -f "$(datei_von W)" ]]; then
    if gleich_wie "$(<"$(datei_von W)")" "$(datei_von K)"; then echo "KONTROLLE K-W: GLEICH (Fehler)"; ok=1; else echo "KONTROLLE K-W: VERSCHIEDEN"; fi
  fi
  ablage="$(ablage_passwortdatei)"
  if [[ -z "$ablage" ]]; then
    echo "KONTROLLE W-ABLAGE: NICHT PRUEFBAR"
    ok=1
  elif [[ -f "$(datei_von W)" ]] && gleich_wie "$(<"$(datei_von W)")" "$ablage"; then
    echo "KONTROLLE W-ABLAGE: GLEICH (Fehler)"
    ok=1
  else
    echo "KONTROLLE W-ABLAGE: VERSCHIEDEN"
  fi
  return "$ok"
}

[[ $# -ge 1 ]] || aufruf
case "$1" in
  anlegen) [[ $# -eq 2 ]] || aufruf; anlegen "$2" ;;
  gegenprobe) [[ $# -eq 2 ]] || aufruf; gegenprobe "$2" ;;
  pruefen) [[ $# -eq 1 ]] || aufruf; pruefen ;;
  *) aufruf ;;
esac
