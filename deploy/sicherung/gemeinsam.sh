# shellcheck shell=bash
# =====================================================================
#  Gemeinsame Teile von sicherung-ausser-haus.sh,
#  wiederherstellung-probe.sh und widerrufbuch-sicherung.sh (BE-3)
#  — wird nur eingebunden, nie ausgeführt.
#
#  Konfiguration kommt ausschließlich aus einer Env-Datei (Modus 600).
#  Sie wird NICHT mit `source` ausgeführt, sondern Zeile für Zeile als
#  SCHLUESSEL=Wert gelesen; nur bekannte Schlüssel sind erlaubt.
#  Siehe docs/BETRIEB-SICHERUNG.md.
# =====================================================================

# Die folgenden Werte nutzen die einbindenden Skripte.
# shellcheck disable=SC2034
SICHERUNG_VERZ="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SICHERUNG_VERZ
# shellcheck disable=SC2034
readonly HILFEN_VERZ="$SICHERUNG_VERZ/hilfen"

# Exit-Codes: 0 gut, 1 Fehler, 75 läuft schon (Sperre), 78 Konfiguration.
# shellcheck disable=SC2034
readonly CODE_GESPERRT=75
readonly CODE_KONFIG=78

# Restic soll Zugangsdaten, Repository und Cache nur aus der Konfigurationsdatei lesen — nichts Geerbtes.
unset -v RESTIC_PASSWORD RESTIC_PASSWORD_COMMAND RESTIC_PASSWORD_FILE RESTIC_REPOSITORY RESTIC_REPOSITORY_FILE RESTIC_CACHE_DIR
while IFS= read -r _geerbt; do
  case "$_geerbt" in
    AWS_* | B2_* | RESTIC_FROM_*) unset -v -- "$_geerbt" ;;
  esac
done < <(compgen -e)
unset -v _geerbt

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }

abbruch_konfig() {
  log "KONFIGURATION: $*" >&2
  exit "$CODE_KONFIG"
}

# Datei muss existieren, dem ausführenden Benutzer gehören und Modus 600
# (oder 400) haben.
dateimodus_pruefen() {
  local datei="$1" was="$2" modus
  [[ -f "$datei" ]] || abbruch_konfig "$was fehlt: $datei"
  [[ -O "$datei" ]] || abbruch_konfig "$was gehört nicht dem ausführenden Benutzer: $datei"
  modus="$(stat -c '%a' "$datei")"
  case "$modus" in
    600 | 400) ;;
    *) abbruch_konfig "$was hat Modus $modus, verlangt ist 600 (chmod 600 '$datei')" ;;
  esac
}

# Erlaubte Schlüssel. Zugangsdaten für S3-kompatible Ziele (AWS_*) und
# Backblaze (B2_*) gehen nur an restic, über die Umgebung, nie als Argument.
# CENTRIC_ZUSTAND_PFAD lesen widerrufbuch-sicherung.sh, widerrufbuch-probe.sh (BE-3) und sicherung-ausser-haus.sh (Statusprojektion).
readonly KONFIG_ERLAUBT='^(CENTRIC_PROD_IMAGE|CENTRIC_DATEN_PFAD|CENTRIC_SCHREIBHALT_PFAD|CENTRIC_ZUSTAND_PFAD|CENTRIC_ENV_DATEI|RESTIC_REPOSITORY|RESTIC_PASSWORD_FILE|RESTIC_HOST|RESTIC_BIN|RESTIC_CACHE_DIR|RESTIC_COMPRESSION|RESTIC_PACK_SIZE|DOCKER_BIN|ALARM_PING_URL|PROBE_PING_URL|LOKAL_BEHALTEN|LOKAL_HOECHSTALTER_TAGE|RUECKWEG_VERZ|RUECKWEG_HOECHSTALTER_TAGE|RUECKWEG_BEHALTEN|LOKAL_ZIEL|STATUS_VERZEICHNIS|PROBE_ARBEITSORDNER|SPERRDATEI|CHECK_ANTEIL|SCHWUND_GRENZE_PROZENT|ZEITGRENZE_RESTIC|ZEITGRENZE_CONTAINER|LOKAL_VERSCHLUESSELN|KOPIEN_SCHLUESSEL|CENTRIC_RESTIC_STAFFEL|RESTIC_AUFBEWAHRUNG|RESTIC_HOECHSTALTER_TAGE|RESTIC_TAEGLICH_TAGE|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|AWS_DEFAULT_REGION|AWS_SESSION_TOKEN|B2_ACCOUNT_ID|B2_ACCOUNT_KEY)$'
# Nur diese gehen in die Umgebung (für restic); alles andere bleibt
# Shell-Variable — insbesondere die Ping-URLs.
readonly EXPORT_MUSTER='^(RESTIC_REPOSITORY|RESTIC_PASSWORD_FILE|RESTIC_CACHE_DIR|RESTIC_COMPRESSION|RESTIC_PACK_SIZE|AWS_[A-Z_]+|B2_[A-Z_]+)$'
# Ping-URL: http(s), nur unkritische Zeichen (kein ", \, Leerraum, ').
readonly PING_MUSTER='^https?://[A-Za-z0-9._~:/?#@!$&()*+,;=%-]+$'
readonly ZEILE_MUSTER='^([A-Z][A-Z0-9_]*)=(.*)$'
readonly LEER_MUSTER='^[[:space:]]*(#.*)?$'
readonly DOPPELT_MUSTER='^"(.*)"$'
readonly EINFACH_MUSTER="^'(.*)'\$"

konfig_laden() {
  local datei="$1" zeile schluessel wert nr=0
  local staffel_gelesen=nein
  dateimodus_pruefen "$datei" "Konfigurationsdatei"
  while IFS= read -r zeile || [[ -n "$zeile" ]]; do
    nr=$((nr + 1))
    zeile="${zeile%$'\r'}"
    [[ "$zeile" =~ $LEER_MUSTER ]] && continue
    [[ "$zeile" =~ $ZEILE_MUSTER ]] || abbruch_konfig "Zeile $nr in $datei ist kein SCHLUESSEL=Wert"
    schluessel="${BASH_REMATCH[1]}"
    wert="${BASH_REMATCH[2]}"
    if [[ "$wert" =~ $DOPPELT_MUSTER || "$wert" =~ $EINFACH_MUSTER ]]; then
      wert="${BASH_REMATCH[1]}"
    fi
    case "$schluessel" in
      CENTRIC_RESTIC_STAFFEL)
        [[ "$staffel_gelesen" == nein ]] || abbruch_konfig "Zeile $nr: doppelte Sicherungsstaffel"
        [[ -z "$wert" || "$wert" == variante1 ]] || abbruch_konfig "Zeile $nr: unbekannte Sicherungsstaffel"
        [[ -z "${CENTRIC_RESTIC_STAFFEL:-}" || "$CENTRIC_RESTIC_STAFFEL" == "$wert" ]] ||
          abbruch_konfig "Zeile $nr: widersprüchliche Sicherungsstaffel"
        staffel_gelesen=ja ;;
      RESTIC_PASSWORD | RESTIC_PASSWORD_COMMAND)
        abbruch_konfig "Zeile $nr: $schluessel ist nicht erlaubt — das Passwort gehört in eine eigene Datei (RESTIC_PASSWORD_FILE)" ;;
    esac
    [[ "$schluessel" =~ $KONFIG_ERLAUBT ]] || abbruch_konfig "Zeile $nr: unbekannter Schlüssel $schluessel"
    # ~/ am Anfang wie in der Shell auflösen
    case "$wert" in \~/*) wert="$HOME/${wert#\~/}" ;; esac
    printf -v "$schluessel" '%s' "$wert"
    if [[ "$schluessel" =~ $EXPORT_MUSTER ]]; then export "${schluessel?}"; fi
  done <"$datei"

  : "${LOKAL_BEHALTEN:=2}"
  : "${STATUS_VERZEICHNIS:=$HOME/sicherung}"
  : "${LOKAL_ZIEL:=$STATUS_VERZEICHNIS/lokal}"
  : "${PROBE_ARBEITSORDNER:=$STATUS_VERZEICHNIS/probe}"
  : "${SPERRDATEI:=$STATUS_VERZEICHNIS/lauf.lock}"
  : "${RESTIC_HOST:=centric}"
  : "${RESTIC_BIN:=restic}"
  : "${DOCKER_BIN:=docker}"
  : "${CHECK_ANTEIL:=5%}"
  : "${SCHWUND_GRENZE_PROZENT:=20}"
  : "${ZEITGRENZE_RESTIC:=7200}"
  : "${ZEITGRENZE_CONTAINER:=900}"
  : "${ALARM_PING_URL:=}"
  : "${PROBE_PING_URL:=$ALARM_PING_URL}"
  # S-6: lokale Kopie nach dem restic-Lauf verschlüsseln (kopien-verschluesseln.sh); Vorgabe nein = bisheriges Verhalten.
  : "${LOKAL_VERSCHLUESSELN:=nein}"
  : "${KOPIEN_SCHLUESSEL:=$HOME/.config/centric-sicherung/kopien.schluessel}"
  # S-2: Aufbewahrung im Repository. ist = heutige Regel (7 täglich, 4 wöchentlich, 12 monatlich, bis ~12 Monate);
  # hoechstalter = Höchstalter statt Anzahl (Umstellung erst nach Freigabe der Löschvorschau, restic-loeschvorschau.sh).
  : "${RESTIC_AUFBEWAHRUNG:=ist}"
  : "${RESTIC_HOECHSTALTER_TAGE:=60}"
  : "${RESTIC_TAEGLICH_TAGE:=14}"
  export RESTIC_REPOSITORY RESTIC_PASSWORD_FILE
}

readonly BILD_MUSTER='^([a-z0-9][a-z0-9._/:-]*@)?sha256:[0-9a-f]{64}$'

konfig_pruefen() {
  local v
  for v in CENTRIC_PROD_IMAGE CENTRIC_DATEN_PFAD CENTRIC_ENV_DATEI RESTIC_REPOSITORY RESTIC_PASSWORD_FILE; do
    [[ -n "${!v:-}" ]] || abbruch_konfig "$v fehlt"
  done
  [[ "$CENTRIC_PROD_IMAGE" =~ $BILD_MUSTER ]] ||
    abbruch_konfig "CENTRIC_PROD_IMAGE muss per Digest angegeben sein (…@sha256:<64 hex>), kein Tag"
  [[ -d "$CENTRIC_DATEN_PFAD" ]] || abbruch_konfig "CENTRIC_DATEN_PFAD ist kein Verzeichnis: $CENTRIC_DATEN_PFAD"
  dateimodus_pruefen "$CENTRIC_ENV_DATEI" "CENTRIC_ENV_DATEI"
  dateimodus_pruefen "$RESTIC_PASSWORD_FILE" "RESTIC_PASSWORD_FILE"
  [[ -s "$RESTIC_PASSWORD_FILE" ]] || abbruch_konfig "RESTIC_PASSWORD_FILE ist leer"
  [[ "$LOKAL_BEHALTEN" =~ ^[1-9][0-9]*$ ]] || abbruch_konfig "LOKAL_BEHALTEN muss eine Zahl ≥ 1 sein"
  # W13 K-2: hartes Höchstalter der lokalen Kopien (leer = aus, nur LOKAL_BEHALTEN).
  [[ -z "${LOKAL_HOECHSTALTER_TAGE:-}" || "$LOKAL_HOECHSTALTER_TAGE" =~ ^[1-9][0-9]{0,2}$ ]] ||
    abbruch_konfig "LOKAL_HOECHSTALTER_TAGE muss leer oder eine Zahl von 1 bis 999 sein"
  # W13 D-1: verschlüsselte Rückwegkopien (*.vor-*.tar.gpg) im Anwendungsverzeichnis täglich nach hartem Alter (leer = aus).
  if [[ -n "${RUECKWEG_HOECHSTALTER_TAGE:-}" ]]; then
    [[ "$RUECKWEG_HOECHSTALTER_TAGE" =~ ^[1-9][0-9]{0,2}$ ]] ||
      abbruch_konfig "RUECKWEG_HOECHSTALTER_TAGE muss leer oder eine Zahl von 1 bis 999 sein"
    [[ -n "${RUECKWEG_VERZ:-}" && -d "$RUECKWEG_VERZ" ]] ||
      abbruch_konfig "RUECKWEG_HOECHSTALTER_TAGE gesetzt, aber RUECKWEG_VERZ ist kein Verzeichnis: ${RUECKWEG_VERZ:-leer}"
    [[ "${RUECKWEG_BEHALTEN:-3}" =~ ^[1-9][0-9]*$ ]] || abbruch_konfig "RUECKWEG_BEHALTEN muss eine Zahl ≥ 1 sein"
  fi
  case "$LOKAL_VERSCHLUESSELN" in
    nein) ;;
    ja)
      dateimodus_pruefen "$KOPIEN_SCHLUESSEL" "KOPIEN_SCHLUESSEL"
      command -v gpg >/dev/null || abbruch_konfig "gpg nicht gefunden (LOKAL_VERSCHLUESSELN=ja)" ;;
    *) abbruch_konfig "LOKAL_VERSCHLUESSELN muss ja oder nein sein" ;;
  esac
  [[ "$CHECK_ANTEIL" =~ ^[0-9]+(\.[0-9]+)?%$ ]] || abbruch_konfig "CHECK_ANTEIL muss ein Prozentwert sein (z. B. 5%)"
  [[ "$SCHWUND_GRENZE_PROZENT" =~ ^[0-9]+$ && "$SCHWUND_GRENZE_PROZENT" -le 100 ]] ||
    abbruch_konfig "SCHWUND_GRENZE_PROZENT muss 0–100 sein (100 = Prüfung aus)"
  [[ "$ZEITGRENZE_RESTIC" =~ ^[1-9][0-9]*$ && "$ZEITGRENZE_CONTAINER" =~ ^[1-9][0-9]*$ ]] ||
    abbruch_konfig "ZEITGRENZE_RESTIC / ZEITGRENZE_CONTAINER müssen Sekunden ≥ 1 sein"
  local u
  for u in "$ALARM_PING_URL" "$PROBE_PING_URL"; do
    [[ -z "$u" || "$u" =~ $PING_MUSTER ]] ||
      abbruch_konfig "Ping-URL ungültig (nur http/https und Zeichen A-Z a-z 0-9 . _ ~ : / ? # @ ! \$ & ( ) * + , ; = % -)"
  done
  command -v "$RESTIC_BIN" >/dev/null || abbruch_konfig "restic nicht gefunden ($RESTIC_BIN)"
  command -v "$DOCKER_BIN" >/dev/null || abbruch_konfig "docker nicht gefunden ($DOCKER_BIN)"
  local w
  for w in flock curl timeout realpath; do
    command -v "$w" >/dev/null || abbruch_konfig "$w nicht gefunden"
  done
  # Erst prüfen, dann anlegen: kein Arbeitsordner innerhalb der Daten.
  local daten ziel
  daten="$(realpath -e "$CENTRIC_DATEN_PFAD")"
  for ziel in "$STATUS_VERZEICHNIS" "$LOKAL_ZIEL" "$PROBE_ARBEITSORDNER" "$(dirname "$SPERRDATEI")"; do
    ziel="$(realpath -m "$ziel")"
    [[ "$ziel" != "$daten" && "$ziel" != "$daten/"* ]] ||
      abbruch_konfig "$ziel liegt in CENTRIC_DATEN_PFAD oder ist es — die Sicherung würde sich selbst sichern"
  done
  mkdir -p "$STATUS_VERZEICHNIS" "$LOKAL_ZIEL" "$PROBE_ARBEITSORDNER" "$STATUS_VERZEICHNIS/log"
  chmod 700 "$STATUS_VERZEICHNIS" "$LOKAL_ZIEL" "$PROBE_ARBEITSORDNER" "$STATUS_VERZEICHNIS/log"
}

# S-2: Optionen für `restic forget` aus RESTIC_AUFBEWAHRUNG / CENTRIC_RESTIC_STAFFEL → AUFBEWAHRUNG_OPTS (global; nicht in einer Subshell rufen).
#   ist          --keep-daily 7 --keep-weekly 4 --keep-monthly 12
#   hoechstalter --keep-within-daily <RESTIC_TAEGLICH_TAGE>d --keep-within-weekly <RESTIC_HOECHSTALTER_TAGE>d
#   variante1    --keep-daily 14 --keep-within-weekly 18d (Opt-in via CENTRIC_RESTIC_STAFFEL=variante1 oder --explizit in der Vorschau)
# keep-within zählt vom JÜNGSTEN Snapshot aus, nicht von heute: Bleiben die Sicherungen aus, fällt kein Punkt weg.
# Gesamthöchstalter (docs/BETRIEB-SICHERUNG-KONZEPT.md): RESTIC_HOECHSTALTER_TAGE + Höchstalter der In-App-Sicherungen
# in der Ablage + Aufbewahrung alter Objektversionen im Speicher (Versionierung) ≤ 60 Tage.
AUFBEWAHRUNG_OPTS=()
aufbewahrung_optionen() {
  local explizit=nein staffel="${CENTRIC_RESTIC_STAFFEL:-}"
  if [[ $# -eq 1 && "$1" == "--explizit" ]]; then
    explizit=ja
  elif [[ $# -ne 0 ]]; then
    abbruch_konfig "Ungültiges Argument für aufbewahrung_optionen: $1"
  fi
  if [[ "$explizit" == nein && -n "$staffel" ]]; then
    case "$staffel" in
      variante1)
        [[ "$RESTIC_AUFBEWAHRUNG" == ist ]] ||
          abbruch_konfig "Nur eine Aufbewahrungsregel wählen (S-2)"
        AUFBEWAHRUNG_OPTS=(--keep-daily 14 --keep-within-weekly 18d)
        return 0 ;;
      *) abbruch_konfig "CENTRIC_RESTIC_STAFFEL muss leer oder variante1 sein (erhalten: $staffel)" ;;
    esac
  fi
  case "$RESTIC_AUFBEWAHRUNG" in
    ist) AUFBEWAHRUNG_OPTS=(--keep-daily 7 --keep-weekly 4 --keep-monthly 12) ;;
    hoechstalter)
      # Höchstens drei Ziffern (W13 L-1): längere Zahlen liefen in der Bash-Arithmetik über (2^64+1 → 1).
      [[ "$RESTIC_HOECHSTALTER_TAGE" =~ ^[1-9][0-9]{0,2}$ && "$RESTIC_HOECHSTALTER_TAGE" -le 400 ]] ||
        abbruch_konfig "RESTIC_HOECHSTALTER_TAGE muss 1–400 (Tage, ohne Einheit) sein"
      [[ "$RESTIC_TAEGLICH_TAGE" =~ ^[1-9][0-9]{0,2}$ && "$RESTIC_TAEGLICH_TAGE" -le "$RESTIC_HOECHSTALTER_TAGE" ]] ||
        abbruch_konfig "RESTIC_TAEGLICH_TAGE muss 1 bis RESTIC_HOECHSTALTER_TAGE sein"
      AUFBEWAHRUNG_OPTS=(--keep-within-daily "${RESTIC_TAEGLICH_TAGE}d" --keep-within-weekly "${RESTIC_HOECHSTALTER_TAGE}d") ;;
    variante1)
      [[ "$explizit" == ja ]] ||
        abbruch_konfig "RESTIC_AUFBEWAHRUNG muss ist oder hoechstalter sein (Variante 1 via CENTRIC_RESTIC_STAFFEL=variante1)"
      AUFBEWAHRUNG_OPTS=(--keep-daily 14 --keep-within-weekly 18d) ;;
    *)
      if [[ "$explizit" == ja ]]; then
        abbruch_konfig "--regel muss ist, hoechstalter oder variante1 sein"
      fi
      abbruch_konfig "RESTIC_AUFBEWAHRUNG muss ist oder hoechstalter sein" ;;
  esac
}

# Gefilterte Env-Datei für die Container: nur CENTRIC_PFEFFER, Anführungs-
# zeichen wie bei `docker compose` (env_file) entfernt — `docker run
# --env-file` entfernt sie nicht, sonst bekäme der Container einen anderen
# Pfeffer als der Dienst. Modus 600, im EXIT-Trap gelöscht (pfeffer_env_weg).
PFEFFER_ENV=""
pfeffer_env_anlegen() {
  local zeile wert
  zeile="$(grep -E '^[[:space:]]*(export[[:space:]]+)?CENTRIC_PFEFFER=' "$CENTRIC_ENV_DATEI" | tail -n1 || true)"
  wert="${zeile#*=}"
  wert="${wert%$'\r'}"
  if [[ "$wert" =~ $DOPPELT_MUSTER || "$wert" =~ $EINFACH_MUSTER ]]; then wert="${BASH_REMATCH[1]}"; fi
  [[ -n "$wert" ]] || { log "CENTRIC_PFEFFER fehlt in CENTRIC_ENV_DATEI — ohne Pfeffer ist keine Sicherung verwendbar"; return 1; }
  PFEFFER_ENV="$(mktemp "$STATUS_VERZEICHNIS/.pfeffer-XXXXXX")"
  chmod 600 "$PFEFFER_ENV"
  printf 'CENTRIC_PFEFFER=%s\n' "$wert" >"$PFEFFER_ENV"
}
pfeffer_env_weg() {
  if [[ -n "$PFEFFER_ENV" ]]; then rm -f -- "$PFEFFER_ENV"; fi
  PFEFFER_ENV=""
}

# restic mit Zeitgrenze. Exit 124 = Zeitüberschreitung (wird gemeldet).
restic_lauf() {
  local rc=0
  timeout --kill-after=60 "$ZEITGRENZE_RESTIC" "$RESTIC_BIN" "$@" || rc=$?
  if [[ $rc -eq 124 || $rc -eq 137 ]]; then
    log "ZEITÜBERSCHREITUNG: restic $1 nach $ZEITGRENZE_RESTIC s abgebrochen" >&2
  fi
  return "$rc"
}

# --retry-lock: wartet begrenzt auf eine fremde Sperre im Repository, statt
# sofort zu scheitern (restic >= 0.16.0); deutlich unter ZEITGRENZE_RESTIC.
# Genutzt von widerrufbuch-sicherung.sh und widerrufbuch-probe.sh (BE-3).
# shellcheck disable=SC2034
readonly RESTIC_MINDESTVERSION=0.16.0
# shellcheck disable=SC2034
readonly RETRY_LOCK=(--retry-lock 5m)

# restic-Version >= RESTIC_MINDESTVERSION (sonst kennt restic --retry-lock nicht).
restic_version_pruefen() {
  local zeile ist i
  local -a soll=() hat=()
  zeile="$(restic_lauf version 2>/dev/null | head -n1 || true)"
  [[ "$zeile" =~ ^restic[[:space:]]+v?([0-9]+)\.([0-9]+)\.([0-9]+) ]] ||
    abbruch_konfig "restic-Version nicht erkennbar ($RESTIC_BIN version) — verlangt ist restic >= $RESTIC_MINDESTVERSION"
  ist="${BASH_REMATCH[1]}.${BASH_REMATCH[2]}.${BASH_REMATCH[3]}"
  IFS=. read -r -a soll <<<"$RESTIC_MINDESTVERSION"
  IFS=. read -r -a hat <<<"$ist"
  for i in 0 1 2; do
    ((10#${hat[i]} > 10#${soll[i]})) && break
    ((10#${hat[i]} < 10#${soll[i]})) &&
      abbruch_konfig "restic $ist ist zu alt — verlangt ist restic >= $RESTIC_MINDESTVERSION (--retry-lock)"
  done
  log "restic $ist (>= $RESTIC_MINDESTVERSION)"
}

# docker mit Zeitgrenze (für kurze Aufrufe wie exec/inspect).
docker_lauf() {
  local rc=0
  timeout --kill-after=60 "$ZEITGRENZE_CONTAINER" "$DOCKER_BIN" "$@" || rc=$?
  if [[ $rc -eq 124 || $rc -eq 137 ]]; then
    log "ZEITÜBERSCHREITUNG: docker $1 nach $ZEITGRENZE_CONTAINER s abgebrochen" >&2
  fi
  return "$rc"
}

# Doppellauf verhindern. Die Sperre gilt für Sicherung UND Probe (beide
# greifen auf dasselbe Repository zu; `forget --prune` braucht es exklusiv).
sperre_nehmen() {
  mkdir -p "$(dirname "$SPERRDATEI")"
  exec 9>>"$SPERRDATEI"
  if ! flock -n 9; then
    log "Ein anderer Lauf hält die Sperre $SPERRDATEI — dieser Lauf wird abgewiesen."
    return 1
  fi
}

# Ping an den Totmannschalter (Healthchecks.io-kompatibel: <URL>, <URL>/fail,
# <URL>/start). Die URL ist ein Geheimnis: Sie geht über curl -K - (stdin)
# hinein, steht also weder im Log noch in der Prozessliste.
ping_senden() {
  local basis="$1" anhang="$2" text="${3:-}"
  [[ -n "$basis" ]] || return 0
  [[ "$basis" =~ $PING_MUSTER ]] || { log "WARNUNG: Ping-URL ungültig — kein Ping"; return 1; }
  local url="${basis%/}$anhang"
  if printf 'url = "%s"\n' "$url" |
    curl -fsS -m 10 --retry 3 --retry-delay 2 -o /dev/null -K - --data-raw "$text"; then
    log "Ping gesendet (${anhang:-erfolg})"
  else
    log "WARNUNG: Ping (${anhang:-erfolg}) nicht angekommen"
    return 1
  fi
}

# Ein Container aus dem Produktionsbild: kein Netz, Wurzel read-only, keine
# Capabilities, unter der eigenen uid (= admin = 1000 = node im Bild).
# Aufruf: im_bild [docker-Optionen …] -- <node-Argumente …>
#
# Zeitgrenze ZEITGRENZE_CONTAINER; läuft sie ab, wird der Container (er hat
# einen eigenen Namen) zwangsweise entfernt — `timeout` beendet nur den
# docker-Client, nicht den Container.
IM_BILD_NR=0
im_bild() {
  local opts=() rc=0 name
  while [[ $# -gt 0 && "$1" != "--" ]]; do
    opts+=("$1")
    shift
  done
  [[ $# -gt 0 ]] && shift
  IM_BILD_NR=$((IM_BILD_NR + 1))
  name="centric-sicherung-$$-$IM_BILD_NR"
  timeout --kill-after=60 "$ZEITGRENZE_CONTAINER" \
    "$DOCKER_BIN" run --rm --name "$name" --network none --read-only --tmpfs /tmp --cap-drop ALL \
    --security-opt no-new-privileges:true --memory 512m \
    --user "$(id -u):$(id -g)" --env-file "$PFEFFER_ENV" \
    "${opts[@]}" --entrypoint node "$CENTRIC_PROD_IMAGE" "$@" || rc=$?
  if [[ $rc -eq 124 || $rc -eq 137 ]]; then
    log "ZEITÜBERSCHREITUNG: Container $name nach $ZEITGRENZE_CONTAINER s abgebrochen" >&2
    "$DOCKER_BIN" rm -fv "$name" >/dev/null 2>&1 || true
  fi
  return "$rc"
}

# --- Statusbereitstellung für den Dienst (kein weiterer Mount) -----------------------
# Der Container hängt nur data und zustand ein (deploy/haertung-soll.json). Job und Probe legen deshalb eine MINIMALE,
# gesiegelte Projektion ihres Status in <Zustandsverzeichnis>/sicherung-status/ ab (Zeitstempel, Ergebnis, Snapshot-Kennung,
# Zähler — keine Pfade, keine Geheimnisse; mit dem Job zusätzlich die Kopien der Bücher samt Beglaubigung). Das Siegel setzt das
# Werkzeug im Produktionsbild (sicherungsstatus-veroeffentlichen, Schlüssel aus CENTRIC_PFEFFER); der Dienst liest nur, was
# gültig gesiegelt ist (server/lib/sicherungsstatus.mjs). Aufruf: status_veroeffentlichen <art> <Statusdatei> [<Ordner mit den Büchern>]
# Braucht ZUSTAND_ECHT und einen angelegten Pfeffer (pfeffer_env_anlegen).
status_veroeffentlichen() {
  local art="$1" eingabe="$2" kopien="${3:-}" ziel="${ZUSTAND_ECHT:-}/sicherung-status"
  if [[ -z "${ZUSTAND_ECHT:-}" ]]; then
    log "Statusbereitstellung nicht möglich: Zustandsverzeichnis unbekannt" >&2
    return 1
  fi
  if [[ -z "$PFEFFER_ENV" || ! -f "$PFEFFER_ENV" ]]; then
    log "Statusbereitstellung nicht möglich: kein Pfeffer für das Siegel verfügbar" >&2
    return 1
  fi
  [[ -d "$ziel" ]] || mkdir -m 700 -- "$ziel" || return 1
  local vol=(-v "$eingabe:/eingabe/status.json:ro" -v "$ziel:/ziel")
  local args=(--art "$art" --eingabe /eingabe/status.json --ziel /ziel)
  if [[ -n "$kopien" ]]; then
    vol+=(-v "$kopien:/buch:ro")
    args+=(--kopien /buch)
  fi
  im_bild "${vol[@]}" -- werkzeug/ablage-sicherung.mjs sicherungsstatus-veroeffentlichen "${args[@]}"
}

# Erste Zahl hinter "schluessel": in einer JSON-Zeile.
json_zahl() { grep -o "\"$1\":[0-9]*" | head -n1 | cut -d: -f2; }
json_text() { grep -o "\"$1\":\"[^\"]*\"" | head -n1 | cut -d'"' -f4; }
# Kennung des Repositorys für Statusdateien (W51, Z10-Nachweis): die ersten 16 Hex der sha256 von RESTIC_REPOSITORY —
# Job und Probe müssen dasselbe Repository nennen, ohne Ziel oder Zugangsdaten preiszugeben. Leer ohne Repository.
repo_kennung() {
  [[ -n "${RESTIC_REPOSITORY:-}" ]] || return 0
  printf '%s' "$RESTIC_REPOSITORY" | sha256sum | cut -c1-16
}

# Statusdatei atomar schreiben (Inhalt kommt als Argument, ist kein Geheimnis).
status_ablegen() {
  local datei="$1" inhalt="$2" tmp
  tmp="$(mktemp "$(dirname "$datei")/.status.XXXXXX")" || return 1
  if ! printf '%s\n' "$inhalt" >"$tmp" || ! chmod 600 "$tmp" || ! mv -f -- "$tmp" "$datei"; then
    rm -f -- "$tmp"
    return 1
  fi
}

# Ausgabe zusätzlich ins Log. Beim Beenden wird tee abgewartet, damit die
# letzten Zeilen (Fehlerschritt, Ping) sicher in Log und Aufrufer landen.
TEE_PID=""
log_umleiten() {
  exec > >(tee -a "$1") 2>&1
  TEE_PID=$!
}
log_abschliessen() {
  if [[ -n "$TEE_PID" ]]; then
    exec 1>&- 2>&-
    wait "$TEE_PID" 2>/dev/null || true
  fi
}

# Alte Logdateien (älter als 60 Tage) entfernen.
# cron.log (Umleitung aus der Crontab) auf die letzten 5000 Zeilen kürzen,
# sobald es 1 MiB übersteigt.
logs_ausduennen() {
  find "$STATUS_VERZEICHNIS/log" -maxdepth 1 -type f -name '*.log' -mtime +60 -delete 2>/dev/null || true
  local cron="$STATUS_VERZEICHNIS/cron.log"
  if [[ -f "$cron" && "$(stat -c %s "$cron")" -gt 1048576 ]]; then
    tail -n 5000 "$cron" >"$cron.kurz" && cat "$cron.kurz" >"$cron"
    rm -f "$cron.kurz"
  fi
}

# --- W63: Widerrufbuch-Sicherung getrennt von der Ablage ------------------
# Betreiberentscheidung 04.12. 09:00 Nr. 3: eigenes restic-Repository UND
# eigenes Passwort. Genutzt von widerrufbuch-sicherung.sh, widerrufbuch-probe.sh
# und widerrufbuch-init.sh. Ergebnis in GETRENNT (steht in beiden Statusdateien,
# der Z10-Nachweis verlangt „repo+passwort“):
#   repo+passwort  Repository UND Passwort mit der Konfiguration der Ablage
#                  verglichen und verschieden
#   ungeprueft     keine (lesbare) Konfiguration der Ablage oder dort keine
#                  lesbare Passwortdatei — Hinweis, Z10 bleibt geschlossen
# Gleich → Abbruch (Code 78). Weder Repository-Angabe noch Passwort kommen ins
# Log; verglichen wird nur in der Shell, nichts davon geht in eine Datei.
GETRENNT="ungeprueft"

# Repository-Angabe vergleichbar machen: Anführungszeichen, ~/, „local:“ und
# Schrägstriche am Ende entfernen; lokale Pfade auflösen.
repo_norm() {
  local r="$1"
  r="${r%$'\r'}"
  if [[ "$r" =~ $DOPPELT_MUSTER || "$r" =~ $EINFACH_MUSTER ]]; then r="${BASH_REMATCH[1]}"; fi
  case "$r" in \~/*) r="$HOME/${r#\~/}" ;; esac
  r="${r#local:}"
  while [[ "$r" == */ && "$r" != / ]]; do r="${r%/}"; done
  if [[ "$r" == /* ]]; then r="$(realpath -m -- "$r")"; fi
  printf '%s' "$r"
}

# Wert eines Schlüssels aus einer fremden Konfiguration (letzte Zeile), ohne sie
# zu laden; Anführungszeichen und ~/ wie konfig_laden. Leer, wenn nicht gesetzt.
fremd_wert() {
  local zeile wert
  zeile="$(grep -E "^$2=" "$1" | tail -n1 || true)"
  [[ -n "$zeile" ]] || return 0
  wert="${zeile#"$2"=}"
  wert="${wert%$'\r'}"
  if [[ "$wert" =~ $DOPPELT_MUSTER || "$wert" =~ $EINFACH_MUSTER ]]; then wert="${BASH_REMATCH[1]}"; fi
  case "$wert" in \~/*) wert="$HOME/${wert#\~/}" ;; esac
  printf '%s' "$wert"
}

# Gleicher Inhalt zweier Geheimnisdateien (ohne Zeilenende am Schluss)? Der
# Vergleich bleibt in der Shell; nichts wird ausgegeben.
gleiches_geheimnis() {
  [[ -f "$1" && -r "$1" && -f "$2" && -r "$2" ]] || return 1
  [[ "$(tr -d '\r' <"$1")" == "$(tr -d '\r' <"$2")" ]]
}

# PFLICHT eigenes Repository und eigenes Passwort: Repository, Passwortdatei und
# Passwort der Sicherung der Ablage (ihre Konfiguration `env` neben KONFIG bzw.
# am Vorgabeort) dürfen nicht dieselben sein; das Passwort auch nicht der
# Kopienschlüssel K (S-6). Aufruf: eigenes_repository_pruefen KONFIG
eigenes_repository_pruefen() {
  local konfig="$1" eigen kandidat datei fremd gesehen=" " geprueft=0 pw_geprueft=0 selbst fpw k
  eigen="$(repo_norm "$RESTIC_REPOSITORY")"
  selbst="$(realpath -e -- "$konfig")"
  for kandidat in "$(dirname "$konfig")/env" "$HOME/.config/centric-sicherung/env"; do
    [[ -f "$kandidat" ]] || continue
    datei="$(realpath -e -- "$kandidat")"
    [[ "$gesehen" == *" $datei "* ]] && continue
    gesehen+="$datei "
    [[ "$datei" != "$selbst" ]] ||
      abbruch_konfig "Die Konfiguration der Ablage ($kandidat) ist zugleich die der Widerrufbücher — eigene widerrufbuch.env mit eigenem Repository ist Pflicht"
    [[ -r "$datei" ]] || { log "Hinweis: Konfiguration der Ablage $kandidat nicht lesbar — Repository-Vergleich übersprungen"; continue; }
    fremd="$(fremd_wert "$datei" RESTIC_REPOSITORY)"
    if [[ -n "$fremd" ]]; then
      fremd="$(repo_norm "$fremd")"
      geprueft=$((geprueft + 1))
      [[ "$fremd" != "$eigen" ]] ||
        abbruch_konfig "RESTIC_REPOSITORY ist dasselbe Repository wie die Sicherung der Ablage ($kandidat). Pflicht ist ein EIGENES Repository: das stündliche forget --prune/check sperrt es exklusiv und ließe die tägliche Sicherung scheitern (docs/BETRIEB-SICHERUNG.md §7)"
    fi
    fpw="$(fremd_wert "$datei" RESTIC_PASSWORD_FILE)"
    if [[ -n "$fpw" && -f "$fpw" && -r "$fpw" ]]; then
      [[ "$(realpath -e -- "$fpw")" != "$(realpath -e -- "$RESTIC_PASSWORD_FILE")" ]] ||
        abbruch_konfig "RESTIC_PASSWORD_FILE ist dieselbe Datei wie die der Sicherung der Ablage ($kandidat) — eigenes Passwort ist Pflicht (W)"
      ! gleiches_geheimnis "$fpw" "$RESTIC_PASSWORD_FILE" ||
        abbruch_konfig "Das Passwort der Widerrufbücher gleicht dem der Sicherung der Ablage ($kandidat) — eigenes Passwort ist Pflicht (W)"
      pw_geprueft=$((pw_geprueft + 1))
    fi
    k="$(fremd_wert "$datei" KOPIEN_SCHLUESSEL)"
    : "${k:=$HOME/.config/centric-sicherung/kopien.schluessel}"
    ! gleiches_geheimnis "$k" "$RESTIC_PASSWORD_FILE" ||
      abbruch_konfig "Das Passwort der Widerrufbücher gleicht dem Kopienschlüssel K — eigenes Passwort ist Pflicht (W)"
  done
  if ((geprueft > 0)); then
    log "Eigenes Repository: verschieden von dem der Sicherung der Ablage"
  else
    log "Hinweis: keine Konfiguration der Ablage gefunden (env neben $konfig oder ~/.config/centric-sicherung/env) — eigenes Repository bleibt Pflicht des Betreibers"
  fi
  if ((pw_geprueft > 0)); then
    log "Eigenes Passwort: verschieden von dem der Sicherung der Ablage"
  else
    log "Hinweis: Passwort der Ablage nicht vergleichbar (keine lesbare RESTIC_PASSWORD_FILE in deren Konfiguration)"
  fi
  if ((geprueft > 0 && pw_geprueft > 0)); then GETRENNT="repo+passwort"; else GETRENNT="ungeprueft"; fi
  return 0
}
