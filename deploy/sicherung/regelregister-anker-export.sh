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
#      [--env-datei PFAD] [--restic-konfig PFAD] \
#      [--bild IMAGE@sha256:DIGEST] [--sicherung-konfig PFAD] \
#      [--ohne-schluessel] [--erlaube-leer] [--json]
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
readonly BILD_MUSTER='^[A-Za-z0-9][A-Za-z0-9._/:-]*@sha256:[0-9a-f]{64}$'
readonly DOCKER_BIN_MUSTER='^[A-Za-z0-9/._+][A-Za-z0-9/._+-]*$'
readonly SICH_KONFIG_IGNORIEREN='^(CENTRIC_DATEN_PFAD|CENTRIC_SCHREIBHALT_PFAD|CENTRIC_ZUSTAND_PFAD|CENTRIC_ENV_DATEI|RESTIC_REPOSITORY|RESTIC_PASSWORD_FILE|RESTIC_HOST|RESTIC_BIN|RESTIC_CACHE_DIR|RESTIC_COMPRESSION|RESTIC_PACK_SIZE|ALARM_PING_URL|PROBE_PING_URL|LOKAL_BEHALTEN|LOKAL_HOECHSTALTER_TAGE|RUECKWEG_VERZ|RUECKWEG_HOECHSTALTER_TAGE|RUECKWEG_BEHALTEN|LOKAL_ZIEL|STATUS_VERZEICHNIS|PROBE_ARBEITSORDNER|SPERRDATEI|CHECK_ANTEIL|SCHWUND_GRENZE_PROZENT|ZEITGRENZE_RESTIC|ZEITGRENZE_CONTAINER|LOKAL_VERSCHLUESSELN|KOPIEN_SCHLUESSEL|CENTRIC_RESTIC_STAFFEL|RESTIC_AUFBEWAHRUNG|RESTIC_HOECHSTALTER_TAGE|RESTIC_TAEGLICH_TAGE|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|AWS_DEFAULT_REGION|AWS_SESSION_TOKEN|B2_ACCOUNT_ID|B2_ACCOUNT_KEY)$'
readonly CONTAINER_TIMEOUT=120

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

bild_pruefen() {
  local wert="$1" quelle="$2"
  [[ -n "$wert" && "$wert" =~ $BILD_MUSTER ]] ||
    abbruch_konfig "$quelle muss ein per Digest gepinntes Bild sein (IMAGE@sha256:<64 hex>, kein Tag)"
}

docker_bin_pruefen() {
  local wert="$1" rest
  [[ -n "$wert" ]] || abbruch_konfig "DOCKER_BIN darf nicht leer sein"
  if [[ "$wert" == \~/* ]]; then
    rest="${wert#\~/}"
    [[ -n "$rest" && "$rest" =~ $DOCKER_BIN_MUSTER ]] ||
      abbruch_konfig "DOCKER_BIN enthält unzulässige Zeichen"
    wert="$HOME/$rest"
  else
    [[ "$wert" =~ $DOCKER_BIN_MUSTER ]] ||
      abbruch_konfig "DOCKER_BIN enthält unzulässige Zeichen"
  fi
  pfad_sicher_pruefen "$wert" "DOCKER_BIN"
  DOCKER_BIN="$wert"
}

# Liest ausschließlich CENTRIC_PROD_IMAGE und DOCKER_BIN aus einer Modus-600/400-Datei (ohne `source`).
# Andere bekannte Sicherungs-Schlüssel (gemeinsam.sh) werden ignoriert; unbekannte/gefährliche Schlüssel werden abgewiesen.
sicherung_konfig_laden() {
  local datei="$1" zeile schluessel wert nr=0
  dateimodus_pruefen "$datei" "Sicherungs-Konfiguration"
  while IFS= read -r zeile || [[ -n "$zeile" ]]; do
    nr=$((nr + 1))
    zeile="${zeile%$'\r'}"
    [[ "$zeile" =~ $LEER_MUSTER ]] && continue
    [[ "$zeile" =~ $ZEILE_MUSTER ]] || abbruch_konfig "Zeile $nr in Sicherungs-Konfiguration ist kein SCHLUESSEL=Wert"
    schluessel="${BASH_REMATCH[1]}"
    wert="${BASH_REMATCH[2]}"
    if [[ "$wert" =~ $DOPPELT_MUSTER || "$wert" =~ $EINFACH_MUSTER ]]; then
      wert="${BASH_REMATCH[1]}"
    fi
    case "$schluessel" in
      RESTIC_PASSWORD | RESTIC_PASSWORD_COMMAND)
        abbruch_konfig "Zeile $nr: $schluessel ist nicht erlaubt — nur RESTIC_PASSWORD_FILE" ;;
      CENTRIC_PROD_IMAGE)
        bild_pruefen "$wert" "CENTRIC_PROD_IMAGE"
        KONFIG_BILD="$wert"
        ;;
      DOCKER_BIN)
        docker_bin_pruefen "$wert"
        ;;
      *)
        [[ "$schluessel" =~ $SICH_KONFIG_IGNORIEREN ]] ||
          abbruch_konfig "Zeile $nr: unbekannter Schlüssel $schluessel in Sicherungs-Konfiguration"
        ;;
    esac
  done <"$datei"
}

pfad_ohne_symlink_vorab_pruefen() {
  local pfad="$1" name="$2" m s
  [[ ! -L "$pfad" ]] || abbruch_konfig "$name darf kein Symlink sein: $pfad"
  m="$(realpath -m -- "$pfad")"
  s="$(realpath -s -- "$pfad")"
  [[ -n "$m" && -n "$s" && "$m" == "$s" && "$m" != "/" ]] ||
    abbruch_konfig "$name enthält einen Symlink-Bestandteil oder ist /: $pfad"
  [[ "$m" != *:* ]] || abbruch_konfig "$name darf im Container-Modus keinen Doppelpunkt enthalten"
}

verzeichnis_echt_ohne_symlink() {
  local pfad="$1" name="$2" e s
  [[ -d "$pfad" && ! -L "$pfad" ]] || abbruch_konfig "$name fehlt oder ist kein reguläres Verzeichnis: $pfad"
  e="$(realpath -e -- "$pfad")"
  s="$(realpath -s -- "$pfad")"
  [[ -n "$e" && -n "$s" && "$e" == "$s" && "$e" != "/" ]] ||
    abbruch_konfig "$name enthält einen Symlink-Bestandteil oder ist /: $pfad"
  [[ "$e" != *:* ]] || abbruch_konfig "$name darf im Container-Modus keinen Doppelpunkt enthalten"
  printf '%s' "$e"
}

hilfe() {
  cat <<'EOF'
Nutzung:
  regelregister-anker-export.sh [exportieren|pruefen]
    [--zustand PFAD] [--ziel PFAD] [--daten PFAD]
    [--env-datei PFAD] [--restic-konfig PFAD]
    [--bild IMAGE@sha256:DIGEST] [--sicherung-konfig PFAD]
    [--ohne-schluessel] [--erlaube-leer] [--json]

Hinweise:
  Ohne --bild/--sicherung-konfig läuft das Skript im Repo-Checkout mit Host-node.
  Ohne Host-node/Checkout (oder mit --bild/--sicherung-konfig) läuft es im
  gehärteten Container (--bild überschreibt CENTRIC_PROD_IMAGE aus --sicherung-konfig).
EOF
}

BEFEHL="exportieren"
BEFEHL_GESETZT=0
ZUSTAND="${CENTRIC_ZUSTAND_PFAD:-}"
ZIEL="$HOME/sicherung/regelregister-anker"
DATEN=""
ENV_DATEI=""
RESTIC_KONFIG=""
BILD_CLI=""
BILD_GESETZT=0
KONFIG_BILD=""
SICH_KONFIG=""
SICH_KONFIG_GESETZT=0
DOCKER_BIN="docker"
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
    --bild)
      [[ $# -ge 2 ]] || abbruch_konfig "--bild benötigt eine Bildreferenz (IMAGE@sha256:<64 hex>)"
      BILD_CLI="$2"
      BILD_GESETZT=1
      shift 2
      ;;
    --sicherung-konfig)
      [[ $# -ge 2 ]] || abbruch_konfig "--sicherung-konfig benötigt einen Pfad"
      SICH_KONFIG="$2"
      SICH_KONFIG_GESETZT=1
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

command -v flock >/dev/null || abbruch_konfig "flock nicht gefunden"
command -v realpath >/dev/null || abbruch_konfig "realpath nicht gefunden"

if [[ "$BILD_GESETZT" -eq 1 ]]; then
  bild_pruefen "$BILD_CLI" "--bild"
fi
if [[ "$SICH_KONFIG_GESETZT" -eq 1 ]]; then
  pfad_sicher_pruefen "$SICH_KONFIG" "--sicherung-konfig"
  sicherung_konfig_laden "$SICH_KONFIG"
fi

MODUS_CONTAINER=0
BILD=""
DOCKER_BIN_PFAD=""
if [[ "$BILD_GESETZT" -eq 1 || "$SICH_KONFIG_GESETZT" -eq 1 ]]; then
  MODUS_CONTAINER=1
elif [[ ! -f "$WERKZEUG_JS" ]] || ! command -v node >/dev/null 2>&1; then
  MODUS_CONTAINER=1
fi

if [[ "$MODUS_CONTAINER" -eq 1 ]]; then
  # --bild überschreibt CENTRIC_PROD_IMAGE aus --sicherung-konfig.
  if [[ "$BILD_GESETZT" -eq 1 ]]; then
    BILD="$BILD_CLI"
  else
    BILD="$KONFIG_BILD"
  fi
  [[ -n "$BILD" ]] || abbruch_konfig "Container-Modus erfordert --bild oder --sicherung-konfig mit CENTRIC_PROD_IMAGE"
  bild_pruefen "$BILD" "CENTRIC_PROD_IMAGE"
  command -v timeout >/dev/null || abbruch_konfig "timeout nicht gefunden"
  DOCKER_BIN_PFAD="$(type -P "$DOCKER_BIN" || true)"
  [[ -n "$DOCKER_BIN_PFAD" && -f "$DOCKER_BIN_PFAD" && -x "$DOCKER_BIN_PFAD" ]] || abbruch_konfig "docker nicht gefunden oder nicht ausführbar ($DOCKER_BIN)"
fi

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
ZUSTAND_OHNE_SLASH=""
if [[ -n "$ZUSTAND" ]]; then
  pfad_sicher_pruefen "$ZUSTAND" "--zustand"
  ZUSTAND_OHNE_SLASH="$(pfad_ohne_schraegstrich "$ZUSTAND")"
  [[ ! -L "$ZUSTAND_OHNE_SLASH" ]] || abbruch_konfig "--zustand darf kein Symlink sein: $ZUSTAND"
fi
DATEN_OHNE_SLASH=""
if [[ -n "$DATEN" ]]; then
  pfad_sicher_pruefen "$DATEN" "--daten"
  DATEN_OHNE_SLASH="$(pfad_ohne_schraegstrich "$DATEN")"
  [[ ! -L "$DATEN_OHNE_SLASH" ]] || abbruch_konfig "--daten darf kein Symlink sein: $DATEN"
fi
ZIEL_REAL="$(realpath -m -- "$ZIEL_OHNE_SLASH")"
[[ "$ZIEL_REAL" != "/" ]] || abbruch_konfig "--ziel darf nicht / sein"
ZUSTAND_REAL=""
if [[ -n "$ZUSTAND" ]]; then
  ZUSTAND_REAL="$(realpath -m -- "$ZUSTAND_OHNE_SLASH")"
  [[ "$ZUSTAND_REAL" != "/" ]] || abbruch_konfig "--zustand darf nicht / sein"
  if [[ "$ZIEL_REAL" == "$ZUSTAND_REAL" || "$ZIEL_REAL" == "$ZUSTAND_REAL/"* || "$ZUSTAND_REAL" == "$ZIEL_REAL/"* ]]; then
    abbruch_konfig "--ziel darf nicht mit --zustand überlappen"
  fi
fi
DATEN_REAL=""
if [[ -n "$DATEN" ]]; then
  DATEN_REAL="$(realpath -m -- "$DATEN_OHNE_SLASH")"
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

# Im Container-Modus vor jedem mkdir/Bind-Mount sämtliche Symlink-Bestandteile abweisen.
ZIEL_MOUNT=0
if [[ "$MODUS_CONTAINER" -eq 1 ]]; then
  pfad_ohne_symlink_vorab_pruefen "$ZIEL_OHNE_SLASH" "--ziel"
  if [[ -n "$ZUSTAND" ]]; then
    ZUSTAND_REAL="$(verzeichnis_echt_ohne_symlink "$ZUSTAND_OHNE_SLASH" "--zustand")"
  fi
  if [[ -n "$DATEN" ]]; then
    DATEN_REAL="$(verzeichnis_echt_ohne_symlink "$DATEN_OHNE_SLASH" "--daten")"
  fi
  if [[ "$BEFEHL" == "pruefen" ]]; then
    if [[ -e "$ZIEL_OHNE_SLASH" ]]; then
      ZIEL_REAL="$(verzeichnis_echt_ohne_symlink "$ZIEL_OHNE_SLASH" "--ziel")"
      ZIEL_MOUNT=1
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
  if [[ "$MODUS_CONTAINER" -eq 1 ]]; then
    ZIEL_REAL="$(verzeichnis_echt_ohne_symlink "$ZIEL_OHNE_SLASH" "--ziel")"
    ZIEL_MOUNT=1
  fi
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
if [[ "$MODUS_CONTAINER" -eq 0 ]]; then
  AUSGABE="$(node "$WERKZEUG_JS" "${ARGS[@]}")" || RC=$?
  # Pfeffer wird nur vom Node-Werkzeug benötigt und darf niemals an restic vererbt werden.
  unset -v CENTRIC_PFEFFER
else
  CONTAINER_ARGS=("$BEFEHL" "--ziel" "/anker-ziel")
  if [[ -n "$ZUSTAND" ]]; then CONTAINER_ARGS+=("--zustand" "/anker-zustand"); fi
  if [[ -n "$DATEN" ]]; then CONTAINER_ARGS+=("--daten" "/anker-daten"); fi
  if [[ "$ERLAUBE_LEER" -eq 1 ]]; then CONTAINER_ARGS+=("--erlaube-leer"); fi
  if [[ "$OHNE_SCHLUESSEL" -eq 1 ]]; then CONTAINER_ARGS+=("--ohne-schluessel"); fi
  if [[ "$JSON" -eq 1 ]]; then CONTAINER_ARGS+=("--json"); fi

  _rand="$(od -An -tx1 -N6 /dev/urandom 2>/dev/null | tr -d ' \n' || true)"
  CONTAINER_NAME="centric-anker-$$-${_rand:-$RANDOM-$RANDOM}"
  DOCKER_ARGS=(
    run --rm
    --network none
    --read-only
    --cap-drop ALL
    --security-opt no-new-privileges:true
    --pids-limit 128
    --memory 256m
    --user "$(id -u):$(id -g)"
    --name "$CONTAINER_NAME"
  )
  if [[ "$ZIEL_MOUNT" -eq 1 ]]; then
    if [[ "$BEFEHL" == "exportieren" ]]; then
      DOCKER_ARGS+=(-v "$ZIEL_REAL:/anker-ziel:rw")
    else
      DOCKER_ARGS+=(-v "$ZIEL_REAL:/anker-ziel:ro")
    fi
  fi
  if [[ -n "$ZUSTAND" ]]; then
    DOCKER_ARGS+=(-v "$ZUSTAND_REAL:/anker-zustand:ro")
  fi
  if [[ -n "$DATEN" ]]; then
    DOCKER_ARGS+=(-v "$DATEN_REAL:/anker-daten:ro")
  fi
  if [[ "$OHNE_SCHLUESSEL" -eq 0 && -n "${CENTRIC_PFEFFER:-}" ]]; then
    DOCKER_ARGS+=(-e CENTRIC_PFEFFER)
  fi
  DOCKER_ARGS+=(--entrypoint node "$BILD" /app/werkzeug/regelregister-anker.mjs "${CONTAINER_ARGS[@]}")

  AUSGABE="$(timeout --kill-after=30 "$CONTAINER_TIMEOUT" "$DOCKER_BIN_PFAD" "${DOCKER_ARGS[@]}")" || RC=$?
  # Pfeffer wird nur vom Node-Werkzeug benötigt und darf niemals an restic oder Folgebefehle vererbt werden.
  unset -v CENTRIC_PFEFFER
  if [[ "$RC" -eq 124 || "$RC" -eq 137 ]]; then
    log_err "ZEITÜBERSCHREITUNG: Container $CONTAINER_NAME nach ${CONTAINER_TIMEOUT}s abgebrochen"
    "$DOCKER_BIN_PFAD" rm -fv "$CONTAINER_NAME" >/dev/null 2>&1 || true
  fi
fi
if [[ -n "$AUSGABE" ]]; then
  printf '%s\n' "$AUSGABE"
fi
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
