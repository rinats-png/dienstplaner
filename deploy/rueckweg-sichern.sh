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
#    rueckweg-sichern.sh sichern   [--verz DIR] [--ziel DIR] [--schluessel DATEI] [--stempel ST]
#    rueckweg-sichern.sh entpacken [--verz DIR] [--schluessel DATEI] --stempel ST --nach NEUES_VERZEICHNIS
#    rueckweg-sichern.sh pruefen   [--verz DIR] [--schluessel DATEI] --stempel ST [--gegen KLARTEXTSATZ]
#
#  Vorgaben: --verz /opt/apps/centric-dienstplanung, --schluessel ~/.config/centric-sicherung/kopien.schluessel,
#  --stempel jetzt (UTC, JJJJMMTTTHHMMSSZ). Werkzeug: CENTRIC_KOPIEN_WERKZEUG oder das daneben liegende.
#
#  --ziel (nur sichern): Ablageort der Kopien, Vorgabe --verz. Damit wird ein vorhandener Klartextsatz
#  .vor-<ST>/ (früher `cp -a data zustand .env compose.override.yml .vor-<ST>/`) unter DEMSELBEN Stempel
#  verschlüsselt neben das App-Verzeichnis gelegt: sichern --verz <app>/.vor-<ST> --ziel <app> --stempel <ST>.
#  Der Klartext bleibt; entfernt wird er erst nach `pruefen --gegen` und ausdrücklicher Freigabe (Nr. 11).
#  pruefen: jeder Teil des Stempels wird in ein eigenes 0700-Temp-Verzeichnis entschlüsselt (Gegenprobe),
#  mit --gegen zusätzlich byte-gleich gegen den Klartextsatz verglichen, danach entfernt. Ändert nichts.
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
    --ziel) ZIEL="${2:-}"; shift 2 ;;
    --gegen) GEGEN="${2:-}"; shift 2 ;;
    *) abbruch 2 "unbekannte Angabe: $1" ;;
  esac
done
[[ -x "$WERKZEUG" || -f "$WERKZEUG" ]] || abbruch 78 "Werkzeug fehlt: $WERKZEUG"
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
    ;;
  pruefen)
    [[ -n "$STEMPEL" ]] || abbruch 2 "--stempel fehlt"
    [[ -z "$GEGEN" || -d "$GEGEN" ]] || abbruch 2 "--gegen ist kein Verzeichnis: $GEGEN"
    pr=""
    # shellcheck disable=SC2317,SC2329
    pr_weg() { if [[ -n "$pr" ]]; then chmod -R u+rwX "$pr" 2>/dev/null || true; rm -rf -- "$pr"; fi; }
    trap pr_weg EXIT
    trap 'exit 143' TERM INT HUP
    pr="$(mktemp -d "${TMPDIR:-/tmp}/rueckweg-pruefen-XXXXXX")"
    chmod 700 "$pr"
    n=0
    for t in "${PFLICHT[@]}"; do   # erst Vollständigkeit, dann entschlüsseln
      [[ -f "$VERZ/$t.vor-$STEMPEL.tar.gpg" ]] || abbruch 1 "Teil fehlt: $VERZ/$t.vor-$STEMPEL.tar.gpg"
    done
    for t in "${PFLICHT[@]}" "${OPTIONAL[@]}"; do
      kopie="$VERZ/$t.vor-$STEMPEL.tar.gpg"
      if [[ ! -f "$kopie" ]]; then
        [[ " ${OPTIONAL[*]} " == *" $t "* ]] || abbruch 1 "Teil fehlt: $kopie"
        [[ -z "$GEGEN" || ! -e "$GEGEN/$t" ]] || abbruch 1 "Teil $t liegt im Klartextsatz, aber nicht verschlüsselt vor"
        continue
      fi
      bash "$WERKZEUG" entschluesseln --schluessel "$SCHLUESSEL" "$kopie" "$pr/$t" || abbruch 1 "Teil $t nicht entschlüsselbar"
      if [[ -n "$GEGEN" ]]; then
        [[ -e "$GEGEN/$t" ]] || abbruch 1 "Teil $t fehlt im Klartextsatz $GEGEN"
        diff -r --no-dereference -q -- "$pr/$t/$t" "$GEGEN/$t" >/dev/null 2>&1 ||
          abbruch 1 "Teil $t weicht ab vom Klartextsatz — Klartext NICHT ersetzen"
      fi
      chmod -R u+rwX "$pr/$t" 2>/dev/null || true
      rm -rf -- "${pr:?}/$t"
      n=$((n + 1))
    done
    if [[ -n "$GEGEN" ]]; then
      log "Rückwegsatz $STEMPEL geprüft: $n Teile entschlüsselbar, byte-gleich zum Klartextsatz"
    else
      log "Rückwegsatz $STEMPEL geprüft: $n Teile entschlüsselbar"
    fi
    ;;
  *) abbruch 2 "Aufruf: $0 sichern|entpacken|pruefen [--verz DIR] [--ziel DIR] [--schluessel DATEI] [--stempel ST] [--nach DIR] [--gegen DIR]" ;;
esac
