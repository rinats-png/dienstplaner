#!/usr/bin/env bash
# =====================================================================
#  CENTRIC — stündliche Sicherung der Widerrufbücher (BE-3)
#
#  Aufruf:  widerrufbuch-sicherung.sh [--erster-lauf] [KONFIG]
#           KONFIG Vorgabe: ~/.config/centric-sicherung/widerrufbuch.env (Modus 600)
#           --erster-lauf: nur nach Prüfung durch den Betreiber, wenn für
#           RESTIC_HOST kein Snapshot da ist, aber frühere Sicherungen bekannt
#           sind (Exit 5) — z. B. bewusst neues Repository / neue Host-Kennung.
#
#  Eigener Job neben der täglichen Sicherung der Ablage (sicherung-ausser-
#  haus.sh): eigene Konfiguration, PFLICHT: eigenes restic-Repository mit
#  eigenem Passwort (das stündliche `forget --prune`/`check` sperrt das
#  Repository exklusiv — ein gemeinsames Repository ließe die tägliche
#  Sicherung an der Sperre scheitern; der Job verweigert ein Repository, das
#  in der Konfiguration der Ablage steht), eigene Sperre, eigene Statusdatei.
#  restic >= 0.16.0 (für --retry-lock). Gesichert werden
#  NUR die Widerrufbücher und das Löschbuch aus dem Zustandsverzeichnis —
#  zugang-widerrufe.json (E-M6), konto-widerrufe.json (BE-1/BE-2) und
#  loeschungen.json (S-4, Löschbuch) —, nie die Schlüsselepoche (ENTSCHEIDUNG-BE1-BE3.md §3.3, Fußnote 1).
#  Die Bücher enthalten nur HMAC-Kennungen und ein Siegel, keine Namen,
#  keine Codes, keine Prüfwerte.
#
#  Ablauf
#    0. Konfiguration, Sperre (widerrufbuch.lock), Start-Ping
#    1. restic-Repository erreichbar, Passwort passt
#    2. Bücher in die feste Stufe STATUS_VERZEICHNIS/widerrufbuch/stufe kopieren
#    3. letzte gesicherte Kopie zurückholen (Vergleichsstand). Keiner für
#       RESTIC_HOST, aber Snapshots anderer Host-Kennungen oder ein früherer
#       Erfolg in der Statusdatei: NICHT als ersten Lauf behandeln — Exit 5,
#       Status „vergleich-fehlt“ (bewusst übergehen nur mit --erster-lauf)
#    4. Prüfen im Produktionsbild (kein Netz, nur lesend): Siegel beider
#       Bücher; enthält die Stufe alles, was die letzte Sicherung kannte?
#       Sonst „ruecksprung“ (ein älterer, gültig gesiegelter Stand liegt im
#       Zustandsverzeichnis): NICHT sichern — der alte Stand verdrängte sonst
#       den neuen als „letzten“ —, Alarm, /gesund warnt; Abhilfe:
#       widerrufbuch-vereinen (BEREITSTELLUNG.md §5.4).
#    5. restic backup --tag widerrufbuch
#    6. restic forget --keep-last 200 --keep-daily 90 --prune
#    7. Nachweis: restic check, Snapshot-Liste, neuen Snapshot zurückholen —
#       bytegleich mit der Stufe und Siegel gültig
#    8. widerrufbuch-status.json schreiben (ohne Geheimnisse), Erfolgs-Ping
#  Ein Fehler sperrt KEINE Anmeldung: /gesund warnt nur (Prüfung
#  „widerrufbuchsicherung“, CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS).
#
#  Exit-Codes (eindeutig; Status-Feld „code“):
#     0  gut
#     1  Fehler (Kopieren, Prüfwerkzeug, Rückholung weicht ab, …)
#     3  NUR Rücksprung erkannt (nichts gesichert)
#     4  restic gescheitert (jeder Code von restic, auch dessen 3 „Snapshot
#        unvollständig“, und die restic-Zeitgrenze; restic-Code steht im Log)
#     5  Vergleichsstand fehlt (Host-Kennung? siehe Schritt 3; nichts gesichert)
#    75  anderer Lauf aktiv · 78 Konfiguration (auch: Repository der Ablage,
#        restic < 0.16.0) · 124 Zeitgrenze des Prüfcontainers
#  Einrichtung: docs/BETRIEB-SICHERUNG.md §7, docs/acc45/ABNAHME-V4-BE3-WIDERRUFBUCH-SICHERUNG.md
# =====================================================================
set -Eeuo pipefail
umask 077

# shellcheck source=SCRIPTDIR/gemeinsam.sh
. "$(dirname "${BASH_SOURCE[0]}")/gemeinsam.sh"
unset RESTIC_REPOSITORY_FILE

# Aufbewahrung — feste, dokumentierte Werte (nicht je Betrieb, nicht einstellbar).
readonly AUFBEWAHRUNG_LETZTE=200
readonly AUFBEWAHRUNG_TAGE=90
readonly WB_TAG=widerrufbuch
readonly BUECHER=(zugang-widerrufe.json konto-widerrufe.json loeschungen.json)  # S-4: Löschbuch
# Append-Only-Protokolle (JSONL) unter CENTRIC_ZUSTAND: werden mitgesichert und auf Präfix-Rücksprung geprüft.
readonly ZUSATZ_BUECHER=(betreiber-wiederherstellungen.jsonl verlust-eingeloest.jsonl)
# JSON-Mengen-Widerrufbücher unter CENTRIC_ZUSTAND (Objekt mit fassung, generation, eintraege[]):
# nicht append-only JSONL — geprüft auf gültige Struktur, unveränderte Generation und Teilmenge.
readonly JSON_SET_BUECHER=(lohnfreigabe-widerruf.json)
# Optionale Append-Only-Protokolle (JSONL) unter CENTRIC_ZUSTAND (B-1): wenn vorhanden, mitgesichert,
# auf gültiges UTF-8 und JSON-Objekte je nicht-leerer Zeile sowie Präfix-Rücksprung geprüft.
readonly OPTIONALE_APPEND_BUECHER=(widerrufstand-protokoll.jsonl betreiber-wiedererteilungen.jsonl supportzugriff-audit.jsonl op09-zustellreferenz.jsonl)
# Optionale JSON-Zustands-/Ankerdateien unter CENTRIC_ZUSTAND (B-1): wenn vorhanden, mitgesichert und
# auf gültige JSON-Objekte geprüft; bei widerrufstand-hoechststand.json zusätzlich Schema-, Linien- und Monotonieprüfung.
readonly OPTIONALE_JSON_DATEIEN=(widerrufstand-hoechststand.json widerrufstand-sperre.json loeschbuch-ausnahmen.json vertragsstatus-anker.json regelregister-anker.json vertragsannahme-anker.json s9-anker.json)
readonly CODE_RUECKSPRUNG=3
readonly CODE_RESTIC=4
readonly CODE_VERGLEICH_FEHLT=5
# --retry-lock 5m (RETRY_LOCK) und restic >= 0.16.0 (restic_version_pruefen): gemeinsam.sh

ERSTER_LAUF=0
if [[ "${1:-}" == "--erster-lauf" ]]; then
  ERSTER_LAUF=1
  shift
fi
KONFIG="${1:-$HOME/.config/centric-sicherung/widerrufbuch.env}"
konfig_laden "$KONFIG"

START_S="$(date +%s)"
START_ISO="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
SCHRITT="konfiguration"
ERGEBNIS=""          # "" = noch offen, "ok", "gesperrt", "ruecksprung", "vergleich-fehlt"
SNAPSHOT_ID=""
SNAPSHOTS=0
BUECHER_N=0
ZUSATZ_N=0
ZUSATZ_FEHLEND=0
JSON_SET_N=0
JSON_SET_FEHLEND=0
OPT_APPEND_N=0
OPT_APPEND_FEHLEND=0
OPT_JSON_N=0
OPT_JSON_FEHLEND=0
CODES_N=0
KONTEN_N=0
FEHLEND=0
NACHWEIS=""
STATUS_DATEI=""
BACKUP_JSON=""
ARBEIT=""

# beenden wird über trap aufgerufen
# shellcheck disable=SC2317,SC2329
beenden() {
  local code=$?
  trap - EXIT
  set +e
  rm -f -- "${BACKUP_JSON:-}" "${STATUS_DATEI:+${STATUS_DATEI}.kandidat}" "${STATUS_DATEI:+${STATUS_DATEI}.kandidat.neu}" 2>/dev/null
  if [[ -n "$ARBEIT" ]]; then rm -rf -- "${ARBEIT:?}/vorher" "${ARBEIT:?}/nachher" 2>/dev/null; fi
  if [[ "$ERGEBNIS" == "gesperrt" ]]; then pfeffer_env_weg; exit "$CODE_GESPERRT"; fi
  if [[ "$ERGEBNIS" != "ok" ]]; then
    [[ $code -eq 0 ]] && code=1
    # 3 bedeutet ausschließlich „Rücksprung erkannt“ — jede andere 3 wird 1.
    [[ $code -eq $CODE_RUECKSPRUNG && "$ERGEBNIS" != "ruecksprung" ]] && code=1
    local art="fehler"
    [[ "$ERGEBNIS" == "ruecksprung" || "$ERGEBNIS" == "vergleich-fehlt" ]] && art="$ERGEBNIS"
    log "FEHLER: Sicherung der Widerrufbücher abgebrochen in Schritt '$SCHRITT' (Code $code, $art)"
    if [[ -n "$STATUS_DATEI" ]]; then status_schreiben "$art" "$code"; fi
    ping_senden "$ALARM_PING_URL" "/fail" "centric-widerrufbuch: $art in schritt $SCHRITT (code $code)"
  fi
  pfeffer_env_weg   # nach der Statusbereitstellung (status_schreiben): das Siegel braucht den Pfeffer
  log_abschliessen
  exit "$code"
}
trap beenden EXIT

# Letzte erfolgreiche Zeit: bei Erfolg jetzt, sonst aus der bisherigen Statusdatei übernommen.
status_schreiben() {
  local ergebnis="$1" code="${2:-0}" letzte="" host="" dauer=$(($(date +%s) - START_S)) ziel_datei="$STATUS_DATEI"
  if [[ "$ergebnis" == "ok" ]]; then
    letzte="$START_ISO"
    ziel_datei="$STATUS_DATEI.kandidat"
  elif [[ -f "$STATUS_DATEI" ]]; then
    letzte="$(json_text letzte_erfolgreiche <"$STATUS_DATEI" || true)"
  fi
  [[ "$letzte" =~ ^[0-9T:Z-]{0,25}$ ]] || letzte=""
  [[ "${RESTIC_HOST:-}" =~ ^[A-Za-z0-9._-]{1,64}$ ]] && host="$RESTIC_HOST"
  [[ "$code" =~ ^[0-9]{1,3}$ ]] || code=1
  status_ablegen "$ziel_datei" "$(printf '{"art":"widerrufbuch","zeit":"%s","ergebnis":"%s","schritt":"%s","code":%d,"host":"%s","letzte_erfolgreiche":"%s","snapshot_id":"%s","snapshots":%d,"buecher":%d,"eintraege_codes":%d,"eintraege_konten":%d,"fehlend":%d,"nachweis":"%s","dauer_s":%d,"bild":"%s","repo":"%s","getrennt":"%s"}' \
    "$START_ISO" "$ergebnis" "$SCHRITT" "$code" "$host" "$letzte" "$SNAPSHOT_ID" "$SNAPSHOTS" "$BUECHER_N" "$CODES_N" "$KONTEN_N" "$FEHLEND" "$NACHWEIS" "$dauer" "${CENTRIC_PROD_IMAGE##*@}" "$(repo_kennung)" "$GETRENNT")"
  # Für den Dienst: gesiegelte Projektion im Zustandsverzeichnis (gemeinsam.sh). Nach Erfolg zusammen mit den Kopien der Bücher —
  # scheitert das, gilt der Lauf als gescheitert (der Dienst bekäme sonst keinen frischen Status). Erst nach erfolgreicher
  # Veröffentlichung wird die Kandidatendatei atomar auf STATUS_DATEI umbenannt, damit bei einem Fehler die frühere
  # letzte_erfolgreiche erhalten bleibt. Bei einem Fehlerstatus nur bestmöglich: der Fehlschlag selbst darf nicht an der
  # Bereitstellung scheitern.
  if [[ "$ergebnis" == "ok" ]]; then
    if ! status_veroeffentlichen widerrufbuch "$ziel_datei" "$STUFE"; then
      rm -f -- "$ziel_datei"
      SCHRITT="veroeffentlichen"
      return 1
    fi
    mv -f -- "$ziel_datei" "$STATUS_DATEI"
  else
    status_veroeffentlichen widerrufbuch "$STATUS_DATEI" || log "Hinweis: Fehlerstatus nicht für den Dienst veröffentlicht" >&2
  fi
}

# restic für diesen Job: wartet begrenzt auf fremde Sperren (--retry-lock) und
# endet bei JEDEM Fehler von restic mit CODE_RESTIC — so ist restics eigener
# Exit 3 („Snapshot unvollständig“) nie mit „Rücksprung erkannt“ zu verwechseln.
# Gibt CODE_RESTIC ZURÜCK (set -e beendet dann): ein `exit` hier liefe bei
# `restic_wb … >/dev/null` mit umgeleiteter Ausgabe in den EXIT-Trap — das
# Log ginge verloren und der Trap wartete ewig auf tee.
restic_wb() {
  local rc=0 befehl="$1"
  shift
  restic_lauf "$befehl" "${RETRY_LOCK[@]}" "$@" || rc=$?
  if [[ $rc -ne 0 ]]; then
    log "restic $befehl gescheitert (restic-Code $rc) — Job endet mit Code $CODE_RESTIC" >&2
    return "$CODE_RESTIC"
  fi
}

# Pflicht eigenes Repository und eigenes Passwort: eigenes_repository_pruefen (gemeinsam.sh, W63).

# Zahl der Snapshots mit Tag widerrufbuch, Filter optional (z. B. --host X).
# Strenge JSON-Prüfung (wie widerrufbuch-probe.sh): defektes/unerwartetes JSON
# gilt NIE als „0 Snapshots“ (sonst entfiele die Rücksprungprüfung), sondern
# beendet den Lauf fail-closed mit CODE_RESTIC.
snapshots_zaehlen() {
  local liste anzahl rc=0
  liste="$(restic_wb snapshots --json --tag "$WB_TAG" "$@")" || exit "$CODE_RESTIC"
  anzahl="$(printf '%s' "$liste" | python3 -I -c '
import json, sys
raw = sys.stdin.read()
if not raw.strip():
    sys.exit(1)
data = json.loads(raw)
if data is None:
    print(0)
elif isinstance(data, list) and all(isinstance(x, dict) for x in data):
    print(len(data))
else:
    sys.exit(1)
')" || rc=$?
  if ((rc != 0)) || ! [[ "$anzahl" =~ ^[0-9]+$ ]]; then
    log "restic snapshots --json lieferte ungültiges oder unerwartetes JSON — Abbruch (Code $CODE_RESTIC)" >&2
    exit "$CODE_RESTIC"
  fi
  printf '%s\n' "$anzahl"
}

# Zahl hinter <name>= in der Auswertungszeile des Werkzeugs.
zeile_zahl() { sed -n "s/.* $1=\([0-9]*\).*/\1/p" | head -n1; }

# Append-Only-Protokolle (ZUSATZ_BUECHER): fehlt eine früher gesicherte Datei oder
# weicht ihr gesicherter Byte-Präfix ab (Kürzung/Manipulation/Rücksprung), erhöht
# sich ZUSATZ_FEHLEND. Fehlt sie auch im Vergleichsstand (frische Installation),
# ist das kein Fehler.
zusatz_ruecksprung_pruefen() {
  local vorher_verz="$1" aktuell_verz="$2" z prev prev_len
  ZUSATZ_FEHLEND=0
  for z in "${ZUSATZ_BUECHER[@]}"; do
    prev="$(find "$vorher_verz" -type f -name "$z" | head -n1)"
    [[ -n "$prev" ]] || continue
    prev_len="$(wc -c <"$prev" | tr -d ' ')"
    ((prev_len > 0)) || continue
    if [[ ! -f "$aktuell_verz/$z" ]]; then
      log "RÜCKSPRUNG (Zusatzbuch): $z fehlt aktuell, war aber in der letzten Sicherung enthalten"
      ZUSATZ_FEHLEND=$((ZUSATZ_FEHLEND + 1))
      continue
    fi
    local rc=0
    python3 -I -c 'import sys; a=open(sys.argv[1],"rb").read(); b=open(sys.argv[2],"rb").read(len(a)); sys.exit(0 if len(b)==len(a) and b==a else 1)' "$prev" "$aktuell_verz/$z" || rc=$?
    if ((rc == 1)); then
      log "RÜCKSPRUNG (Zusatzbuch): $z ist kürzer oder weicht im gesicherten Präfix ab"
      ZUSATZ_FEHLEND=$((ZUSATZ_FEHLEND + 1))
    elif ((rc != 0)); then
      abbruch_konfig "python3-Präfixprüfung für $z fehlgeschlagen (Exit $rc)"
    fi
  done
}

# JSON-Mengen-Widerrufbücher (JSON_SET_BUECHER, z. B. lohnfreigabe-widerruf.json):
# keine Byte-Präfixprüfung (v1->v2-Aufwertung und Umsortierung sind erlaubt),
# sondern strenge Strukturprüfung (auch ohne Vergleichsstand) sowie
# Generations- und Teilmengenprüfung gegen den Vergleichsstand.
json_set_ruecksprung_pruefen() {
  local vorher_verz="$1" aktuell_verz="$2" j prev curr rc status msg
  JSON_SET_FEHLEND=0
  for j in "${JSON_SET_BUECHER[@]}"; do
    prev=""
    if [[ -n "$vorher_verz" ]]; then
      prev="$(find "$vorher_verz" -type f -name "$j" | head -n1)"
    fi
    curr="$aktuell_verz/$j"
    [[ -f "$curr" ]] || curr=""
    [[ -n "$prev" || -n "$curr" ]] || continue
    rc=0
    status="$(python3 -I - "$prev" "$curr" <<'PY'
import json, re, sys

GEN_RE = re.compile(r"^g-[0-9a-f]{16}$")

def reject_const(val):
    raise ValueError(f"ungültige JSON-Konstante: {val}")

def load_book(path):
    with open(path, "r", encoding="utf-8") as fh:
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

prev_path, curr_path = sys.argv[1], sys.argv[2]

if prev_path:
    try:
        prev_gen, prev_entries = load_book(prev_path)
    except Exception as exc:
        print(f"INVALID_PREV:{exc}")
        sys.exit(2)
else:
    prev_gen, prev_entries = None, None

if not curr_path:
    if prev_entries or prev_gen is not None:
        print("MISSING")
        sys.exit(3)
    print("OK")
    sys.exit(0)

try:
    curr_gen, curr_entries = load_book(curr_path)
except Exception as exc:
    print(f"INVALID_CURR:{exc}")
    sys.exit(2)

if prev_path:
    if prev_gen is not None and curr_gen != prev_gen:
        print("GEN_CHANGED")
        sys.exit(3)
    missing = len(prev_entries - curr_entries)
    if missing > 0:
        print(f"DROPPED:{missing}")
        sys.exit(3)

print("OK")
PY
)" || rc=$?
    case "$rc" in
      0) ;;
      3)
        case "$status" in
          MISSING)
            log "RÜCKSPRUNG (JSON-Mengenbuch): $j fehlt aktuell, war aber in der letzten Sicherung enthalten"
            JSON_SET_FEHLEND=$((JSON_SET_FEHLEND + 1))
            ;;
          GEN_CHANGED)
            log "RÜCKSPRUNG (JSON-Mengenbuch): $j hat die Generation gewechselt — möglicher Rücksprung/Hostverlust"
            JSON_SET_FEHLEND=$((JSON_SET_FEHLEND + 1))
            ;;
          DROPPED:*)
            msg="${status#DROPPED:}"
            log "RÜCKSPRUNG (JSON-Mengenbuch): $j verliert $msg Eintrag/Einträge gegenüber der letzten Sicherung"
            JSON_SET_FEHLEND=$((JSON_SET_FEHLEND + 1))
            ;;
          *)
            log "Prüfung des JSON-Mengenbuchs $j gescheitert (unerwarteter Status: $status)"
            return 2
            ;;
        esac
        ;;
      2)
        log "JSON-Mengenbuch $j beschädigt oder ungültig (${status}) — es wird NICHT gesichert"
        return 2
        ;;
      *)
        abbruch_konfig "python3-Prüfung für $j fehlgeschlagen (Exit $rc)"
        ;;
    esac
  done
}

# Optionale Append-Only-Protokolle (OPTIONALE_APPEND_BUECHER): wenn vorhanden, werden gültiges UTF-8
# und JSON-Objekte je nicht-leerer Zeile geprüft; fehlt eine früher gesicherte nicht-leere Datei oder
# weicht ihr Byte-Präfix ab (Kürzung/Manipulation/Rücksprung), steigt OPT_APPEND_FEHLEND.
opt_append_ruecksprung_pruefen() {
  local vorher_verz="$1" aktuell_verz="$2" f prev curr rc status
  OPT_APPEND_FEHLEND=0
  for f in "${OPTIONALE_APPEND_BUECHER[@]}"; do
    prev=""
    if [[ -n "$vorher_verz" ]]; then
      prev="$(find "$vorher_verz" \( -type f -o -type l \) -name "$f" | head -n1)"
    fi
    if [[ -n "$prev" && -L "$prev" ]]; then
      log "Optionales Append-Only-Protokoll $f im Vergleichsstand ist ein Symlink — Abbruch"
      return 2
    fi
    curr="$aktuell_verz/$f"
    if [[ -L "$curr" ]]; then
      log "Optionales Append-Only-Protokoll $f ist ein Symlink — Abbruch"
      return 2
    fi
    [[ -f "$curr" ]] || curr=""
    [[ -n "$prev" || -n "$curr" ]] || continue
    rc=0
    status="$(python3 -I - "$prev" "$curr" <<'PY'
import json, sys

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

prev_path, curr_path = sys.argv[1], sys.argv[2]
prev_raw = None
curr_raw = None

if prev_path:
    with open(prev_path, "rb") as fh:
        prev_raw = fh.read()
    try:
        validate_jsonl_bytes(prev_raw)
    except Exception as exc:
        print(f"INVALID_PREV:{exc}")
        sys.exit(2)

if curr_path:
    with open(curr_path, "rb") as fh:
        curr_raw = fh.read()

if prev_raw:
    if curr_raw is None:
        print("MISSING")
        sys.exit(3)
    if len(curr_raw) < len(prev_raw) or curr_raw[:len(prev_raw)] != prev_raw:
        print("PREFIX_MISMATCH")
        sys.exit(3)

if curr_raw is not None:
    try:
        validate_jsonl_bytes(curr_raw)
    except Exception as exc:
        print(f"INVALID_CURR:{exc}")
        sys.exit(2)

print("OK")
PY
)" || rc=$?
    case "$rc" in
      0) ;;
      3)
        case "$status" in
          MISSING)
            log "RÜCKSPRUNG (optionales Append-Only-Protokoll): $f fehlt aktuell, war aber in der letzten Sicherung enthalten"
            OPT_APPEND_FEHLEND=$((OPT_APPEND_FEHLEND + 1))
            ;;
          PREFIX_MISMATCH)
            log "RÜCKSPRUNG (optionales Append-Only-Protokoll): $f ist kürzer oder weicht im gesicherten Präfix ab"
            OPT_APPEND_FEHLEND=$((OPT_APPEND_FEHLEND + 1))
            ;;
          *)
            log "Prüfung des optionalen Append-Only-Protokolls $f gescheitert (unerwarteter Status: $status)"
            return 2
            ;;
        esac
        ;;
      2)
        log "Optionales Append-Only-Protokoll $f beschädigt oder ungültig (${status}) — es wird NICHT gesichert"
        return 2
        ;;
      *)
        abbruch_konfig "python3-Prüfung für $f fehlgeschlagen (Exit $rc)"
        ;;
    esac
  done
}

# Optionale JSON-Zustands-/Ankerdateien (OPTIONALE_JSON_DATEIEN): wenn vorhanden, wird ein gültiges
# JSON-Objekt geprüft; bei widerrufstand-hoechststand.json zusätzlich Schema-, Linien- und
# Monotonieprüfung gegen den Vergleichsstand (server/lib/widerrufstand.mjs).
opt_json_ruecksprung_pruefen() {
  local vorher_verz="$1" aktuell_verz="$2" j prev curr rc status
  OPT_JSON_FEHLEND=0
  for j in "${OPTIONALE_JSON_DATEIEN[@]}"; do
    prev=""
    if [[ -n "$vorher_verz" ]]; then
      prev="$(find "$vorher_verz" \( -type f -o -type l \) -name "$j" | head -n1)"
    fi
    if [[ -n "$prev" && -L "$prev" ]]; then
      log "Optionale JSON-Datei $j im Vergleichsstand ist ein Symlink — Abbruch"
      return 2
    fi
    curr="$aktuell_verz/$j"
    if [[ -L "$curr" ]]; then
      log "Optionale JSON-Datei $j ist ein Symlink — Abbruch"
      return 2
    fi
    [[ -f "$curr" ]] || curr=""
    [[ -n "$prev" || -n "$curr" ]] || continue
    rc=0
    status="$(python3 -I - "$j" "$prev" "$curr" <<'PY'
import json, sys

def reject_const(val):
    raise ValueError(f"ungültige JSON-Konstante: {val}")

def load_obj(path):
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
    return data

def parse_hwm(data):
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

name, prev_path, curr_path = sys.argv[1], sys.argv[2], sys.argv[3]
is_hwm = name == "widerrufstand-hoechststand.json"

if prev_path:
    try:
        prev_obj = load_obj(prev_path)
        prev_lin, prev_cnt = parse_hwm(prev_obj) if is_hwm else ({}, {})
    except Exception as exc:
        print(f"INVALID_PREV:{exc}")
        sys.exit(2)
else:
    prev_lin, prev_cnt = {}, {}

if curr_path:
    try:
        curr_obj = load_obj(curr_path)
        curr_lin, curr_cnt = parse_hwm(curr_obj) if is_hwm else ({}, {})
    except Exception as exc:
        print(f"INVALID_CURR:{exc}")
        sys.exit(2)
else:
    if is_hwm and (prev_lin or prev_cnt):
        print("HWM_MISSING")
        sys.exit(3)
    print("OK")
    sys.exit(0)

if is_hwm and prev_path:
    for art in ("codes", "konten"):
        if art in prev_lin and curr_lin.get(art) != prev_lin[art]:
            print(f"HWM_LINEAGE_CHANGED:{art}")
            sys.exit(3)
        if art in prev_cnt and (art not in curr_cnt or curr_cnt[art] < prev_cnt[art]):
            print(f"HWM_REGRESSION:{art}")
            sys.exit(3)

print("OK")
PY
)" || rc=$?
    case "$rc" in
      0) ;;
      3)
        case "$status" in
          HWM_MISSING)
            log "RÜCKSPRUNG (Höchststand-Spiegel): $j fehlt aktuell, war aber in der letzten Sicherung enthalten"
            OPT_JSON_FEHLEND=$((OPT_JSON_FEHLEND + 1))
            ;;
          HWM_LINEAGE_CHANGED:*)
            log "RÜCKSPRUNG (Höchststand-Spiegel): $j hat die Buchlinie gewechselt (${status#HWM_LINEAGE_CHANGED:})"
            OPT_JSON_FEHLEND=$((OPT_JSON_FEHLEND + 1))
            ;;
          HWM_REGRESSION:*)
            log "RÜCKSPRUNG (Höchststand-Spiegel): $j ist kleiner geworden oder unvollständig (${status#HWM_REGRESSION:})"
            OPT_JSON_FEHLEND=$((OPT_JSON_FEHLEND + 1))
            ;;
          *)
            log "Prüfung der optionalen JSON-Datei $j gescheitert (unerwarteter Status: $status)"
            return 2
            ;;
        esac
        ;;
      2)
        log "Optionale JSON-Datei $j beschädigt oder ungültig (${status}) — es wird NICHT gesichert"
        return 2
        ;;
      *)
        abbruch_konfig "python3-Prüfung für $j fehlgeschlagen (Exit $rc)"
        ;;
    esac
  done
}

konfig_pruefen
command -v python3 >/dev/null 2>&1 || abbruch_konfig "python3 nicht gefunden"
: "${CENTRIC_ZUSTAND_PFAD:=$(dirname "$CENTRIC_DATEN_PFAD")/zustand}"
[[ -d "$CENTRIC_ZUSTAND_PFAD" ]] || abbruch_konfig "CENTRIC_ZUSTAND_PFAD ist kein Verzeichnis: $CENTRIC_ZUSTAND_PFAD"
ZUSTAND_ECHT="$(realpath -e "$CENTRIC_ZUSTAND_PFAD")"
DATEN_ECHT="$(realpath -e "$CENTRIC_DATEN_PFAD")"
[[ "$ZUSTAND_ECHT" != "$DATEN_ECHT" && "$ZUSTAND_ECHT" != "$DATEN_ECHT/"* && "$DATEN_ECHT" != "$ZUSTAND_ECHT/"* ]] ||
  abbruch_konfig "Zustandsverzeichnis und Datenverzeichnis überlappen — das Widerrufbuch rollte mit den Daten zurück"
ARBEIT="$(realpath -m "$STATUS_VERZEICHNIS/widerrufbuch")"
[[ "$ARBEIT" != "$ZUSTAND_ECHT" && "$ARBEIT" != "$ZUSTAND_ECHT/"* ]] ||
  abbruch_konfig "STATUS_VERZEICHNIS liegt im Zustandsverzeichnis — dort wird nichts abgelegt"
STATUS_DATEI="$STATUS_VERZEICHNIS/widerrufbuch-status.json"
STUFE="$ARBEIT/stufe"
VORHER="$ARBEIT/vorher"
NACHHER="$ARBEIT/nachher"
# Eigene Sperre: läuft die tägliche Sicherung der Ablage lange, wird dieser Job nicht abgewiesen.
SPERRDATEI="$STATUS_VERZEICHNIS/widerrufbuch.lock"

SCHRITT="sperre"
if ! sperre_nehmen; then ERGEBNIS="gesperrt"; exit "$CODE_GESPERRT"; fi

LOG="$STATUS_VERZEICHNIS/log/widerrufbuch-$(date -u +%Y%m%dT%H%M%SZ).log"
log_umleiten "$LOG"
logs_ausduennen
log "Sicherung der Widerrufbücher beginnt (Bild ${CENTRIC_PROD_IMAGE##*@}, Host-Kennung $RESTIC_HOST)"
ping_senden "$ALARM_PING_URL" "/start" || true

# Pfeffer für das Siegel der Statusbereitstellung und die Prüfwerkzeuge: früh, damit auch ein Fehlerstatus veröffentlicht wird.
SCHRITT="pfeffer"
pfeffer_env_anlegen

# --- 0b. eigenes Repository (Pflicht), restic-Version -------------------
SCHRITT="konfiguration"
eigenes_repository_pruefen "$KONFIG"
SCHRITT="restic-version"
restic_version_pruefen

# --- 1. Repository erreichbar und Passwort richtig? --------------------
SCHRITT="repository-zugang"
restic_wb cat config >/dev/null
log "restic-Repository erreichbar, Passwort passt"

# --- 2. Bücher in die Stufe kopieren ------------------------------------
# Feste Stufe: gleicher Pfad in jedem Snapshot. Die Bücher werden vom
# Server nur atomar ersetzt (Umbenennen) — cp liest einen ganzen Stand.
SCHRITT="kopieren"
mkdir -p "$ARBEIT"
chmod 700 "$ARBEIT"
rm -rf -- "${STUFE:?}" "${VORHER:?}" "${NACHHER:?}"
mkdir -m 700 "$STUFE" "$VORHER" "$NACHHER"
for b in "${BUECHER[@]}"; do
  if [[ -f "$CENTRIC_ZUSTAND_PFAD/$b" ]]; then
    cp -- "$CENTRIC_ZUSTAND_PFAD/$b" "$STUFE/$b"
    BUECHER_N=$((BUECHER_N + 1))
  else
    log "Hinweis: $b fehlt im Zustandsverzeichnis"
  fi
done
for z in "${ZUSATZ_BUECHER[@]}"; do
  if [[ -f "$CENTRIC_ZUSTAND_PFAD/$z" ]]; then
    cp -- "$CENTRIC_ZUSTAND_PFAD/$z" "$STUFE/$z"
    ZUSATZ_N=$((ZUSATZ_N + 1))
  else
    log "Hinweis: Zusatzbuch $z fehlt noch im Zustandsverzeichnis (noch nicht initialisiert)"
  fi
done
for j in "${JSON_SET_BUECHER[@]}"; do
  if [[ -f "$CENTRIC_ZUSTAND_PFAD/$j" ]]; then
    cp -- "$CENTRIC_ZUSTAND_PFAD/$j" "$STUFE/$j"
    JSON_SET_N=$((JSON_SET_N + 1))
  else
    log "Hinweis: JSON-Mengenbuch $j fehlt noch im Zustandsverzeichnis (noch nicht initialisiert)"
  fi
done
for f in "${OPTIONALE_APPEND_BUECHER[@]}"; do
  if [[ -L "$CENTRIC_ZUSTAND_PFAD/$f" ]]; then
    log "FEHLER: Optionales Append-Only-Protokoll $f im Zustandsverzeichnis ist ein Symlink — Abbruch (Code 2)"
    exit 2
  elif [[ -f "$CENTRIC_ZUSTAND_PFAD/$f" ]]; then
    cp -- "$CENTRIC_ZUSTAND_PFAD/$f" "$STUFE/$f"
    OPT_APPEND_N=$((OPT_APPEND_N + 1))
  else
    log "Hinweis: Optionales Append-Only-Protokoll $f fehlt noch im Zustandsverzeichnis (noch nicht angelegt)"
  fi
done
for j in "${OPTIONALE_JSON_DATEIEN[@]}"; do
  if [[ -L "$CENTRIC_ZUSTAND_PFAD/$j" ]]; then
    log "FEHLER: Optionale JSON-Datei $j im Zustandsverzeichnis ist ein Symlink — Abbruch (Code 2)"
    exit 2
  elif [[ -f "$CENTRIC_ZUSTAND_PFAD/$j" ]]; then
    cp -- "$CENTRIC_ZUSTAND_PFAD/$j" "$STUFE/$j"
    OPT_JSON_N=$((OPT_JSON_N + 1))
  else
    log "Hinweis: Optionale JSON-Datei $j fehlt noch im Zustandsverzeichnis (noch nicht angelegt)"
  fi
done
((BUECHER_N > 0)) || { log "Kein Widerrufbuch in $CENTRIC_ZUSTAND_PFAD — läuft der Server mit diesem Zustandsverzeichnis?"; exit 1; }

# --- 3. letzte gesicherte Kopie (Vergleichsstand) ------------------------
SCHRITT="vergleichsstand"
SNAPSHOTS="$(snapshots_zaehlen --host "$RESTIC_HOST")" || exit "$CODE_RESTIC"
if ((SNAPSHOTS > 0)); then
  restic_wb restore latest --host "$RESTIC_HOST" --tag "$WB_TAG" --target "$VORHER" >/dev/null
  log "Vergleichsstand: letzte von $SNAPSHOTS Sicherungen zurückgeholt"
  ((ERSTER_LAUF == 0)) || log "Hinweis: --erster-lauf ohne Wirkung — es gibt einen Vergleichsstand"
else
  # Kein Snapshot für diese Host-Kennung. Nur ein ECHTER erster Lauf darf ohne
  # Rücksprungprüfung sichern: andere Host-Kennungen im Repository oder ein
  # früherer Erfolg (Statusdatei, außerhalb von restic) sprechen dagegen.
  ALLE="$(snapshots_zaehlen)" || exit "$CODE_RESTIC"
  FRUEHER_OK="" FRUEHER_HOST="" FRUEHER_N=0
  if [[ -f "$STATUS_DATEI" ]]; then
    FRUEHER_OK="$(json_text letzte_erfolgreiche <"$STATUS_DATEI" || true)"
    FRUEHER_HOST="$(json_text host <"$STATUS_DATEI" || true)"
    FRUEHER_N="$(json_zahl snapshots <"$STATUS_DATEI" || true)"
  fi
  [[ "$FRUEHER_N" =~ ^[0-9]+$ ]] || FRUEHER_N=0
  [[ "$FRUEHER_HOST" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || FRUEHER_HOST="unbekannt"
  if ((ALLE > 0)) || [[ -n "$FRUEHER_OK" ]] || ((FRUEHER_N > 0)); then
    log "WARNUNG: kein Snapshot für Host-Kennung '$RESTIC_HOST', aber $ALLE Snapshot(s) mit Tag $WB_TAG insgesamt; frühere Statusdatei: letzte erfolgreiche '${FRUEHER_OK:-keine}', Host-Kennung '$FRUEHER_HOST', $FRUEHER_N Snapshot(s)."
    if ((ERSTER_LAUF == 0)); then
      ERGEBNIS="vergleich-fehlt"
      log "Ohne Vergleichsstand ist keine Rücksprungprüfung möglich — es wird NICHT gesichert (Code $CODE_VERGLEICH_FEHLT)."
      log "Abhilfe: RESTIC_HOST auf die bisherige Kennung setzen; nur wenn bewusst neu begonnen wird (Betreiber prüft, BETRIEB-SICHERUNG.md §7): widerrufbuch-sicherung.sh --erster-lauf"
      exit "$CODE_VERGLEICH_FEHLT"
    fi
    log "--erster-lauf: vom Betreiber bestätigt — Lauf ohne Vergleichsstand"
  else
    log "Vergleichsstand: noch keine Sicherung (erster Lauf)"
  fi
fi

# --- 4. prüfen: Siegel, Herkunft, nichts verloren ------------------------
SCHRITT="pruefen"
PRUEF_VOL=(-v "$STUFE:/buch:ro")
PRUEF_ARGS=(--zustand /buch)
if ((SNAPSHOTS > 0)); then
  PRUEF_VOL+=(-v "$VORHER:/vorher:ro")
  PRUEF_ARGS+=(--vorher /vorher)
fi
RC=0
AUSGABE="$(im_bild "${PRUEF_VOL[@]}" -- werkzeug/ablage-sicherung.mjs widerrufbuch-pruefen "${PRUEF_ARGS[@]}")" || RC=$?
printf '%s\n' "$AUSGABE"
ZEILE="$(printf '%s\n' "$AUSGABE" | grep '^WIDERRUFBUCH-PRUEFUNG ' | tail -n1 || true)"
CODES_N="$(printf '%s\n' "$ZEILE" | zeile_zahl codes)"
KONTEN_N="$(printf '%s\n' "$ZEILE" | zeile_zahl konten)"
FEHLEND="$(printf '%s\n' "$ZEILE" | zeile_zahl fehlend)"
: "${CODES_N:=0}" "${KONTEN_N:=0}" "${FEHLEND:=0}"
if [[ $RC -eq $CODE_RUECKSPRUNG ]]; then
  ERGEBNIS="ruecksprung"
  log "RÜCKSPRUNG ERKANNT: $FEHLEND Einträge der letzten Sicherung fehlen im Widerrufbuch. Es wird NICHT gesichert."
  log "Abhilfe: Server stoppen, letzte Sicherung zurückholen, widerrufbuch-vereinen (BEREITSTELLUNG.md §5.4)."
  exit "$CODE_RUECKSPRUNG"
fi
[[ $RC -eq 0 && -n "$ZEILE" ]] || { log "Prüfung der Widerrufbücher gescheitert (Code $RC) — beschädigt, fremd oder Pfeffer falsch?"; exit "$(( RC == 0 ? 1 : RC ))"; }
if ((SNAPSHOTS > 0)); then
  zusatz_ruecksprung_pruefen "$VORHER" "$STUFE"
fi
JS_RC=0
if ((SNAPSHOTS > 0)); then
  json_set_ruecksprung_pruefen "$VORHER" "$STUFE" || JS_RC=$?
else
  json_set_ruecksprung_pruefen "" "$STUFE" || JS_RC=$?
fi
if ((JS_RC != 0)); then
  log "Prüfung der JSON-Mengenbücher gescheitert (Code $JS_RC) — beschädigt oder ungültig?"
  exit "$JS_RC"
fi
OA_RC=0
if ((SNAPSHOTS > 0)); then
  opt_append_ruecksprung_pruefen "$VORHER" "$STUFE" || OA_RC=$?
else
  opt_append_ruecksprung_pruefen "" "$STUFE" || OA_RC=$?
fi
if ((OA_RC != 0)); then
  log "Prüfung der optionalen Append-Only-Protokolle gescheitert (Code $OA_RC) — beschädigt oder ungültig?"
  exit "$OA_RC"
fi
OJ_RC=0
if ((SNAPSHOTS > 0)); then
  opt_json_ruecksprung_pruefen "$VORHER" "$STUFE" || OJ_RC=$?
else
  opt_json_ruecksprung_pruefen "" "$STUFE" || OJ_RC=$?
fi
if ((OJ_RC != 0)); then
  log "Prüfung der optionalen JSON-Dateien gescheitert (Code $OJ_RC) — beschädigt oder ungültig?"
  exit "$OJ_RC"
fi
if ((ZUSATZ_FEHLEND > 0 || JSON_SET_FEHLEND > 0 || OPT_APPEND_FEHLEND > 0 || OPT_JSON_FEHLEND > 0)); then
  FEHLEND=$((FEHLEND + ZUSATZ_FEHLEND + JSON_SET_FEHLEND + OPT_APPEND_FEHLEND + OPT_JSON_FEHLEND))
  ERGEBNIS="ruecksprung"
  ((ZUSATZ_FEHLEND == 0)) || log "RÜCKSPRUNG ERKANNT: $ZUSATZ_FEHLEND Append-Only-Zusatzbücher fehlen, sind kürzer oder weichen im gesicherten Präfix ab. Es wird NICHT gesichert."
  ((JSON_SET_FEHLEND == 0)) || log "RÜCKSPRUNG ERKANNT: $JSON_SET_FEHLEND JSON-Mengenbücher fehlen, haben die Generation gewechselt oder Einträge verloren. Es wird NICHT gesichert."
  ((OPT_APPEND_FEHLEND == 0)) || log "RÜCKSPRUNG ERKANNT: $OPT_APPEND_FEHLEND optionale Append-Only-Protokolle fehlen, sind kürzer oder weichen im gesicherten Präfix ab. Es wird NICHT gesichert."
  ((OPT_JSON_FEHLEND == 0)) || log "RÜCKSPRUNG ERKANNT: $OPT_JSON_FEHLEND optionale JSON-Zustandsdatei(en) fehlen oder weisen einen Höchststand-/Linienrücksprung auf. Es wird NICHT gesichert."
  exit "$CODE_RUECKSPRUNG"
fi
log "Siegel gültig: $BUECHER_N Bücher (+ $ZUSATZ_N Zusatzbücher, $JSON_SET_N JSON-Mengenbücher, $OPT_APPEND_N optionale Append-Only-Protokolle, $OPT_JSON_N optionale JSON-Dateien), $CODES_N Einträge (Codes), $KONTEN_N Einträge (Konten), nichts verloren"

# --- 5. restic backup -----------------------------------------------------
SCHRITT="restic-backup"
BACKUP_JSON="$(mktemp "$STATUS_VERZEICHNIS/.wb-backup-XXXXXX")"
restic_wb backup --json --host "$RESTIC_HOST" --tag "$WB_TAG" "$STUFE" >"$BACKUP_JSON"
ZUSAMMENFASSUNG="$(grep '"message_type":"summary"' "$BACKUP_JSON" | tail -n1 || true)"
SNAPSHOT_ID="$(printf '%s' "$ZUSAMMENFASSUNG" | json_text snapshot_id)"
[[ "$SNAPSHOT_ID" =~ ^[0-9a-f]{8,64}$ ]] || { log "restic meldete keinen Snapshot"; exit 1; }
log "restic-Snapshot $SNAPSHOT_ID angelegt"

# --- 6. Aufbewahrung -------------------------------------------------------
SCHRITT="restic-forget"
restic_wb forget --host "$RESTIC_HOST" --tag "$WB_TAG" --group-by host \
  --keep-last "$AUFBEWAHRUNG_LETZTE" --keep-daily "$AUFBEWAHRUNG_TAGE" --prune

# --- 7. Nachweis: Repository, Liste, zurückholen und gegenprüfen ---------
SCHRITT="restic-check"
restic_wb check --read-data-subset "$CHECK_ANTEIL"
SCHRITT="snapshot-liste"
SNAPSHOTS="$(snapshots_zaehlen --host "$RESTIC_HOST")" || exit "$CODE_RESTIC"
[[ "$SNAPSHOTS" -ge 1 ]] || { log "Snapshot-Liste leer"; exit 1; }
SCHRITT="rueckholung"
restic_wb restore "$SNAPSHOT_ID" --target "$NACHHER" >/dev/null
for b in "${BUECHER[@]}" "${ZUSATZ_BUECHER[@]}" "${JSON_SET_BUECHER[@]}" "${OPTIONALE_APPEND_BUECHER[@]}" "${OPTIONALE_JSON_DATEIEN[@]}"; do
  [[ -f "$STUFE/$b" ]] || continue
  ZURUECK="$(find "$NACHHER" -type f -name "$b" | head -n1)"
  if [[ -z "$ZURUECK" ]] || ! cmp -s -- "$STUFE/$b" "$ZURUECK"; then
    log "Zurückgeholte Kopie von $b fehlt oder weicht ab"
    exit 1
  fi
done
SCHRITT="rueckholung-siegel"
RC=0
im_bild -v "$STUFE:/buch:ro" -v "$NACHHER:/nachher:ro" -- \
  werkzeug/ablage-sicherung.mjs widerrufbuch-pruefen --zustand /buch --vorher /nachher >/dev/null || RC=$?
[[ $RC -eq 0 ]] || { log "Siegelprüfung der zurückgeholten Kopie gescheitert (Code $RC)"; exit "$(( RC == CODE_RUECKSPRUNG ? 1 : RC ))"; }
NACHWEIS="check+liste+rueckholung+siegel"
# W13 (b): Kopie der eben gesicherten Bücher neben die Statusdatei — der Server prüft beim Start und in /gesund, ob im
# Zustand Einträge davon fehlen (Rücksprung des Zustands, fail-closed). Nur HMAC-Kennungen; atomar ersetzt.
SCHRITT="letzte-kopie"
LETZTE="$STATUS_VERZEICHNIS/widerrufbuch-letzte"
# W13 L-1: Das Verzeichnis bleibt bestehen; jedes Buch wird einzeln per rename(2) ersetzt (atomar je Datei) — der
# Server sieht nie ein fehlendes Verzeichnis oder eine halbe Datei. Ein Buch der Kopie, das nicht mehr gesichert wird,
# bleibt liegen (eine ältere gültige Kopie ist nie ein falscher Befund, nur ein schwächerer).
# W42: ohne -p (SC2174: -m gälte nur für die tiefste Ebene); STATUS_VERZEICHNIS legt konfig_pruefen an.
[[ -d "$LETZTE" ]] || mkdir -m 700 -- "$LETZTE"
for b in "${BUECHER[@]}" "${ZUSATZ_BUECHER[@]}" "${JSON_SET_BUECHER[@]}" "${OPTIONALE_APPEND_BUECHER[@]}" "${OPTIONALE_JSON_DATEIEN[@]}"; do
  if [[ -f "$STUFE/$b" ]]; then
    install -m 600 -- "$STUFE/$b" "$LETZTE/.$b.neu"
    mv -f -T -- "$LETZTE/.$b.neu" "$LETZTE/$b"
  fi
done
log "Nachweis: restic check bestanden, $SNAPSHOTS Sicherungen, Snapshot $SNAPSHOT_ID zurückgeholt, bytegleich, Siegel gültig"

# --- 8. Status und Erfolgs-Ping ------------------------------------------
SCHRITT="fertig"
status_schreiben "ok" 0   # schreibt die Statusdatei und veröffentlicht die gesiegelte Projektion samt Kopien (scheitert beides → Fehlerlauf)
ERGEBNIS="ok"
log "Sicherung der Widerrufbücher vollständig: Snapshot $SNAPSHOT_ID, $(($(date +%s) - START_S)) s"
ping_senden "$ALARM_PING_URL" "" "centric-widerrufbuch ok: snapshot $SNAPSHOT_ID, $BUECHER_N buecher" ||
  log "WARNUNG: Erfolgs-Ping fehlgeschlagen — der Totmannschalter wird Alarm geben"
exit 0
