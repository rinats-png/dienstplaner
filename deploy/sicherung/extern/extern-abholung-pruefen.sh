#!/usr/bin/env bash
# =====================================================================
#  CENTRIC — Externe Sicherungs-Abholung & Offline-Prüfung (OP-02/03)
#
#  Ergänzt die bestehenden VPS-Skripte (sicherung-ausser-haus.sh,
#  widerrufbuch-sicherung.sh, widerrufbuch-probe.sh) ohne sie zu
#  verändern. 0,00 € Zusatzkosten, streng lesend/nicht-destruktiv.
#
#  Aufruf:
#    extern-abholung-pruefen.sh abholen --konfig <ziel.env> [--nur-pruefen]
#    extern-abholung-pruefen.sh repo-pruefen --kind wb|main --repo <PFAD>
#        [--password-file <DATEI_0600>] [--fast] [--tmp-root <DIR>]
#        [--restic <BIN>] [--max-alter-min <N>] [--json-out <DATEI>]
#    extern-abholung-pruefen.sh hoechststand-pruefen
#        --referenz <DATEI|ORDNER> --aktuell <DATEI|ORDNER>
#        [--erlaube-leer] [--json-out <DATEI>]
#    extern-abholung-pruefen.sh --help
#
#  Sicherheitsprinzipien:
#    - Kein source/eval für Konfigurationsdateien (nur Allowlist-Parser)
#    - Geerbte Zugangsdaten/Agenten (RESTIC_*, AWS_*, B2_*, GOOGLE_*,
#      AZURE_*, RCLONE_*, SSH_AUTH_SOCK) werden bereinigt
#    - Keine Geheimnisse in argv, Umgebung, Logs, Stdout/Stderr oder JSON
#    - Kein --delete, kein Überschreiben beim Abholen (bewahrt Altstände)
#    - repo-pruefen arbeitet strikt lokal mit --no-lock --no-cache
#    - Symlinks, Remote-URLs und Produktionspfade werden verweigert
#    - Ephemere 0700-Arbeitsordner werden via trap (EXIT/HUP/INT/TERM) entfernt
#
#  Exit-Codes:
#     0  OK / PASS
#     1  Prüf-, Abruf-, Integritäts-, Divergenz-, Alters- oder Schemafehler
#     3  Rücksprung im persistenten Widerruf-Höchststand / Mengenbuch
#     4  restic-Befehl fehlgeschlagen (snapshots / check / restore)
#    75  Anderer Lauf hält die Sperre (abholen)
#    78  Aufruf-, Konfigurations- oder Sicherheitsfehler
# =====================================================================
set -Eeuo pipefail
umask 077

readonly CODE_FEHLER=1
readonly CODE_RUECKSPRUNG=3
readonly CODE_RESTIC=4
readonly CODE_GESPERRT=75
readonly CODE_KONFIG=78

# Geerbte Repository-/Cloud-Variablen konsequent entfernen.
unset -v RESTIC_REPOSITORY RESTIC_REPOSITORY_FILE RESTIC_PASSWORD RESTIC_PASSWORD_FILE RESTIC_PASSWORD_COMMAND RESTIC_CACHE_DIR
while IFS= read -r _geerbt; do
  case "$_geerbt" in
    AWS_* | B2_* | GOOGLE_* | AZURE_* | RCLONE_* | RESTIC_FROM_*) unset -v -- "$_geerbt" ;;
  esac
done < <(compgen -e)
unset -v _geerbt

usage() {
  sed -n '2,35p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

abbruch_konfig() {
  echo "FEHLER (Konfiguration/Sicherheit): $*" >&2
  exit "$CODE_KONFIG"
}

pruefe_0600_datei() {
  local pfad="$1" label="$2" modus besitzer uid_ich
  [[ -e "$pfad" ]] || abbruch_konfig "$label fehlt: $pfad"
  [[ ! -L "$pfad" ]] || abbruch_konfig "$label darf kein Symlink sein: $pfad"
  [[ -f "$pfad" ]] || abbruch_konfig "$label ist keine reguläre Datei: $pfad"
  besitzer="$(stat -c '%u' -- "$pfad")"
  uid_ich="$(id -u)"
  [[ "$besitzer" == "$uid_ich" ]] || abbruch_konfig "$label gehört nicht UID $uid_ich: $pfad"
  modus="$(stat -c '%a' -- "$pfad")"
  [[ "$modus" == "600" || "$modus" == "400" ]] || abbruch_konfig "$label muss Modus 600 oder 400 haben (ist $modus): $pfad"
}

pruefe_sicheren_ssh_pfad() {
  local pfad="$1" label="$2"
  [[ "$pfad" =~ ^/[A-Za-z0-9_./@-]+$ && ! "$pfad" =~ (^|/)\.\.?(/|$) ]] || \
    abbruch_konfig "$label enthält unzulässige Zeichen oder Pfadsegmente: $pfad"
}

pruefe_json_out_pfad() {
  local pfad="$1" verz
  [[ -n "$pfad" ]] || return 0
  [[ "$pfad" == /* ]] || abbruch_konfig "--json-out muss ein absoluter Pfad sein"
  [[ ! -L "$pfad" ]] || abbruch_konfig "--json-out darf kein Symlink sein"
  [[ ! -d "$pfad" ]] || abbruch_konfig "--json-out darf kein Verzeichnis sein"
  verz="$(dirname -- "$pfad")"
  [[ -d "$verz" ]] || abbruch_konfig "Zielverzeichnis für --json-out fehlt: $verz"
}

WORKDIR=""
TMP_ROOT_REAL=""
STATUS_TMP=""
JSON_TMP=""

# cleanup wird über trap aufgerufen
# shellcheck disable=SC2317,SC2329
cleanup() {
  local rc=$?
  trap - EXIT
  if [[ -n "$STATUS_TMP" && -f "$STATUS_TMP" ]]; then rm -f -- "$STATUS_TMP"; fi
  if [[ -n "$JSON_TMP" && -f "$JSON_TMP" ]]; then rm -f -- "$JSON_TMP"; fi
  if [[ -n "$WORKDIR" && -n "$TMP_ROOT_REAL" && "$WORKDIR" == "$TMP_ROOT_REAL/centric-extern-probe."* && -d "$WORKDIR" && ! -L "$WORKDIR" ]]; then
    rm -rf -- "$WORKDIR"
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

# ---------------------------------------------------------------------
#  Unterbefehl 1: abholen (Haupt-Restic-Historie, append-only)
# ---------------------------------------------------------------------
cmd_abholen() {
  local konfig="" nur_pruefen=0
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --konfig)
        [[ $# -ge 2 ]] || abbruch_konfig "--konfig erwartet einen Dateipfad"
        konfig="$2"; shift 2 ;;
      --nur-pruefen)
        nur_pruefen=1; shift ;;
      -h|--help)
        usage; exit 0 ;;
      *)
        abbruch_konfig "Unbekannte Option für abholen: $1" ;;
    esac
  done

  [[ -n "$konfig" ]] || abbruch_konfig "abholen benötigt --konfig <ziel.env>"
  pruefe_0600_datei "$konfig" "ziel.env"

  local abholung_dir=""
  local fern=""
  local ziel="$HOME/centric-sicherung-extern/restic-repo"
  local max_alter_min="2160"
  local ssh_key=""
  local known_hosts="$HOME/.ssh/known_hosts"
  local rsync_timeout="60"
  local zeile schluessel wert

  while IFS= read -r zeile || [[ -n "$zeile" ]]; do
    zeile="${zeile%$'\r'}"
    [[ -z "$zeile" || "$zeile" =~ ^[[:space:]]*# ]] && continue
    [[ "$zeile" =~ ^([A-Z_]+)=(.*)$ ]] || abbruch_konfig "Ungültige Zeile in ziel.env (erwartet SCHLUESSEL=WERT)"
    schluessel="${BASH_REMATCH[1]}"
    wert="${BASH_REMATCH[2]}"
    if [[ "$wert" =~ ^\"(.*)\"$ ]]; then
      wert="${BASH_REMATCH[1]}"
    elif [[ "$wert" =~ ^\'(.*)\'$ ]]; then
      wert="${BASH_REMATCH[1]}"
    fi
    case "$schluessel" in
      ABHOLUNG_DIR) abholung_dir="$wert" ;;
      FERN) fern="$wert" ;;
      ZIEL) ziel="$wert" ;;
      MAX_ALTER_MIN) max_alter_min="$wert" ;;
      SSH_KEY) ssh_key="$wert" ;;
      KNOWN_HOSTS) known_hosts="$wert" ;;
      RSYNC_TIMEOUT) rsync_timeout="$wert" ;;
      *) abbruch_konfig "Unbekannter Schlüssel in ziel.env: $schluessel" ;;
    esac
  done <"$konfig"

  if [[ -z "$abholung_dir" ]]; then
    abholung_dir="$(dirname -- "$(realpath -e -- "$konfig")")"
  fi
  if [[ -z "$ssh_key" ]]; then
    ssh_key="$abholung_dir/schluessel"
  fi

  [[ "$abholung_dir" == /* && ! -L "$abholung_dir" ]] || abbruch_konfig "ABHOLUNG_DIR muss ein absoluter Nicht-Symlink-Pfad sein"
  [[ "$fern" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]*@[A-Za-z0-9][A-Za-z0-9.-]*:\./$ ]] || \
    abbruch_konfig "FERN muss dem Muster benutzer@host:./ entsprechen (ohne führendes '-', rrsync -ro auf dem Server)"
  if ! [[ "$max_alter_min" =~ ^[0-9]+$ ]] || ((max_alter_min < 60 || max_alter_min > 10080)); then
    abbruch_konfig "MAX_ALTER_MIN muss eine Ganzzahl zwischen 60 und 10080 sein"
  fi
  if ! [[ "$rsync_timeout" =~ ^[0-9]+$ ]] || ((rsync_timeout < 10 || rsync_timeout > 300)); then
    abbruch_konfig "RSYNC_TIMEOUT muss eine Ganzzahl zwischen 10 und 300 sein"
  fi
  [[ -n "$ziel" && "$ziel" == /* ]] || abbruch_konfig "ZIEL muss ein absoluter Pfad sein"
  [[ ! -L "$ziel" ]] || abbruch_konfig "ZIEL darf kein Symlink sein: $ziel"

  local ziel_norm wb_norm
  ziel_norm="$(realpath -m -- "$ziel")"
  wb_norm="$(realpath -m -- "$HOME/centric-sicherung-extern/widerrufbuch")"
  case "$ziel_norm" in
    /opt/apps/centric-dienstplanung | /opt/apps/centric-dienstplanung/*)
      abbruch_konfig "ZIEL darf nicht im Produktionspfad liegen: $ziel_norm" ;;
    /home/admin/*restic-repo*)
      abbruch_konfig "ZIEL darf nicht auf einem Produktions-Restic-Pfad liegen: $ziel_norm" ;;
    "$wb_norm" | "$wb_norm"/*)
      abbruch_konfig "ZIEL darf nicht das Widerrufbuch-Repository sein oder darin liegen: $ziel_norm" ;;
    / | /home | /tmp)
      abbruch_konfig "Unzulässiges ZIEL: $ziel_norm" ;;
  esac

  pruefe_sicheren_ssh_pfad "$ssh_key" "SSH_KEY"
  pruefe_sicheren_ssh_pfad "$known_hosts" "KNOWN_HOSTS"
  pruefe_0600_datei "$ssh_key" "SSH_KEY"
  pruefe_0600_datei "$known_hosts" "KNOWN_HOSTS"
  local cmd
  for cmd in rsync ssh flock sha256sum find stat python3; do
    command -v "$cmd" >/dev/null 2>&1 || abbruch_konfig "Befehl fehlt: $cmd"
  done

  if ((nur_pruefen == 1)); then
    local snap_lokal=0
    if [[ -d "$ziel_norm/snapshots" ]]; then
      snap_lokal="$(find "$ziel_norm/snapshots" -maxdepth 1 -type f | wc -l | tr -d ' ')"
    fi
    echo "OK: Konfiguration, Rechte und Pfade gültig (kein SSH-/Netzwerkaufruf)."
    echo "  ZIEL=$ziel_norm"
    echo "  MAX_ALTER_MIN=$max_alter_min"
    echo "  RSYNC_TIMEOUT=$rsync_timeout"
    echo "  LOKALE_SNAPSHOTS=$snap_lokal"
    exit 0
  fi

  unset -v SSH_AUTH_SOCK SSH_AGENT_PID
  mkdir -p -- "$abholung_dir" "$ziel_norm"
  chmod 700 -- "$abholung_dir" "$ziel_norm"

  exec 9>"$abholung_dir/sperre"
  if ! flock -n 9; then
    echo "GESPERRT: Ein anderer Abholungs-Lauf hält die Sperre ($abholung_dir/sperre)." >&2
    exit "$CODE_GESPERRT"
  fi

  local jetzt letzte=""
  jetzt="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if [[ -f "$abholung_dir/status.json" && ! -L "$abholung_dir/status.json" ]]; then
    letzte="$(python3 -I -c '
import json, sys
try:
    with open(sys.argv[1], encoding="utf-8") as fh:
        d = json.load(fh)
    val = d.get("letzte_erfolgreiche", "") if isinstance(d, dict) else ""
    print(val if isinstance(val, str) else "")
except Exception:
    print("")
' "$abholung_dir/status.json")"
  fi

  status_schreiben_abholen() {
    local ergebnis="$1" meldung="$2" anzahl=0
    [[ "$ergebnis" == "ok" ]] && letzte="$jetzt"
    if [[ -d "$ziel_norm/snapshots" ]]; then
      anzahl="$(find "$ziel_norm/snapshots" -maxdepth 1 -type f | wc -l | tr -d ' ')"
    fi
    STATUS_TMP="$(mktemp "$abholung_dir/.status.json.XXXXXX")"
    python3 -I - "$STATUS_TMP" "$jetzt" "$ergebnis" "$meldung" "$letzte" "$anzahl" <<'PY'
import json, sys
out_path, zeit, ergebnis, meldung, letzte, anzahl = sys.argv[1:]
obj = {
    "art": "abholung-haupt",
    "zeit": zeit,
    "ergebnis": ergebnis,
    "meldung": meldung,
    "letzte_erfolgreiche": letzte,
    "sicherungen": int(anzahl),
    "geheimnisse_ausgegeben": False,
}
with open(out_path, "w", encoding="utf-8") as fh:
    json.dump(obj, fh, ensure_ascii=False)
    fh.write("\n")
PY
    chmod 600 -- "$STATUS_TMP"
    mv -f -- "$STATUS_TMP" "$abholung_dir/status.json"
    STATUS_TMP=""
    printf '%s %s %s\n' "$jetzt" "$ergebnis" "$meldung" >>"$abholung_dir/abholung.log"
    chmod 600 -- "$abholung_dir/abholung.log"
    if [[ "$ergebnis" == "ok" ]]; then
      echo "ABHOLUNG OK: $meldung (sicherungen=$anzahl)"
      exit 0
    fi
    echo "ABHOLUNG FEHLER ($ergebnis): $meldung" >&2
    exit "$CODE_FEHLER"
  }

  local ssh_cmd
  ssh_cmd="ssh -F /dev/null -i $ssh_key -o IdentitiesOnly=yes -o IdentityAgent=none -o BatchMode=yes -o ConnectTimeout=20 -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$known_hosts"

  if ! rsync -rtp --ignore-existing --exclude='/locks/**' --timeout="$rsync_timeout" \
    -e "$ssh_cmd" "$fern" "$ziel_norm/" 2>>"$abholung_dir/abholung.log"; then
    status_schreiben_abholen "fehler" "Abruf fehlgeschlagen"
  fi
  chmod -R go-rwx -- "$ziel_norm"

  local abw_out="" abw=0
  if ! abw_out="$(rsync -rn --checksum --existing --itemize-changes --exclude='/locks/**' \
    --timeout="$rsync_timeout" -e "$ssh_cmd" "$fern" "$ziel_norm/" 2>>"$abholung_dir/abholung.log")"; then
    status_schreiben_abholen "fehler" "Abgleichsprüfung fehlgeschlagen"
  fi
  abw="$(printf '%s\n' "$abw_out" | grep -c '^>f' || true)"

  local sub
  for sub in data index keys snapshots; do
    [[ -d "$ziel_norm/$sub" && ! -L "$ziel_norm/$sub" ]] || status_schreiben_abholen "fehler" "Verzeichnis $sub fehlt oder ist ein Symlink"
  done
  [[ -f "$ziel_norm/config" && ! -L "$ziel_norm/config" ]] || status_schreiben_abholen "fehler" "Datei config fehlt oder ist ein Symlink"

  local symlinks=0
  symlinks="$(find "$ziel_norm/data" "$ziel_norm/index" "$ziel_norm/keys" "$ziel_norm/snapshots" -type l | wc -l | tr -d ' ')"
  ((symlinks == 0)) || status_schreiben_abholen "fehler" "$symlinks unzulässige Symlinks im Ziel"

  local kaputt=0 datei ist_summe soll_summe
  while IFS= read -r -d '' datei; do
    soll_summe="$(basename -- "$datei")"
    if [[ ! "$soll_summe" =~ ^[0-9a-f]{64}$ ]]; then
      kaputt=$((kaputt + 1))
      continue
    fi
    ist_summe="$(sha256sum -- "$datei" | cut -d' ' -f1)"
    [[ "$ist_summe" == "$soll_summe" ]] || kaputt=$((kaputt + 1))
  done < <(find "$ziel_norm/data" "$ziel_norm/index" "$ziel_norm/keys" "$ziel_norm/snapshots" -type f -print0)

  ((kaputt == 0)) || status_schreiben_abholen "fehler" "$kaputt Dateien mit falscher Prüfsumme oder ungültigem Namen"
  ((abw == 0)) || status_schreiben_abholen "fehler" "$abw Dateien auf dem Server weichen von der geholten Fassung ab"

  local neueste="" alter=0
  neueste="$(find "$ziel_norm/snapshots" -maxdepth 1 -type f -printf '%T@\n' | sort -n | tail -n1 | cut -d. -f1 || true)"
  [[ -n "$neueste" ]] || status_schreiben_abholen "fehler" "keine Sicherung vorhanden"
  alter="$(( ($(date +%s) - neueste) / 60 ))"
  ((alter >= 0)) || status_schreiben_abholen "fehler" "neueste Sicherung liegt in der Zukunft ($alter Minuten)"
  ((alter <= max_alter_min)) || status_schreiben_abholen "veraltet" "neueste Sicherung ist $alter Minuten alt (Grenze $max_alter_min)"

  status_schreiben_abholen "ok" "neueste Sicherung $alter Minuten alt"
}

# ---------------------------------------------------------------------
#  Unterbefehl 2: repo-pruefen (Offline-Entschlüsselung & Restore-Probe)
# ---------------------------------------------------------------------
cmd_repo_pruefen() {
  local kind="wb" repo="" pw_file_arg="" fast=0 tmp_root="/tmp" restic_bin="" max_alter_min="" json_out=""
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --kind)
        [[ $# -ge 2 ]] || abbruch_konfig "--kind erwartet wb oder main"
        kind="$2"; shift 2 ;;
      --repo)
        [[ $# -ge 2 ]] || abbruch_konfig "--repo erwartet einen Pfad"
        repo="$2"; shift 2 ;;
      --password-file)
        [[ $# -ge 2 ]] || abbruch_konfig "--password-file erwartet eine 0600/0400-Datei"
        pw_file_arg="$2"; shift 2 ;;
      --fast)
        fast=1; shift ;;
      --tmp-root)
        [[ $# -ge 2 ]] || abbruch_konfig "--tmp-root erwartet ein Verzeichnis"
        tmp_root="$2"; shift 2 ;;
      --restic)
        [[ $# -ge 2 ]] || abbruch_konfig "--restic erwartet eine ausführbare Datei"
        restic_bin="$2"; shift 2 ;;
      --max-alter-min)
        [[ $# -ge 2 ]] || abbruch_konfig "--max-alter-min erwartet eine Ganzzahl (Minuten)"
        max_alter_min="$2"; shift 2 ;;
      --json-out)
        [[ $# -ge 2 ]] || abbruch_konfig "--json-out erwartet einen Dateipfad"
        json_out="$2"; shift 2 ;;
      -h|--help)
        usage; exit 0 ;;
      *)
        abbruch_konfig "Unbekannte Option für repo-pruefen: $1" ;;
    esac
  done

  case "$kind" in
    wb) [[ -n "$repo" ]] || repo="$HOME/centric-sicherung-extern/widerrufbuch" ;;
    main) [[ -n "$repo" ]] || repo="$HOME/centric-sicherung-extern/restic-repo" ;;
    *) abbruch_konfig "Ungültiges --kind: $kind (erlaubt: wb | main)" ;;
  esac

  if [[ -n "$max_alter_min" ]]; then
    if ! [[ "$max_alter_min" =~ ^[0-9]+$ ]] || ((max_alter_min < 1 || max_alter_min > 525600)); then
      abbruch_konfig "--max-alter-min muss zwischen 1 und 525600 liegen"
    fi
  fi

  if [[ -z "$restic_bin" ]]; then
    if [[ -x "$HOME/centric-sicherung-extern/restic" ]]; then
      restic_bin="$HOME/centric-sicherung-extern/restic"
    else
      restic_bin="$(command -v restic || true)"
    fi
  fi
  [[ -n "$restic_bin" && -x "$restic_bin" ]] || abbruch_konfig "restic nicht gefunden (Pfad über --restic angeben)"
  local cmd
  for cmd in python3 sha256sum find stat wc; do
    command -v "$cmd" >/dev/null 2>&1 || abbruch_konfig "Befehl fehlt: $cmd"
  done

  if [[ "$repo" =~ ^[a-z0-9+.-]+: || "$repo" =~ ^[^/]+@[^/]+: ]]; then
    abbruch_konfig "Nur lokale restic-Verzeichnisse erlaubt (kein Remote-Repository)"
  fi
  [[ "$repo" == /* ]] || abbruch_konfig "--repo muss ein absoluter Pfad sein"
  [[ -e "$repo" ]] || abbruch_konfig "Repository nicht gefunden: $repo"
  [[ ! -L "$repo" ]] || abbruch_konfig "--repo darf kein Symlink sein: $repo"
  [[ -d "$repo" ]] || abbruch_konfig "--repo ist kein Verzeichnis: $repo"

  local repo_real
  repo_real="$(realpath -e -- "$repo")"
  case "$repo_real" in
    /opt/apps/centric-dienstplanung | /opt/apps/centric-dienstplanung/* | \
    /home/admin/*restic*)
      abbruch_konfig "Produktionspfad verweigert: $repo_real" ;;
  esac

  local req
  for req in data index keys snapshots; do
    [[ -d "$repo_real/$req" && ! -L "$repo_real/$req" ]] || abbruch_konfig "Kein gültiges restic-Repository (Ordner '$req' fehlt oder Symlink)"
  done
  [[ -f "$repo_real/config" && ! -L "$repo_real/config" ]] || abbruch_konfig "Kein gültiges restic-Repository (config fehlt oder Symlink)"

  [[ -d "$tmp_root" && ! -L "$tmp_root" ]] || abbruch_konfig "--tmp-root ist kein reguläres Verzeichnis: $tmp_root"
  TMP_ROOT_REAL="$(realpath -e -- "$tmp_root")"
  pruefe_json_out_pfad "$json_out"

  unset -v SSH_AUTH_SOCK SSH_AGENT_PID

  WORKDIR="$(mktemp -d "$TMP_ROOT_REAL/centric-extern-probe.XXXXXX")"
  chmod 700 -- "$WORKDIR"

  local pw_file=""
  if [[ -n "$pw_file_arg" ]]; then
    pruefe_0600_datei "$pw_file_arg" "--password-file"
    [[ -s "$pw_file_arg" ]] || abbruch_konfig "--password-file ist leer"
    pw_file="$pw_file_arg"
  else
    [[ -t 0 ]] || abbruch_konfig "Ohne --password-file ist ein interaktives Terminal nötig (kein Klartext-Passwort in argv/pipe)"
    pw_file="$WORKDIR/pw"
    local pw_val=""
    read -rsp "restic-Passwort für $kind eingeben: " pw_val
    echo "" >&2
    [[ -n "$pw_val" ]] || abbruch_konfig "Leeres Passwort abgelehnt"
    printf '%s' "$pw_val" >"$pw_file"
    unset pw_val
    chmod 600 -- "$pw_file"
  fi

  local start_iso restic_ver snap_disk_count check_mode_label
  start_iso="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  restic_ver="$("$restic_bin" version | head -n1)"
  snap_disk_count="$(find "$repo_real/snapshots" -maxdepth 1 -type f | wc -l | tr -d ' ')"
  check_mode_label="read-data"
  ((fast == 1)) && check_mode_label="metadata"
  echo "PROBE START kind=$kind repo_snapshots_on_disk=$snap_disk_count check_mode=$check_mode_label"
  echo "RESTIC_VERSION $restic_ver"

  run_restic() {
    "$restic_bin" --repo "$repo_real" --password-file "$pw_file" --no-lock --no-cache "$@"
  }

  local snap_json="$WORKDIR/snapshots.json"
  if ! run_restic snapshots --json >"$snap_json" 2>"$WORKDIR/snapshots.err"; then
    echo "FEHLER: restic snapshots fehlgeschlagen (Passwort falsch oder Repository unlesbar)." >&2
    sed -n '1,5p' "$WORKDIR/snapshots.err" >&2
    exit "$CODE_RESTIC"
  fi

  local meta=""
  meta="$(python3 -I - "$snap_json" <<'PY'
import datetime as dt, json, re, sys

with open(sys.argv[1], encoding="utf-8") as fh:
    data = json.load(fh)
if not isinstance(data, list) or not data:
    sys.exit(1)
id_re = re.compile(r"^[0-9a-f]{64}$")
items = []
for row in data:
    if not isinstance(row, dict):
        sys.exit(1)
    sid = row.get("id")
    ts = row.get("time")
    if not isinstance(sid, str) or not id_re.fullmatch(sid) or not isinstance(ts, str):
        sys.exit(1)
    norm = re.sub(r"\.(\d{6})\d*", r".\1", ts.replace("Z", "+00:00"))
    parsed = dt.datetime.fromisoformat(norm)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt.timezone.utc)
    items.append((parsed.astimezone(dt.timezone.utc), sid))
items.sort(key=lambda x: x[0])
oldest_dt, oldest_id = items[0]
newest_dt, newest_id = items[-1]
now = dt.datetime.now(dt.timezone.utc)
delta_s = int((now - newest_dt).total_seconds())
if delta_s < -300:
    print(f"FUTURE:{delta_s}", file=sys.stderr)
    sys.exit(2)
age_min = max(0, delta_s // 60)
print(f"{len(items)}\t{oldest_id}\t{oldest_dt.strftime('%Y-%m-%dT%H:%M:%SZ')}\t{newest_id}\t{newest_dt.strftime('%Y-%m-%dT%H:%M:%SZ')}\t{age_min}")
PY
)" || {
    echo "FEHLER: Snapshot-Liste leer, ungültiges JSON oder Zeitstempel in der Zukunft." >&2
    exit "$CODE_FEHLER"
  }

  local snap_count oldest_id oldest_time latest_id latest_time age_min
  IFS=$'\t' read -r snap_count oldest_id oldest_time latest_id latest_time age_min <<<"$meta"
  echo "SNAPSHOTS_OK count=$snap_count oldest=${oldest_id:0:12}@$oldest_time latest=${latest_id:0:12}@$latest_time age_min=$age_min"

  if [[ -n "$max_alter_min" ]] && ((age_min > max_alter_min)); then
    echo "FEHLER: Neuester Snapshot ist $age_min Minuten alt (Grenze $max_alter_min)." >&2
    exit "$CODE_FEHLER"
  fi

  local -a check_args=(check)
  if ((fast == 0)); then
    check_args+=(--read-data)
  fi
  if ! run_restic "${check_args[@]}" >"$WORKDIR/check.out" 2>"$WORKDIR/check.err"; then
    echo "FEHLER: restic check ($check_mode_label) fehlgeschlagen." >&2
    sed -n '1,10p' "$WORKDIR/check.err" >&2
    exit "$CODE_RESTIC"
  fi
  echo "CHECK_OK mode=$check_mode_label"

  local restore_dir="$WORKDIR/restore"
  mkdir -m 700 -- "$restore_dir"
  if ! run_restic restore "$latest_id" --target "$restore_dir" >"$WORKDIR/restore.out" 2>"$WORKDIR/restore.err"; then
    echo "FEHLER: restic restore für ${latest_id:0:12} fehlgeschlagen." >&2
    sed -n '1,10p' "$WORKDIR/restore.err" >&2
    exit "$CODE_RESTIC"
  fi

  local summary_json="$WORKDIR/summary.json"
  python3 -I - "$kind" "$restore_dir" "$summary_json" "$start_iso" "$snap_count" "$snap_disk_count" \
    "$oldest_id" "$oldest_time" "$latest_id" "$latest_time" "$age_min" "$check_mode_label" <<'PY'
import hashlib, json, os, re, sys

(kind, restore_dir, out_path, start_iso, snap_count, snap_disk,
 oldest_id, oldest_time, latest_id, latest_time, age_min, check_mode) = sys.argv[1:]

GEN_RE = re.compile(r"^g-[0-9a-f]{16}$")

def reject_const(val):
    raise ValueError(f"ungültige JSON-Konstante: {val}")

def sha256_file(p):
    if os.path.islink(p) or not os.path.isfile(p):
        print(f"FEHLER: Keine reguläre Datei (Symlink verweigert): {os.path.basename(p)}", file=sys.stderr)
        sys.exit(1)
    h = hashlib.sha256()
    with open(p, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()

def validate_json_set(p):
    with open(p, encoding="utf-8") as fh:
        data = json.load(fh, parse_constant=reject_const)
    if not isinstance(data, dict):
        raise ValueError("kein JSON-Objekt")
    entries = data.get("eintraege")
    if not isinstance(entries, list) or not all(isinstance(x, str) for x in entries):
        raise ValueError("eintraege ist kein String-Array")
    has_fassung = "fassung" in data
    fassung = data.get("fassung")
    is_v1 = (not has_fassung) or (type(fassung) is int and fassung == 1)
    is_v2 = has_fassung and type(fassung) is int and fassung == 2
    if not (is_v1 or is_v2):
        raise ValueError("ungültige fassung")
    has_gen = "generation" in data
    gen = data.get("generation")
    gen_valid = isinstance(gen, str) and GEN_RE.fullmatch(gen) is not None
    if is_v2 and not gen_valid:
        raise ValueError("ungültige oder fehlende generation bei fassung 2")
    if is_v1 and has_gen and not gen_valid:
        raise ValueError("ungültige generation bei fassung 1")

def validate_hoechststand(p):
    with open(p, encoding="utf-8") as fh:
        data = json.load(fh, parse_constant=reject_const)
    if not isinstance(data, dict):
        raise ValueError("kein JSON-Objekt")
    buch = data.get("buch")
    if buch is not None:
        if not isinstance(buch, dict):
            raise ValueError("buch ist kein JSON-Objekt")
        for art in ("codes", "konten"):
            if art in buch and (not isinstance(buch[art], str) or not buch[art]):
                raise ValueError(f"buch.{art} ungültig")
    for art in ("codes", "konten"):
        if art in data and (type(data[art]) is not int or data[art] < 0):
            raise ValueError(f"{art} ist keine nichtnegative Ganzzahl")

files_report = []
if kind == "wb":
    core = ["zugang-widerrufe.json", "konto-widerrufe.json", "loeschungen.json"]
    extra = [
        "betreiber-wiederherstellungen.jsonl",
        "verlust-eingeloest.jsonl",
        "widerrufstand-protokoll.jsonl",
        "betreiber-wiedererteilungen.jsonl",
        "supportzugriff-audit.jsonl",
        "op09-zustellreferenz.jsonl",
    ]
    json_sets = ["lohnfreigabe-widerruf.json"]
    meta_files = ["widerrufstand-hoechststand.json"]
    opt_json = [
        "widerrufstand-sperre.json",
        "loeschbuch-ausnahmen.json",
        "vertragsstatus-anker.json",
        "regelregister-anker.json",
        "vertragsannahme-anker.json",
        "s9-anker.json",
    ]
    all_known = set(core + extra + json_sets + meta_files + opt_json)
    found = {}
    for root, _, names in os.walk(restore_dir, followlinks=False):
        for n in names:
            if n in all_known:
                full = os.path.join(root, n)
                if os.path.islink(full) or not os.path.isfile(full):
                    print(f"FEHLER: Symlink oder Nicht-Datei im Restore verweigert: {n}", file=sys.stderr)
                    sys.exit(1)
                if n in found:
                    print(f"FEHLER: Mehrfachtreffer für {n}", file=sys.stderr)
                    sys.exit(1)
                found[n] = full
    if not any(n in found for n in core):
        print("FEHLER: Keines der erwarteten Widerrufbücher im Restore gefunden.", file=sys.stderr)
        sys.exit(1)
    for n in core + extra + json_sets + meta_files + opt_json:
        if n not in found:
            continue
        p = found[n]
        size = os.path.getsize(p)
        digest = sha256_file(p)
        try:
            if n in json_sets:
                validate_json_set(p)
            elif n in meta_files:
                validate_hoechststand(p)
            elif n.endswith(".json"):
                with open(p, encoding="utf-8") as fh:
                    obj = json.load(fh, parse_constant=reject_const)
                if not isinstance(obj, dict):
                    raise ValueError("kein JSON-Objekt")
            else:
                with open(p, encoding="utf-8") as fh:
                    for idx, line in enumerate(fh, 1):
                        if line.strip():
                            obj = json.loads(line, parse_constant=reject_const)
                            if not isinstance(obj, dict):
                                raise ValueError(f"Zeile {idx} ist kein JSON-Objekt")
        except Exception as exc:
            print(f"FEHLER: {n} ungültig ({exc}).", file=sys.stderr)
            sys.exit(1)
        files_report.append({"name": n, "bytes": size, "sha256": digest, "json_ok": True})
        print(f"RESTORE_FILE name={n} bytes={size} sha256={digest} json_ok=true")
else:
    fertig = None
    manifest = None
    for root, _, names in os.walk(restore_dir, followlinks=False):
        if "FERTIG" in names and "MANIFEST.json" in names:
            cand_f = os.path.join(root, "FERTIG")
            cand_m = os.path.join(root, "MANIFEST.json")
            if os.path.islink(cand_f) or not os.path.isfile(cand_f) or os.path.islink(cand_m) or not os.path.isfile(cand_m):
                print("FEHLER: FERTIG/MANIFEST.json ist Symlink oder keine reguläre Datei.", file=sys.stderr)
                sys.exit(1)
            fertig = cand_f
            manifest = cand_m
            break
    if not fertig or not manifest:
        print("FEHLER: FERTIG/MANIFEST.json im Haupt-Restore nicht gefunden.", file=sys.stderr)
        sys.exit(1)
    with open(manifest, encoding="utf-8") as fh:
        m = json.load(fh, parse_constant=reject_const)
    if not isinstance(m, dict):
        print("FEHLER: MANIFEST.json ungültig.", file=sys.stderr)
        sys.exit(1)
    base = os.path.dirname(manifest)
    data_dir = os.path.join(base, "daten")
    data_files = 0
    if os.path.isdir(data_dir) and not os.path.islink(data_dir):
        for r, _, names in os.walk(data_dir, followlinks=False):
            for fn in names:
                fp = os.path.join(r, fn)
                if os.path.islink(fp):
                    print("FEHLER: Symlink im wiederhergestellten daten/-Ordner verweigert.", file=sys.stderr)
                    sys.exit(1)
                if os.path.isfile(fp):
                    data_files += 1
    m_digest = sha256_file(manifest)
    files_report.append({"name": "MANIFEST.json", "bytes": os.path.getsize(manifest), "sha256": m_digest, "json_ok": True})
    files_report.append({"name": "daten/*", "file_count": data_files})
    print(f"RESTORE_MAIN manifest_sha256={m_digest} data_files={data_files}")

summary = {
    "status": "PASS",
    "ran_at_utc": start_iso,
    "kind": kind,
    "check_mode": check_mode,
    "snapshots_decrypted": int(snap_count),
    "snapshots_on_disk": int(snap_disk),
    "oldest_id": oldest_id,
    "oldest_time_utc": oldest_time,
    "latest_id": latest_id,
    "latest_time_utc": latest_time,
    "latest_age_min": int(age_min),
    "restored_files": files_report,
    "locks_created": 0,
    "secrets_printed": False,
    "prod_contact": False,
}
with open(out_path, "w", encoding="utf-8") as fh:
    json.dump(summary, fh, indent=2)
    fh.write("\n")
PY

  if [[ -n "$json_out" ]]; then
    local json_dir
    json_dir="$(dirname -- "$json_out")"
    JSON_TMP="$(mktemp "$json_dir/.centric-extern-json.XXXXXX")"
    cp -- "$summary_json" "$JSON_TMP"
    chmod 600 -- "$JSON_TMP"
    mv -f -- "$JSON_TMP" "$json_out"
    JSON_TMP=""
    echo "JSON_OUT $json_out (mode 600)"
  fi

  echo "PROBE PASS kind=$kind snapshots=$snap_count latest=${latest_id:0:12} check=$check_mode_label"
  exit 0
}

# ---------------------------------------------------------------------
#  Unterbefehl 3: hoechststand-pruefen (Monotonie & Linienprüfung)
# ---------------------------------------------------------------------
cmd_hoechststand_pruefen() {
  local referenz="" aktuell="" erlaube_leer=0 json_out=""
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --referenz)
        [[ $# -ge 2 ]] || abbruch_konfig "--referenz erwartet Datei oder Verzeichnis"
        referenz="$2"; shift 2 ;;
      --aktuell)
        [[ $# -ge 2 ]] || abbruch_konfig "--aktuell erwartet Datei oder Verzeichnis"
        aktuell="$2"; shift 2 ;;
      --erlaube-leer)
        erlaube_leer=1; shift ;;
      --json-out)
        [[ $# -ge 2 ]] || abbruch_konfig "--json-out erwartet einen Dateipfad"
        json_out="$2"; shift 2 ;;
      -h|--help)
        usage; exit 0 ;;
      *)
        abbruch_konfig "Unbekannte Option für hoechststand-pruefen: $1" ;;
    esac
  done

  [[ -n "$referenz" && -n "$aktuell" ]] || abbruch_konfig "hoechststand-pruefen benötigt --referenz und --aktuell"
  [[ ! -L "$referenz" ]] || abbruch_konfig "--referenz darf kein Symlink sein"
  [[ ! -L "$aktuell" ]] || abbruch_konfig "--aktuell darf kein Symlink sein"
  pruefe_json_out_pfad "$json_out"
  command -v python3 >/dev/null 2>&1 || abbruch_konfig "Befehl fehlt: python3"

  local start_iso out_tmp="" rc=0
  start_iso="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if [[ -n "$json_out" ]]; then
    out_tmp="$(mktemp "$(dirname -- "$json_out")/.centric-extern-hwm.XXXXXX")"
    JSON_TMP="$out_tmp"
  fi

  python3 -I - "$referenz" "$aktuell" "$erlaube_leer" "$start_iso" "$out_tmp" "$CODE_RUECKSPRUNG" <<'PY' || rc=$?
import json, os, re, sys

ref_arg, curr_arg, allow_empty_raw, start_iso, json_out, rollback_code_raw = sys.argv[1:]
rollback_code = int(rollback_code_raw)
allow_empty = allow_empty_raw == "1"
HWM_NAME = "widerrufstand-hoechststand.json"
LOHN_NAME = "lohnfreigabe-widerruf.json"
OPT_APPEND_NAMES = (
    "widerrufstand-protokoll.jsonl",
    "betreiber-wiedererteilungen.jsonl",
    "supportzugriff-audit.jsonl",
    "op09-zustellreferenz.jsonl",
)
OPT_JSON_NAMES = (
    "widerrufstand-sperre.json",
    "loeschbuch-ausnahmen.json",
    "vertragsstatus-anker.json",
    "regelregister-anker.json",
    "vertragsannahme-anker.json",
    "s9-anker.json",
)
GEN_RE = re.compile(r"^g-[0-9a-f]{16}$")

def reject_const(val):
    raise ValueError(f"ungültige JSON-Konstante: {val}")

def validate_jsonl_bytes(raw):
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ValueError(f"ungültiges UTF-8: {exc}") from exc
    for idx, line in enumerate(text.splitlines(), 1):
        if not line.strip():
            continue
        obj = json.loads(line, parse_constant=reject_const)
        if not isinstance(obj, dict):
            raise ValueError(f"Zeile {idx} ist kein JSON-Objekt")

def validate_json_obj(path):
    with open(path, "rb") as fh:
        raw = fh.read()
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ValueError(f"ungültiges UTF-8: {exc}") from exc
    if not text.strip():
        raise ValueError("leere Datei")
    data = json.loads(text, parse_constant=reject_const)
    if not isinstance(data, dict):
        raise ValueError("kein JSON-Objekt")

def resolve_target(arg, filename):
    if os.path.islink(arg):
        return ("SYMLINK", "")
    if os.path.isdir(arg):
        p = os.path.join(arg, filename)
        if os.path.islink(p):
            return ("SYMLINK", p)
        return ("OK", p) if os.path.isfile(p) else ("ABSENT", p)
    if os.path.isfile(arg):
        return ("OK", arg)
    if not os.path.exists(arg):
        return ("ABSENT", arg)
    return ("INVALID", arg)

def load_hwm(path):
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh, parse_constant=reject_const)
    if not isinstance(data, dict):
        raise ValueError("kein JSON-Objekt")
    buch_raw = data.get("buch")
    lineages = {}
    if buch_raw is not None:
        if not isinstance(buch_raw, dict):
            raise ValueError("buch ist kein JSON-Objekt")
        for art in ("codes", "konten"):
            if art in buch_raw:
                val = buch_raw[art]
                if not isinstance(val, str) or not val:
                    raise ValueError(f"buch.{art} ungültig")
                lineages[art] = val
    counts = {}
    for art in ("codes", "konten"):
        if art in data:
            val = data[art]
            if type(val) is not int or val < 0:
                raise ValueError(f"{art} ist keine nichtnegative Ganzzahl")
            counts[art] = val
    return lineages, counts

def load_lohn(path):
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh, parse_constant=reject_const)
    if not isinstance(data, dict):
        raise ValueError("kein JSON-Objekt")
    entries = data.get("eintraege")
    if not isinstance(entries, list) or not all(isinstance(x, str) for x in entries):
        raise ValueError("eintraege ist kein String-Array")
    has_fassung = "fassung" in data
    fassung = data.get("fassung")
    is_v1 = (not has_fassung) or (type(fassung) is int and fassung == 1)
    is_v2 = has_fassung and type(fassung) is int and fassung == 2
    if not (is_v1 or is_v2):
        raise ValueError("ungültige fassung")
    has_gen = "generation" in data
    gen = data.get("generation")
    gen_valid = isinstance(gen, str) and GEN_RE.fullmatch(gen) is not None
    if is_v2 and not gen_valid:
        raise ValueError("ungültige oder fehlende generation bei fassung 2")
    if is_v1 and has_gen and not gen_valid:
        raise ValueError("ungültige generation bei fassung 1")
    return (gen if gen_valid else None), set(entries)

def finish(exit_code, payload, message):
    if json_out:
        with open(json_out, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=2)
            fh.write("\n")
    stream = sys.stdout if exit_code == 0 else sys.stderr
    print(message, file=stream)
    sys.exit(exit_code)

ref_state, ref_path = resolve_target(ref_arg, HWM_NAME)
curr_state, curr_path = resolve_target(curr_arg, HWM_NAME)
if ref_state in ("SYMLINK", "INVALID") or curr_state in ("SYMLINK", "INVALID"):
    finish(78, {"status": "CONFIG_ERROR", "ran_at_utc": start_iso, "secrets_printed": False},
           "FEHLER (Konfiguration/Sicherheit): Symlink oder ungültiger Dateityp bei Höchststand-Prüfung")

both_dirs = os.path.isdir(ref_arg) and os.path.isdir(curr_arg)
ref_lin, ref_cnt = {}, {}
curr_lin, curr_cnt = {}, {}
issues = []
exit_code = 0

if ref_state == "OK":
    try:
        ref_lin, ref_cnt = load_hwm(ref_path)
    except Exception as exc:
        finish(1, {"status": "INVALID_REF", "ran_at_utc": start_iso, "secrets_printed": False},
               f"FEHLER: Referenz-Höchststand unlesbar/ungültig ({exc})")

if curr_state == "OK":
    try:
        curr_lin, curr_cnt = load_hwm(curr_path)
    except Exception as exc:
        finish(1, {"status": "INVALID_CURR", "ran_at_utc": start_iso, "secrets_printed": False},
               f"FEHLER: Aktueller Höchststand unlesbar/ungültig ({exc})")

if ref_state == "ABSENT" and curr_state == "ABSENT":
    if not allow_empty:
        finish(1, {"status": "MISSING_BOTH", "ran_at_utc": start_iso, "secrets_printed": False},
               "FEHLER: Weder Referenz- noch aktueller Höchststand vorhanden (ohne --erlaube-leer fail-closed)")
    status = "ABSENT"
elif ref_state == "ABSENT" and curr_state == "OK":
    if not allow_empty:
        finish(1, {"status": "MISSING_REF", "ran_at_utc": start_iso, "secrets_printed": False},
               "FEHLER: Referenz-Höchststand fehlt (ohne --erlaube-leer fail-closed)")
    status = "REF_ABSENT"
elif ref_state == "OK" and curr_state == "ABSENT":
    issues.append("HWM_MISSING")
    status = "ROLLBACK"
    exit_code = rollback_code
else:
    lineage_match = True
    for art in ("codes", "konten"):
        if art in ref_lin and curr_lin.get(art) != ref_lin[art]:
            lineage_match = False
            issues.append(f"LINEAGE_CHANGED:{art}")
            exit_code = rollback_code
        if art in ref_cnt and (art not in curr_cnt or curr_cnt[art] < ref_cnt[art]):
            issues.append(f"REGRESSION:{art}")
            exit_code = rollback_code
    status = "ROLLBACK" if exit_code == rollback_code else "PASS"

lohn_status = "absent"
if both_dirs:
    lr_state, lr_path = resolve_target(ref_arg, LOHN_NAME)
    lc_state, lc_path = resolve_target(curr_arg, LOHN_NAME)
    if lr_state in ("SYMLINK", "INVALID") or lc_state in ("SYMLINK", "INVALID"):
        finish(78, {"status": "CONFIG_ERROR", "ran_at_utc": start_iso, "secrets_printed": False},
               "FEHLER (Konfiguration/Sicherheit): Symlink oder ungültiger Dateityp bei lohnfreigabe-widerruf.json")
    lr_gen, lr_entries = None, None
    if lr_state == "OK":
        try:
            lr_gen, lr_entries = load_lohn(lr_path)
        except Exception as exc:
            finish(1, {"status": "INVALID_LOHN_REF", "ran_at_utc": start_iso, "secrets_printed": False},
                   f"FEHLER: Referenz lohnfreigabe-widerruf.json ungültig ({exc})")
    if lc_state == "OK":
        try:
            lc_gen, lc_entries = load_lohn(lc_path)
        except Exception as exc:
            finish(1, {"status": "INVALID_LOHN_CURR", "ran_at_utc": start_iso, "secrets_printed": False},
                   f"FEHLER: Aktuelle lohnfreigabe-widerruf.json ungültig ({exc})")
        if lr_state == "OK":
            if lr_gen is not None and lc_gen != lr_gen:
                issues.append("LOHN_GEN_CHANGED")
                exit_code = rollback_code
                status = "ROLLBACK"
                lohn_status = "gen_changed"
            elif lr_entries - lc_entries:
                issues.append("LOHN_DROPPED")
                exit_code = rollback_code
                status = "ROLLBACK"
                lohn_status = "dropped"
            else:
                lohn_status = "ok"
        else:
            lohn_status = "ok"
    elif lr_state == "OK" and (lr_entries or lr_gen is not None):
        issues.append("LOHN_MISSING")
        exit_code = rollback_code
        status = "ROLLBACK"
        lohn_status = "missing"

    for name in OPT_APPEND_NAMES:
        ar_state, ar_path = resolve_target(ref_arg, name)
        ac_state, ac_path = resolve_target(curr_arg, name)
        if ar_state in ("SYMLINK", "INVALID") or ac_state in ("SYMLINK", "INVALID"):
            finish(78, {"status": "CONFIG_ERROR", "ran_at_utc": start_iso, "secrets_printed": False},
                   f"FEHLER (Konfiguration/Sicherheit): Symlink oder ungültiger Dateityp bei {name}")
        ar_raw = None
        ac_raw = None
        if ar_state == "OK":
            with open(ar_path, "rb") as fh:
                ar_raw = fh.read()
            try:
                validate_jsonl_bytes(ar_raw)
            except Exception as exc:
                finish(1, {"status": "INVALID_APPEND_REF", "ran_at_utc": start_iso, "secrets_printed": False},
                       f"FEHLER: Referenz {name} ungültig ({exc})")
        if ac_state == "OK":
            with open(ac_path, "rb") as fh:
                ac_raw = fh.read()
        append_regressed = False
        if ar_raw:
            if ac_raw is None:
                issues.append(f"APPEND_MISSING:{name}")
                exit_code = rollback_code
                status = "ROLLBACK"
                append_regressed = True
            elif len(ac_raw) < len(ar_raw) or ac_raw[:len(ar_raw)] != ar_raw:
                issues.append(f"APPEND_REGRESSION:{name}")
                exit_code = rollback_code
                status = "ROLLBACK"
                append_regressed = True
        if ac_raw is not None and not append_regressed:
            try:
                validate_jsonl_bytes(ac_raw)
            except Exception as exc:
                finish(1, {"status": "INVALID_APPEND_CURR", "ran_at_utc": start_iso, "secrets_printed": False},
                       f"FEHLER: Aktuelle {name} ungültig ({exc})")

    for name in OPT_JSON_NAMES:
        jr_state, jr_path = resolve_target(ref_arg, name)
        jc_state, jc_path = resolve_target(curr_arg, name)
        if jr_state in ("SYMLINK", "INVALID") or jc_state in ("SYMLINK", "INVALID"):
            finish(78, {"status": "CONFIG_ERROR", "ran_at_utc": start_iso, "secrets_printed": False},
                   f"FEHLER (Konfiguration/Sicherheit): Symlink oder ungültiger Dateityp bei {name}")
        if jr_state == "OK":
            try:
                validate_json_obj(jr_path)
            except Exception as exc:
                finish(1, {"status": "INVALID_OPT_JSON_REF", "ran_at_utc": start_iso, "secrets_printed": False},
                       f"FEHLER: Referenz {name} ungültig ({exc})")
        if jc_state == "OK":
            try:
                validate_json_obj(jc_path)
            except Exception as exc:
                finish(1, {"status": "INVALID_OPT_JSON_CURR", "ran_at_utc": start_iso, "secrets_printed": False},
                       f"FEHLER: Aktuelle {name} ungültig ({exc})")

payload = {
    "status": status,
    "ran_at_utc": start_iso,
    "codes_ref": ref_cnt.get("codes"),
    "codes_curr": curr_cnt.get("codes"),
    "konten_ref": ref_cnt.get("konten"),
    "konten_curr": curr_cnt.get("konten"),
    "lineage_match": not any(i.startswith("LINEAGE_CHANGED:") for i in issues),
    "lohnfreigabe_status": lohn_status,
    "issues": issues,
    "secrets_printed": False,
}

if exit_code == 0:
    msg = (f"HOECHSTSTAND {status} codes={ref_cnt.get('codes','-')}->{curr_cnt.get('codes','-')} "
           f"konten={ref_cnt.get('konten','-')}->{curr_cnt.get('konten','-')} lohnfreigabe={lohn_status}")
else:
    msg = f"RUECKSPRUNG ERKANNT ({','.join(issues)})"
finish(exit_code, payload, msg)
PY

  if [[ -n "$json_out" && -n "$out_tmp" && -s "$out_tmp" ]]; then
    chmod 600 -- "$out_tmp"
    mv -f -- "$out_tmp" "$json_out"
    JSON_TMP=""
  fi
  exit "$rc"
}

# ---------------------------------------------------------------------
#  Dispatch
# ---------------------------------------------------------------------
[[ $# -ge 1 ]] || abbruch_konfig "Unterbefehl fehlt (abholen | repo-pruefen | hoechststand-pruefen)"
SUBCMD="$1"
shift
case "$SUBCMD" in
  abholen) cmd_abholen "$@" ;;
  repo-pruefen) cmd_repo_pruefen "$@" ;;
  hoechststand-pruefen) cmd_hoechststand_pruefen "$@" ;;
  -h|--help) usage; exit 0 ;;
  *) abbruch_konfig "Unbekannter Unterbefehl: $SUBCMD (erlaubt: abholen | repo-pruefen | hoechststand-pruefen)" ;;
esac
