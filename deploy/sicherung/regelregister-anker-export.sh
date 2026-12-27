#!/usr/bin/env bash
# =====================================================================
#  CENTRIC — Externer Hashketten-Anker-Export für das Regelregister (ID 72, W210 M1)
#
#  Exportiert die geprüfte Kettenspitze aus CENTRIC_ZUSTAND/regelregister-anker.json
#  in ein eigenes Verzeichnis außerhalb von CENTRIC_DATEN und CENTRIC_ZUSTAND
#  (Vorgabe: ~/sicherung/regelregister-anker). Damit läuft der unveränderliche
#  Tip-Verlauf ohne bezahltes S3 und ohne neuen Server über Acronis mit.
#  Optional kann mit --restic-konfig <env> ein zusätzliches Backup mit Tag
#  `regelregister-anker` in ein bestehendes restic-Repository erfolgen (kein
#  forget, kein prune).
#
#  Aufruf:
#    regelregister-anker-export.sh [exportieren|pruefen] \
#      [--zustand PFAD] [--ziel PFAD] [--daten PFAD] \
#      [--env-datei PFAD] [--restic-konfig PFAD] [--erlaube-leer] [--json]
#
#  Exit-Codes:
#    0 = OK · 1 = Prüffehler · 2 = Konfiguration · 3 = Abweichung/Rücksprung · 75 = Sperre
# =====================================================================
set -Eeuo pipefail
umask 077

# Geerbte Zugangsdaten für restic/Cloud niemals übernehmen (wie gemeinsam.sh, Wave 28).
unset -v RESTIC_PASSWORD RESTIC_PASSWORD_COMMAND RESTIC_PASSWORD_FILE RESTIC_REPOSITORY RESTIC_REPOSITORY_FILE RESTIC_CACHE_DIR
while IFS= read -r _geerbt; do
  case "$_geerbt" in
    AWS_* | B2_* | RESTIC_FROM_*) unset -v -- "$_geerbt" ;;
  esac
done < <(compgen -e)
unset -v _geerbt

readonly CODE_KONFIG=2
readonly CODE_GESPERRT=75
readonly ANKER_TAG=regelregister-anker
readonly ZEILE_MUSTER='^([A-Z][A-Z0-9_]*)=(.*)$'
readonly LEER_MUSTER='^[[:space:]]*(#.*)?$'
readonly DOPPELT_MUSTER='^"(.*)"$'
readonly EINFACH_MUSTER="^'(.*)'\$"
readonly RESTIC_ERLAUBT='^(RESTIC_REPOSITORY|RESTIC_PASSWORD_FILE|RESTIC_HOST|RESTIC_BIN|RESTIC_CACHE_DIR|RESTIC_COMPRESSION|RESTIC_PACK_SIZE|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|AWS_DEFAULT_REGION|AWS_SESSION_TOKEN|B2_ACCOUNT_ID|B2_ACCOUNT_KEY)$'
readonly RESTIC_EXPORT='^(RESTIC_REPOSITORY|RESTIC_PASSWORD_FILE|RESTIC_CACHE_DIR|RESTIC_COMPRESSION|RESTIC_PACK_SIZE|AWS_[A-Z_]+|B2_[A-Z_]+)$'

SKRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WERKZEUG_JS="$SKRIPT_DIR/../../werkzeug/regelregister-anker.mjs"

log_err() { printf '%s FEHLER: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
abbruch_konfig() { log_err "$*"; exit "$CODE_KONFIG"; }

dateimodus_pruefen() {
  local datei="$1" was="$2" modus
  [[ -f "$datei" && ! -L "$datei" ]] || abbruch_konfig "$was fehlt oder ist ein Symlink: $datei"
  [[ -O "$datei" ]] || abbruch_konfig "$was gehört nicht dem ausführenden Benutzer: $datei"
  modus="$(stat -c '%a' -- "$datei")"
  case "$modus" in
    600 | 400) ;;
    *) abbruch_konfig "$was hat Modus $modus, verlangt ist 600 oder 400" ;;
  esac
}

pfad_ohne_schraegstrich() {
  local wert="$1"
  while [[ "$wert" != "/" && "$wert" == */ ]]; do
    wert="${wert%/}"
  done
  printf '%s' "$wert"
}

# Weist leere Pfade, ..-Segmente, URL-kodiertes .. (%2e%2e) und %00/CR/LF ab.
# (Bash-Variablen können kein rohes NUL-Byte enthalten.)
pfad_sicher_pruefen() {
  local wert="$1" name="$2" getrimmt niedrig normalisiert seg
  getrimmt="${wert#"${wert%%[![:space:]]*}"}"
  getrimmt="${getrimmt%"${getrimmt##*[![:space:]]}"}"
  [[ -n "$getrimmt" ]] || abbruch_konfig "$name darf nicht leer sein"
  niedrig="${wert,,}"
  if [[ "$niedrig" == *'%2e%2e'* || "$niedrig" == *'%00'* || "$wert" == *$'\n'* || "$wert" == *$'\r'* ]]; then
    abbruch_konfig "$name enthält unzulässige Zeichen oder Pfadtraversale"
  fi
  normalisiert="${wert//\\//}"
  local -a teile=()
  IFS='/' read -r -a teile <<< "$normalisiert"
  for seg in "${teile[@]}"; do
    [[ "$seg" != ".." ]] || abbruch_konfig "$name enthält unzulässige Pfadtraversale (..)"
  done
}

# Liest ausschließlich CENTRIC_PFEFFER aus einer Modus-600/400-Env-Datei (ohne `source`).
pfeffer_lesen() {
  local datei="$1" zeile wert gefunden=""
  dateimodus_pruefen "$datei" "Env-Datei"
  while IFS= read -r zeile || [[ -n "$zeile" ]]; do
    zeile="${zeile%$'\r'}"
    case "$zeile" in
      "export CENTRIC_PFEFFER="*) zeile="${zeile#export }" ;;
    esac
    [[ "$zeile" == CENTRIC_PFEFFER=* ]] || continue
    wert="${zeile#CENTRIC_PFEFFER=}"
    if [[ "$wert" =~ $DOPPELT_MUSTER || "$wert" =~ $EINFACH_MUSTER ]]; then
      wert="${BASH_REMATCH[1]}"
    fi
    gefunden="$wert"
  done <"$datei"
  [[ -n "$gefunden" ]] || abbruch_konfig "CENTRIC_PFEFFER fehlt oder ist leer in Env-Datei"
  export CENTRIC_PFEFFER="$gefunden"
}

# Liest ausschließlich bekannte restic-Schlüssel aus einer Modus-600/400-Datei (ohne `source`).
restic_konfig_laden() {
  local datei="$1" zeile schluessel wert nr=0
  dateimodus_pruefen "$datei" "restic-Konfiguration"
  while IFS= read -r zeile || [[ -n "$zeile" ]]; do
    nr=$((nr + 1))
    zeile="${zeile%$'\r'}"
    [[ "$zeile" =~ $LEER_MUSTER ]] && continue
    [[ "$zeile" =~ $ZEILE_MUSTER ]] || abbruch_konfig "Zeile $nr in restic-Konfiguration ist kein SCHLUESSEL=Wert"
    schluessel="${BASH_REMATCH[1]}"
    wert="${BASH_REMATCH[2]}"
    if [[ "$wert" =~ $DOPPELT_MUSTER || "$wert" =~ $EINFACH_MUSTER ]]; then
      wert="${BASH_REMATCH[1]}"
    fi
    case "$schluessel" in
      RESTIC_PASSWORD | RESTIC_PASSWORD_COMMAND)
        abbruch_konfig "Zeile $nr: $schluessel ist nicht erlaubt — nur RESTIC_PASSWORD_FILE" ;;
    esac
    # Fremde Schlüssel aus widerrufbuch.env/env (z. B. CENTRIC_*) überspringen, nie übernehmen.
    [[ "$schluessel" =~ $RESTIC_ERLAUBT ]] || continue
    case "$wert" in \~/*) wert="$HOME/${wert#\~/}" ;; esac
    printf -v "$schluessel" '%s' "$wert"
    if [[ "$schluessel" =~ $RESTIC_EXPORT ]]; then export "${schluessel?}"; fi
  done <"$datei"
  : "${RESTIC_HOST:=centric}"
  : "${RESTIC_BIN:=restic}"
  [[ -n "${RESTIC_REPOSITORY:-}" ]] || abbruch_konfig "RESTIC_REPOSITORY fehlt in restic-Konfiguration"
  [[ -n "${RESTIC_PASSWORD_FILE:-}" ]] || abbruch_konfig "RESTIC_PASSWORD_FILE fehlt in restic-Konfiguration"
  dateimodus_pruefen "$RESTIC_PASSWORD_FILE" "RESTIC_PASSWORD_FILE"
  [[ -s "$RESTIC_PASSWORD_FILE" ]] || abbruch_konfig "RESTIC_PASSWORD_FILE ist leer"
  command -v "$RESTIC_BIN" >/dev/null || abbruch_konfig "restic nicht gefunden ($RESTIC_BIN)"
}

hilfe() {
  cat <<'EOF'
Nutzung:
  regelregister-anker-export.sh [exportieren|pruefen]
    [--zustand PFAD] [--ziel PFAD] [--daten PFAD]
    [--env-datei PFAD] [--restic-konfig PFAD] [--ohne-schluessel]
    [--erlaube-leer] [--json]
EOF
}

BEFEHL="exportieren"
BEFEHL_GESETZT=0
ZUSTAND="${CENTRIC_ZUSTAND_PFAD:-}"
ZIEL="$HOME/sicherung/regelregister-anker"
DATEN=""
ENV_DATEI=""
RESTIC_KONFIG=""
ERLAUBE_LEER=0
OHNE_SCHLUESSEL=0
JSON=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    exportieren | pruefen)
      [[ "$BEFEHL_GESETZT" -eq 0 ]] || abbruch_konfig "Mehrfacher Befehl: $1"
      BEFEHL="$1"
      BEFEHL_GESETZT=1
      shift
      ;;
    --zustand)
      [[ $# -ge 2 ]] || abbruch_konfig "--zustand benötigt einen Pfad"
      ZUSTAND="$2"
      shift 2
      ;;
    --ziel)
      [[ $# -ge 2 ]] || abbruch_konfig "--ziel benötigt einen Pfad"
      ZIEL="$2"
      shift 2
      ;;
    --daten)
      [[ $# -ge 2 ]] || abbruch_konfig "--daten benötigt einen Pfad"
      DATEN="$2"
      shift 2
      ;;
    --env-datei)
      [[ $# -ge 2 ]] || abbruch_konfig "--env-datei benötigt einen Pfad"
      ENV_DATEI="$2"
      shift 2
      ;;
    --restic-konfig)
      [[ $# -ge 2 ]] || abbruch_konfig "--restic-konfig benötigt einen Pfad"
      RESTIC_KONFIG="$2"
      shift 2
      ;;
    --erlaube-leer)
      ERLAUBE_LEER=1
      shift
      ;;
    --ohne-schluessel)
      OHNE_SCHLUESSEL=1
      shift
      ;;
    --json)
      JSON=1
      shift
      ;;
    --hilfe | -h)
      hilfe
      exit 0
      ;;
    *)
      abbruch_konfig "Unbekanntes Argument: $1"
      ;;
  esac
done

command -v node >/dev/null || abbruch_konfig "node nicht gefunden"
command -v flock >/dev/null || abbruch_konfig "flock nicht gefunden"
command -v realpath >/dev/null || abbruch_konfig "realpath nicht gefunden"
[[ -f "$WERKZEUG_JS" ]] || abbruch_konfig "Werkzeug fehlt: $WERKZEUG_JS"

if [[ "$BEFEHL" == "exportieren" ]]; then
  [[ -n "$ZUSTAND" ]] || abbruch_konfig "--zustand (oder CENTRIC_ZUSTAND_PFAD) fehlt"
  [[ "$OHNE_SCHLUESSEL" -eq 0 ]] || abbruch_konfig "--ohne-schluessel ist nur für pruefen zulässig"
fi
if [[ "$BEFEHL" == "pruefen" && -n "$RESTIC_KONFIG" ]]; then
  abbruch_konfig "--restic-konfig ist nur für exportieren zulässig"
fi

# Pfad-, Symlink- und Überlappungsprüfung vor jedem Verzeichnis-Anlegen / Sperrdatei.
pfad_sicher_pruefen "$ZIEL" "--ziel"
ZIEL_OHNE_SLASH="$(pfad_ohne_schraegstrich "$ZIEL")"
[[ ! -L "$ZIEL_OHNE_SLASH" ]] || abbruch_konfig "--ziel darf kein Symlink sein: $ZIEL"
if [[ -n "$ZUSTAND" ]]; then pfad_sicher_pruefen "$ZUSTAND" "--zustand"; fi
if [[ -n "$DATEN" ]]; then pfad_sicher_pruefen "$DATEN" "--daten"; fi
ZIEL_REAL="$(realpath -m -- "$ZIEL_OHNE_SLASH")"
[[ "$ZIEL_REAL" != "/" ]] || abbruch_konfig "--ziel darf nicht / sein"
if [[ -n "$ZUSTAND" ]]; then
  ZUSTAND_REAL="$(realpath -m -- "$ZUSTAND")"
  [[ "$ZUSTAND_REAL" != "/" ]] || abbruch_konfig "--zustand darf nicht / sein"
  if [[ "$ZIEL_REAL" == "$ZUSTAND_REAL" || "$ZIEL_REAL" == "$ZUSTAND_REAL/"* || "$ZUSTAND_REAL" == "$ZIEL_REAL/"* ]]; then
    abbruch_konfig "--ziel darf nicht mit --zustand überlappen"
  fi
fi
if [[ -n "$DATEN" ]]; then
  DATEN_REAL="$(realpath -m -- "$DATEN")"
  [[ "$DATEN_REAL" != "/" ]] || abbruch_konfig "--daten darf nicht / sein"
  if [[ "$ZIEL_REAL" == "$DATEN_REAL" || "$ZIEL_REAL" == "$DATEN_REAL/"* || "$DATEN_REAL" == "$ZIEL_REAL/"* ]]; then
    abbruch_konfig "--ziel darf nicht mit --daten überlappen"
  fi
  if [[ -n "$ZUSTAND" ]]; then
    if [[ "$ZUSTAND_REAL" == "$DATEN_REAL" || "$ZUSTAND_REAL" == "$DATEN_REAL/"* || "$DATEN_REAL" == "$ZUSTAND_REAL/"* ]]; then
      abbruch_konfig "--zustand darf nicht mit --daten überlappen"
    fi
  fi
fi

if [[ -n "$ENV_DATEI" ]]; then
  pfeffer_lesen "$ENV_DATEI"
fi
if [[ -n "$RESTIC_KONFIG" ]]; then
  restic_konfig_laden "$RESTIC_KONFIG"
fi

ARGS=("$BEFEHL" "--ziel" "$ZIEL_OHNE_SLASH")
if [[ -n "$ZUSTAND" ]]; then ARGS+=("--zustand" "$ZUSTAND"); fi
if [[ -n "$DATEN" ]]; then ARGS+=("--daten" "$DATEN"); fi
if [[ "$ERLAUBE_LEER" -eq 1 ]]; then ARGS+=("--erlaube-leer"); fi
if [[ "$OHNE_SCHLUESSEL" -eq 1 ]]; then ARGS+=("--ohne-schluessel"); fi
if [[ "$JSON" -eq 1 ]]; then ARGS+=("--json"); fi

# Sperre erst nach vollständiger Konfigurationsprüfung (nur bei exportieren wird --ziel angelegt).
if [[ "$BEFEHL" == "exportieren" ]]; then
  [[ ! -L "$ZIEL_OHNE_SLASH" ]] || abbruch_konfig "--ziel darf kein Symlink sein: $ZIEL"
  mkdir -p -- "$ZIEL_OHNE_SLASH"
  [[ -d "$ZIEL_OHNE_SLASH" && ! -L "$ZIEL_OHNE_SLASH" && -O "$ZIEL_OHNE_SLASH" ]] || abbruch_konfig "--ziel ist kein eigenes reguläres Verzeichnis: $ZIEL"
  chmod 700 -- "$ZIEL_OHNE_SLASH"
  if [[ -L "$ZIEL_OHNE_SLASH/.export.lock" ]]; then
    abbruch_konfig "Sperrdatei darf kein Symlink sein: $ZIEL_OHNE_SLASH/.export.lock"
  fi
  if [[ -e "$ZIEL_OHNE_SLASH/.export.lock" && ( ! -f "$ZIEL_OHNE_SLASH/.export.lock" || ! -O "$ZIEL_OHNE_SLASH/.export.lock" ) ]]; then
    abbruch_konfig "Sperrdatei ist keine eigene reguläre Datei: $ZIEL_OHNE_SLASH/.export.lock"
  fi
  exec 9>>"$ZIEL_OHNE_SLASH/.export.lock"
  if ! flock -n 9; then
    log_err "Anderer Anker-Export läuft bereits"
    exit "$CODE_GESPERRT"
  fi
fi

AUSGABE=""
RC=0
AUSGABE="$(node "$WERKZEUG_JS" "${ARGS[@]}")" || RC=$?
# Pfeffer wird nur vom Node-Werkzeug benötigt und darf niemals an restic vererbt werden.
unset -v CENTRIC_PFEFFER
printf '%s\n' "$AUSGABE"
if [[ "$RC" -ne 0 ]]; then
  exit "$RC"
fi

# Optionales Backup des Tip-Verlaufs in ein bestehendes restic-Repository (ohne forget/prune).
if [[ "$BEFEHL" == "exportieren" && -n "$RESTIC_KONFIG" ]]; then
  if [[ "$AUSGABE" == *'"status":"kein-anker"'* || "$AUSGABE" == *'(kein-anker)'* ]]; then
    exit 0
  fi
  timeout --kill-after=60 300 "$RESTIC_BIN" backup --json \
    --host "$RESTIC_HOST" --tag "$ANKER_TAG" --retry-lock 5m -- "$ZIEL_REAL" >/dev/null
fi
exit 0
