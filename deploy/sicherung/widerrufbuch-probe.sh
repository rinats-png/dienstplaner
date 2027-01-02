#!/usr/bin/env bash
# =====================================================================
#  CENTRIC — Wiederherstellungsprobe der Widerrufbücher (BE-3, monatlich)
#
#  Aufruf:  widerrufbuch-probe.sh [--alt ID] [KONFIG]
#           KONFIG Vorgabe: ~/.config/centric-sicherung/widerrufbuch.env (Modus 600,
#           dieselbe Datei wie widerrufbuch-sicherung.sh — eigenes Repository)
#           --alt ID: Vergleichs-Snapshot für die Gegenprobe (Vorgabe: der
#           älteste Snapshot der Host-Kennung)
#
#  Ergänzt den stündlichen Job, ersetzt ihn nicht. Der Job prüft bei jedem
#  Lauf nur den NEUESTEN Snapshot (zurückholen, bytegleich, Siegel) und liest
#  mit `check` nur einen Anteil. Diese Probe weist unabhängig davon nach:
#    1. restic check --read-data: das GANZE Repository ist lesbar
#    2. neuester und Vergleichs-Snapshot lassen sich in leere Temp-Ordner
#       zurückholen; Prüfsummen (sha256) beider Stände im Log und in der
#       Statusdatei; neuester Stand bytegleich mit der Stufe des letzten
#       erfolgreichen Jobs (falls dessen Snapshot der neueste ist)
#    3. Siegel gültig, und das LAUFENDE Widerrufbuch (Kopie der beiden Bücher,
#       nie das ganze Zustandsverzeichnis) enthält alles aus dem neuesten
#       Snapshot — sonst Rücksprung seit der letzten Sicherung: Exit 3, Alarm
#    4. Rollback-Gegenprobe: der ältere Snapshot wird als „aktueller“ Stand
#       gegen den neuesten geprüft. Unterscheiden sie sich, MUSS das Werkzeug
#       einen Rücksprung melden (Code 3) — Beleg, dass die Erkennung mit den
#       echten, gesicherten Daten greift. Gleicher Inhalt: „nicht
#       aussagekräftig“ (Hinweis, kein Fehler).
#  Nichts davon schreibt in das Zustandsverzeichnis, die Daten oder das
#  Repository (kein backup, kein forget). Sperre: dieselbe wie der Job
#  (widerrufbuch.lock), damit kein forget --prune Snapshots während der
#  Probe entfernt.
#
#  Exit-Codes: 0 gut · 1 Fehler (Werkzeug, Abweichung zur Stufe, kein
#  Snapshot) · 3 Rücksprung im laufenden Buch · 4 restic gescheitert ·
#  75 anderer Lauf · 78 Konfiguration (auch restic < 0.16.0, wie der Job; W63:
#  Repository, Passwortdatei oder Passwort gleich dem der Ablage, Passwort gleich K)
#  Reihenfolge: Die Ausgabe von `restic snapshots --json` wird NICHT als sortiert
#  angenommen. Neuester und ältester Snapshot werden über das Feld "time"
#  bestimmt (Nanosekunden seit 1970, also auch über Zeitzonen/Sommerzeit
#  hinweg). Unlesbare Zeiten, ein nicht eindeutiger neuester Stand oder ein
#  Vergleichsstand, der nicht älter ist als der neueste, beenden mit Exit 1.
#  Meldet der letzte Job „ok“, muss sein Snapshot der neueste sein (sonst Exit 1).
#  Einrichtung: docs/BETRIEB-SICHERUNG.md §7, docs/acc45/INFRA-VORBEREITUNG-STAGING-BACKUP.md
# =====================================================================
set -Eeuo pipefail
umask 077

# shellcheck source=SCRIPTDIR/gemeinsam.sh
. "$(dirname "${BASH_SOURCE[0]}")/gemeinsam.sh"

readonly WB_TAG=widerrufbuch
readonly BUECHER=(zugang-widerrufe.json konto-widerrufe.json loeschungen.json)  # W63: wie der Job, mit Löschbuch (S-4)
# Append-Only-Protokolle (JSONL) unter CENTRIC_ZUSTAND: werden wie im Job auf Präfix-Rücksprung geprüft.
readonly ZUSATZ_BUECHER=(betreiber-wiederherstellungen.jsonl verlust-eingeloest.jsonl)
# JSON-Mengen-Widerrufbücher unter CENTRIC_ZUSTAND (wie widerrufbuch-sicherung.sh: Struktur, Generation, Teilmenge).
readonly JSON_SET_BUECHER=(lohnfreigabe-widerruf.json)
# Optionale Append-Only-Protokolle (JSONL) unter CENTRIC_ZUSTAND (B-1, wie widerrufbuch-sicherung.sh).
readonly OPTIONALE_APPEND_BUECHER=(widerrufstand-protokoll.jsonl betreiber-wiedererteilungen.jsonl supportzugriff-audit.jsonl op09-zustellreferenz.jsonl)
# Optionale JSON-Zustands-/Ankerdateien unter CENTRIC_ZUSTAND (B-1, wie widerrufbuch-sicherung.sh).
readonly OPTIONALE_JSON_DATEIEN=(widerrufstand-hoechststand.json widerrufstand-sperre.json loeschbuch-ausnahmen.json vertragsstatus-anker.json regelregister-anker.json vertragsannahme-anker.json s9-anker.json)
readonly CODE_RUECKSPRUNG=3
readonly CODE_RESTIC=4

ALT_WUNSCH=""
KONFIG="$HOME/.config/centric-sicherung/widerrufbuch.env"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --alt)
      [[ $# -ge 2 && "$2" =~ ^[0-9a-f]{8,64}$ ]] || abbruch_konfig "--alt braucht eine Snapshot-ID (hex)"
      ALT_WUNSCH="$2"
      shift 2
      ;;
    -*) abbruch_konfig "unbekannte Option $1" ;;
    *)
      KONFIG="$1"
      shift
      ;;
  esac
done
konfig_laden "$KONFIG"

START_S="$(date +%s)"
START_ISO="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
SCHRITT="konfiguration"
ERGEBNIS=""          # "" offen, "ok", "gesperrt", "ruecksprung"
STATUS_DATEI=""
ARBEIT=""
NEU_ID="" ALT_ID="" SNAPSHOTS=0
GEGENPROBE="offen"   # erkannt | nicht-aussagekraeftig | nicht-moeglich
GEGEN_FEHLEND=0 LIVE_FEHLEND=0 ZUSATZ_FEHLEND=0 JSON_SET_FEHLEND=0 OPT_APPEND_FEHLEND=0 OPT_JSON_FEHLEND=0
SUMMEN=""            # "datei=sha256;…" des neuesten Stands (keine Geheimnisse)
CHECK_ART="offen"    # W63: "read-data", sobald restic check --read-data bestanden ist

# beenden wird über trap aufgerufen
# shellcheck disable=SC2317,SC2329
beenden() {
  local code=$?
  trap - EXIT
  set +e
  rm -f -- "${STATUS_DATEI:+${STATUS_DATEI}.kandidat}" "${STATUS_DATEI:+${STATUS_DATEI}.kandidat.neu}" 2>/dev/null
  if [[ -n "$ARBEIT" && -d "$ARBEIT" ]]; then rm -rf -- "${ARBEIT:?}"; fi
  if [[ "$ERGEBNIS" == "gesperrt" ]]; then pfeffer_env_weg; exit "$CODE_GESPERRT"; fi
  if [[ "$ERGEBNIS" != "ok" ]]; then
    [[ $code -eq 0 ]] && code=1
    [[ $code -eq $CODE_RUECKSPRUNG && "$ERGEBNIS" != "ruecksprung" ]] && code=1
    local art="fehler"
    [[ "$ERGEBNIS" == "ruecksprung" ]] && art="ruecksprung"
    log "FEHLER: Probe der Widerrufbücher gescheitert in Schritt '$SCHRITT' (Code $code, $art)"
    if [[ -n "$STATUS_DATEI" ]]; then status_schreiben "$art" "$code"; fi
    ping_senden "$PROBE_PING_URL" "/fail" "centric-widerrufbuch-probe: $art in schritt $SCHRITT (code $code)"
  fi
  pfeffer_env_weg   # nach der Statusbereitstellung (status_schreiben): das Siegel braucht den Pfeffer
  log_abschliessen
  exit "$code"
}
trap beenden EXIT

status_schreiben() {
  local dauer=$(($(date +%s) - START_S)) code="${2:-0}" ziel_datei="$STATUS_DATEI"
  [[ "$code" =~ ^[0-9]{1,3}$ ]] || code=1
  [[ "$SUMMEN" =~ ^[a-z.=0-9\;-]*$ ]] || SUMMEN=""
  if [[ "$1" == "ok" ]]; then ziel_datei="$STATUS_DATEI.kandidat"; fi
  status_ablegen "$ziel_datei" "$(printf '{"art":"widerrufbuch-probe","zeit":"%s","ergebnis":"%s","schritt":"%s","code":%d,"snapshots":%d,"neuester":"%s","vergleich":"%s","live_fehlend":%d,"gegenprobe":"%s","gegenprobe_fehlend":%d,"pruefsummen":"%s","dauer_s":%d,"bild":"%s","repo":"%s","getrennt":"%s","check":"%s"}' \
    "$START_ISO" "$1" "$SCHRITT" "$code" "$SNAPSHOTS" "$NEU_ID" "$ALT_ID" "$LIVE_FEHLEND" "$GEGENPROBE" "$GEGEN_FEHLEND" "$SUMMEN" "$dauer" "${CENTRIC_PROD_IMAGE##*@}" "$(repo_kennung)" "$GETRENNT" "$CHECK_ART")"
  # Für den Dienst: gesiegelte Projektion im Zustandsverzeichnis (gemeinsam.sh); nach Erfolg zwingend, sonst bestmöglich.
  # Erst nach erfolgreicher Veröffentlichung wird die Kandidatendatei atomar auf STATUS_DATEI umbenannt.
  if [[ "$1" == "ok" ]]; then
    if ! status_veroeffentlichen widerrufbuch-probe "$ziel_datei"; then
      rm -f -- "$ziel_datei"
      SCHRITT="veroeffentlichen"
      return 1
    fi
    mv -f -- "$ziel_datei" "$STATUS_DATEI"
  else
    status_veroeffentlichen widerrufbuch-probe "$STATUS_DATEI" || log "Hinweis: Fehlerstatus der Probe nicht für den Dienst veröffentlicht" >&2
  fi
}

# restic wie im Job: --retry-lock 5m (wartet begrenzt auf eine fremde Sperre,
# z. B. Wartung von Hand); jeder Fehler → CODE_RESTIC (nie mit „Rücksprung“ verwechselbar).
restic_probe() {
  local rc=0 befehl="$1"
  shift
  restic_lauf "$befehl" "${RETRY_LOCK[@]}" "$@" || rc=$?
  if [[ $rc -ne 0 ]]; then
    log "restic $befehl gescheitert (restic-Code $rc) — Probe endet mit Code $CODE_RESTIC" >&2
    return "$CODE_RESTIC"
  fi
}

# Ordner, in dem die zurückgeholten Bücher liegen (restic legt den absoluten Pfad der Stufe an).
buchordner() {
  local f
  f="$(find "$1" -type f \( -name "${BUECHER[0]}" -o -name "${BUECHER[1]}" -o -name "${BUECHER[2]}" \) | head -n1)"
  [[ -n "$f" ]] || return 1
  dirname "$f"
}

zeile_zahl() { sed -n "s/.* $1=\([0-9]*\).*/\1/p" | head -n1; }

# Append-Only-Protokolle (ZUSATZ_BUECHER): fehlt eine gesicherte Datei oder weicht ihr Byte-Präfix ab, steigt ZUSATZ_FEHLEND.
zusatz_ruecksprung_pruefen() {
  local vorher_verz="$1" aktuell_verz="$2" z prev prev_len
  ZUSATZ_FEHLEND=0
  for z in "${ZUSATZ_BUECHER[@]}"; do
    prev="$(find "$vorher_verz" -type f -name "$z" | head -n1)"
    [[ -n "$prev" ]] || continue
    prev_len="$(wc -c <"$prev" | tr -d ' ')"
    ((prev_len > 0)) || continue
    if [[ ! -f "$aktuell_verz/$z" ]]; then
      ZUSATZ_FEHLEND=$((ZUSATZ_FEHLEND + 1))
      continue
    fi
    if ! python3 -I -c 'import sys; a=open(sys.argv[1],"rb").read(); b=open(sys.argv[2],"rb").read(len(a)); sys.exit(0 if len(b)==len(a) and b==a else 1)' "$prev" "$aktuell_verz/$z"; then
      ZUSATZ_FEHLEND=$((ZUSATZ_FEHLEND + 1))
    fi
  done
}

# JSON-Mengen-Widerrufbücher (JSON_SET_BUECHER, z. B. lohnfreigabe-widerruf.json):
# strenge Strukturprüfung sowie Generations- und Teilmengenprüfung gegen den Vergleichsstand.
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
        log "JSON-Mengenbuch $j beschädigt oder ungültig (${status}) — Probe fehlgeschlagen"
        return 2
        ;;
      *)
        abbruch_konfig "python3-Prüfung für $j fehlgeschlagen (Exit $rc)"
        ;;
    esac
  done
}

# Optionale Append-Only-Protokolle (OPTIONALE_APPEND_BUECHER): wenn vorhanden, werden gültiges UTF-8
# und JSON-Objekte je nicht-leerer Zeile sowie der Byte-Präfix gegen den Vergleichsstand geprüft.
opt_append_ruecksprung_pruefen() {
  local vorher_verz="$1" aktuell_verz="$2" f prev curr rc status
  OPT_APPEND_FEHLEND=0
  for f in "${OPTIONALE_APPEND_BUECHER[@]}"; do
    prev=""
    if [[ -n "$vorher_verz" ]]; then
      prev="$(find "$vorher_verz" \( -type f -o -type l \) -name "$f" | head -n1)"
    fi
    if [[ -n "$prev" && -L "$prev" ]]; then
      log "Optionales Append-Only-Protokoll $f im Vergleichsstand ist ein Symlink — Probe fehlgeschlagen"
      return 2
    fi
    curr="$aktuell_verz/$f"
    if [[ -L "$curr" ]]; then
      log "Optionales Append-Only-Protokoll $f ist ein Symlink — Probe fehlgeschlagen"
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
            log "RÜCKSPRUNG (optionales Append-Only-Protokoll): $f fehlt aktuell, war aber im Vergleichsstand enthalten"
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
        log "Optionales Append-Only-Protokoll $f beschädigt oder ungültig (${status}) — Probe fehlgeschlagen"
        return 2
        ;;
      *)
        abbruch_konfig "python3-Prüfung für $f fehlgeschlagen (Exit $rc)"
        ;;
    esac
  done
}

# Optionale JSON-Zustands-/Ankerdateien (OPTIONALE_JSON_DATEIEN): wenn vorhanden, wird ein gültiges
# JSON-Objekt geprüft; bei widerrufstand-hoechststand.json zusätzlich Schema-, Linien- und Monotonieprüfung.
opt_json_ruecksprung_pruefen() {
  local vorher_verz="$1" aktuell_verz="$2" j prev curr rc status
  OPT_JSON_FEHLEND=0
  for j in "${OPTIONALE_JSON_DATEIEN[@]}"; do
    prev=""
    if [[ -n "$vorher_verz" ]]; then
      prev="$(find "$vorher_verz" \( -type f -o -type l \) -name "$j" | head -n1)"
    fi
    if [[ -n "$prev" && -L "$prev" ]]; then
      log "Optionale JSON-Datei $j im Vergleichsstand ist ein Symlink — Probe fehlgeschlagen"
      return 2
    fi
    curr="$aktuell_verz/$j"
    if [[ -L "$curr" ]]; then
      log "Optionale JSON-Datei $j ist ein Symlink — Probe fehlgeschlagen"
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
            log "RÜCKSPRUNG (Höchststand-Spiegel): $j fehlt aktuell, war aber im Vergleichsstand enthalten"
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
        log "Optionale JSON-Datei $j beschädigt oder ungültig (${status}) — Probe fehlgeschlagen"
        return 2
        ;;
      *)
        abbruch_konfig "python3-Prüfung für $j fehlgeschlagen (Exit $rc)"
        ;;
    esac
  done
}

konfig_pruefen
: "${CENTRIC_ZUSTAND_PFAD:=$(dirname "$CENTRIC_DATEN_PFAD")/zustand}"
[[ -d "$CENTRIC_ZUSTAND_PFAD" ]] || abbruch_konfig "CENTRIC_ZUSTAND_PFAD ist kein Verzeichnis: $CENTRIC_ZUSTAND_PFAD"
ZUSTAND_ECHT="$(realpath -e "$CENTRIC_ZUSTAND_PFAD")"
STATUS_DATEI="$STATUS_VERZEICHNIS/widerrufbuch-probe-status.json"
JOB_STATUS="$STATUS_VERZEICHNIS/widerrufbuch-status.json"
JOB_STUFE="$STATUS_VERZEICHNIS/widerrufbuch/stufe"
# Dieselbe Sperre wie der stündliche Job (kein forget --prune während der Probe).
SPERRDATEI="$STATUS_VERZEICHNIS/widerrufbuch.lock"

SCHRITT="sperre"
if ! sperre_nehmen; then ERGEBNIS="gesperrt"; exit "$CODE_GESPERRT"; fi

LOG="$STATUS_VERZEICHNIS/log/widerrufbuch-probe-$(date -u +%Y%m%dT%H%M%SZ).log"
log_umleiten "$LOG"
logs_ausduennen
log "Probe der Widerrufbücher beginnt (Host-Kennung $RESTIC_HOST)"
ping_senden "$PROBE_PING_URL" "/start" || true

ARBEIT="$(mktemp -d "$STATUS_VERZEICHNIS/widerrufbuch-probe-XXXXXX")"
case "$(realpath -m "$ARBEIT")/" in "$ZUSTAND_ECHT"/*) abbruch_konfig "Arbeitsordner liegt im Zustandsverzeichnis" ;; esac
mkdir -m 700 "$ARBEIT/neu" "$ARBEIT/alt" "$ARBEIT/live"

# Pfeffer für das Siegel der Statusbereitstellung und die Prüfwerkzeuge: früh, damit auch ein Fehlerstatus veröffentlicht wird.
SCHRITT="pfeffer"
pfeffer_env_anlegen

# --- 0b. eigenes Repository, eigenes Passwort (Pflicht, W63) ---------------
SCHRITT="konfiguration"
eigenes_repository_pruefen "$KONFIG"

# --- 1. ganzes Repository lesen --------------------------------------------
SCHRITT="restic-version"
restic_version_pruefen
SCHRITT="restic-check"
restic_probe check --read-data
CHECK_ART="read-data"
log "restic check --read-data bestanden (ganzes Repository gelesen)"

# --- 2. Snapshots wählen und zurückholen ------------------------------------
SCHRITT="snapshot-liste"
LISTE="$(restic_probe snapshots --json --host "$RESTIC_HOST" --tag "$WB_TAG")" || exit "$CODE_RESTIC"
command -v python3 >/dev/null 2>&1 || { log "python3 fehlt — Snapshot-Liste nicht auswertbar"; exit 1; }
# Sichere JSON-Auswertung (wie restic-loeschvorschau.sh): liest nur "id" (64 hex) und "time" auf oberster Ebene.
printf '%s' "$LISTE" >"$ARBEIT/snapshots.json"
if ! PARSED="$(python3 -I - "$ARBEIT/snapshots.json" <<'PY'
import json, re, sys

with open(sys.argv[1], encoding="utf-8") as fh:
    roh = fh.read()
if not roh.strip():
    sys.exit(1)
try:
    daten = json.loads(roh)
except json.JSONDecodeError:
    sys.exit(1)
if daten is None:
    sys.exit(0)
if not isinstance(daten, list):
    sys.exit(1)
id_re = re.compile(r"^[0-9a-f]{64}$")
for eintrag in daten:
    if not isinstance(eintrag, dict):
        sys.exit(1)
    sid = eintrag.get("id")
    zeit = eintrag.get("time")
    if not isinstance(sid, str) or not id_re.fullmatch(sid):
        sys.exit(1)
    if not isinstance(zeit, str) or not zeit or any(ord(c) < 32 or c in "\t\r\n" for c in zeit):
        sys.exit(1)
    print(f"{sid}\t{zeit}")
PY
)"; then
  log "Snapshot-Liste nicht auswertbar (ungültiges JSON)"
  exit 1
fi
IDS=()
ZEITEN=()
if [[ -n "$PARSED" ]]; then
  while IFS=$'\t' read -r sid zeit; do
    IDS+=("$sid")
    ZEITEN+=("$zeit")
  done <<<"$PARSED"
fi
SNAPSHOTS=${#IDS[@]}
((SNAPSHOTS > 0)) || { log "Kein Snapshot mit Host-Kennung $RESTIC_HOST und Tag $WB_TAG — der stündliche Job lief noch nie erfolgreich"; exit 1; }
((${#ZEITEN[@]} == SNAPSHOTS)) || { log "Snapshot-Liste nicht auswertbar: $SNAPSHOTS IDs, ${#ZEITEN[@]} Zeitangaben"; exit 1; }
declare -A NS=()
for i in "${!IDS[@]}"; do
  n="$(date -d "${ZEITEN[i]}" +%s%N 2>/dev/null || true)"
  [[ "$n" =~ ^[0-9]{10,}$ ]] || { log "Zeitangabe von Snapshot ${IDS[i]:0:8} nicht lesbar"; exit 1; }
  NS["${IDS[i]}"]="$n"
done
NEU_ID="" ALT_ID=""
for i in "${IDS[@]}"; do
  if [[ -z "$NEU_ID" ]] || ((NS[$i] > NS[$NEU_ID])); then NEU_ID="$i"; fi
  if [[ -z "$ALT_ID" ]] || ((NS[$i] < NS[$ALT_ID])); then ALT_ID="$i"; fi
done
for i in "${IDS[@]}"; do
  if [[ "$i" != "$NEU_ID" ]] && ((NS[$i] == NS[$NEU_ID])); then
    log "Neuester Snapshot nicht eindeutig: ${i:0:8} und ${NEU_ID:0:8} haben dieselbe Zeit"; exit 1
  fi
done
if [[ -n "$ALT_WUNSCH" ]]; then
  ALT_ID=""
  ALT_TREFFER=0
  for i in "${IDS[@]}"; do
    if [[ "$i" == "$ALT_WUNSCH"* ]]; then
      ALT_ID="$i"
      ALT_TREFFER=$((ALT_TREFFER + 1))
    fi
  done
  [[ $ALT_TREFFER -eq 1 ]] || { log "Snapshot $ALT_WUNSCH ist nicht eindeutig ($ALT_TREFFER Treffer für Host-Kennung $RESTIC_HOST / Tag $WB_TAG)"; exit 1; }
fi
if [[ "$ALT_ID" != "$NEU_ID" ]] && ! ((NS[$ALT_ID] < NS[$NEU_ID])); then
  log "Vergleichs-Snapshot ${ALT_ID:0:8} ist nicht älter als der neueste ${NEU_ID:0:8}"; exit 1
fi
log "Snapshots: $SNAPSHOTS · neuester ${NEU_ID:0:8} · Vergleich ${ALT_ID:0:8}"

SCHRITT="rueckholung"
restic_probe restore "$NEU_ID" --target "$ARBEIT/neu" >/dev/null
NEU_ORDNER="$(buchordner "$ARBEIT/neu")" || { log "Im neuesten Snapshot liegt kein Widerrufbuch"; exit 1; }
if [[ "$ALT_ID" != "$NEU_ID" ]]; then
  restic_probe restore "$ALT_ID" --target "$ARBEIT/alt" >/dev/null
  ALT_ORDNER="$(buchordner "$ARBEIT/alt")" || { log "Im Vergleichs-Snapshot liegt kein Widerrufbuch"; exit 1; }
fi

# --- 2b. Prüfsummen ----------------------------------------------------------
SCHRITT="pruefsummen"
for b in "${BUECHER[@]}" "${ZUSATZ_BUECHER[@]}" "${JSON_SET_BUECHER[@]}"; do
  [[ -f "$NEU_ORDNER/$b" ]] || { log "Hinweis: $b fehlt im neuesten Snapshot"; continue; }
  s="$(sha256sum -- "$NEU_ORDNER/$b" | cut -d' ' -f1)"
  SUMMEN+="${SUMMEN:+;}$b=$s"
  log "sha256 neuester ${NEU_ID:0:8} $b $s"
  if [[ -n "${ALT_ORDNER:-}" && -f "$ALT_ORDNER/$b" ]]; then
    log "sha256 vergleich ${ALT_ID:0:8} $b $(sha256sum -- "$ALT_ORDNER/$b" | cut -d' ' -f1)"
  fi
done
for b in "${OPTIONALE_APPEND_BUECHER[@]}" "${OPTIONALE_JSON_DATEIEN[@]}"; do
  if [[ -L "$NEU_ORDNER/$b" ]]; then
    log "FEHLER: $b im neuesten Snapshot ist ein Symlink"; exit 1
  fi
  [[ -f "$NEU_ORDNER/$b" ]] || { log "Hinweis: optionales $b fehlt im neuesten Snapshot"; continue; }
  s="$(sha256sum -- "$NEU_ORDNER/$b" | cut -d' ' -f1)"
  SUMMEN+="${SUMMEN:+;}$b=$s"
  log "sha256 neuester ${NEU_ID:0:8} $b $s"
  if [[ -n "${ALT_ORDNER:-}" && -f "$ALT_ORDNER/$b" ]]; then
    log "sha256 vergleich ${ALT_ID:0:8} $b $(sha256sum -- "$ALT_ORDNER/$b" | cut -d' ' -f1)"
  fi
done
# Letzter Job erfolgreich: sein Snapshot MUSS der neueste sein, und dessen Stufe bytegleich.
if [[ -f "$JOB_STATUS" ]]; then
  JOB_ID="$(json_text snapshot_id <"$JOB_STATUS" || true)"
  JOB_ERG="$(json_text ergebnis <"$JOB_STATUS" || true)"
  if [[ "$JOB_ERG" == "ok" ]]; then
    if [[ ! "$JOB_ID" =~ ^[0-9a-f]{8,64}$ || "$NEU_ID" != "$JOB_ID"* ]]; then
      log "Letzter Job meldet ok mit Snapshot ${JOB_ID:0:8}, der neueste Snapshot ist ${NEU_ID:0:8} — Repository, Host-Kennung oder Statusdatei passen nicht zusammen"
      exit 1
    fi
    [[ -d "$JOB_STUFE" ]] || { log "Stufe des letzten Jobs fehlt ($JOB_STUFE)"; exit 1; }
    STUFE_VERGLICHEN=0
    for b in "${BUECHER[@]}" "${ZUSATZ_BUECHER[@]}" "${JSON_SET_BUECHER[@]}"; do
      if [[ -f "$JOB_STUFE/$b" && ! -f "$NEU_ORDNER/$b" ]]; then
        log "$b liegt in der Stufe des letzten Jobs, fehlt aber im neuesten Snapshot"; exit 1
      elif [[ ! -f "$JOB_STUFE/$b" && -f "$NEU_ORDNER/$b" ]]; then
        log "$b liegt im neuesten Snapshot, fehlt aber in der Stufe des letzten Jobs"; exit 1
      elif [[ -f "$JOB_STUFE/$b" ]]; then
        cmp -s -- "$JOB_STUFE/$b" "$NEU_ORDNER/$b" || { log "Zurückgeholte Kopie von $b weicht von der Stufe des letzten Jobs ab"; exit 1; }
        STUFE_VERGLICHEN=$((STUFE_VERGLICHEN + 1))
      fi
    done
    for b in "${OPTIONALE_APPEND_BUECHER[@]}" "${OPTIONALE_JSON_DATEIEN[@]}"; do
      if [[ -L "$JOB_STUFE/$b" || -L "$NEU_ORDNER/$b" ]]; then
        log "$b liegt als Symlink in der Stufe oder im neuesten Snapshot"; exit 1
      elif [[ -f "$JOB_STUFE/$b" && ! -f "$NEU_ORDNER/$b" ]]; then
        log "$b liegt in der Stufe des letzten Jobs, fehlt aber im neuesten Snapshot"; exit 1
      elif [[ ! -f "$JOB_STUFE/$b" && -f "$NEU_ORDNER/$b" ]]; then
        log "$b liegt im neuesten Snapshot, fehlt aber in der Stufe des letzten Jobs"; exit 1
      elif [[ -f "$JOB_STUFE/$b" ]]; then
        cmp -s -- "$JOB_STUFE/$b" "$NEU_ORDNER/$b" || { log "Zurückgeholte Kopie von $b weicht von der Stufe des letzten Jobs ab"; exit 1; }
        STUFE_VERGLICHEN=$((STUFE_VERGLICHEN + 1))
      fi
    done
    ((STUFE_VERGLICHEN > 0)) || { log "Stufe des letzten Jobs enthält kein Widerrufbuch ($JOB_STUFE)"; exit 1; }
    log "Neuester Snapshot bytegleich mit der Stufe des letzten erfolgreichen Jobs ($STUFE_VERGLICHEN Bücher)"
  fi
fi

# --- 3. Siegel + laufendes Buch enthält alles aus dem neuesten Snapshot ----
SCHRITT="live-vergleich"
N_LIVE=0
for b in "${BUECHER[@]}"; do
  if [[ -f "$CENTRIC_ZUSTAND_PFAD/$b" ]]; then cp -- "$CENTRIC_ZUSTAND_PFAD/$b" "$ARBEIT/live/$b"; N_LIVE=$((N_LIVE + 1)); fi
done
for z in "${ZUSATZ_BUECHER[@]}" "${JSON_SET_BUECHER[@]}"; do
  if [[ -f "$CENTRIC_ZUSTAND_PFAD/$z" ]]; then cp -- "$CENTRIC_ZUSTAND_PFAD/$z" "$ARBEIT/live/$z"; fi
done
for f in "${OPTIONALE_APPEND_BUECHER[@]}" "${OPTIONALE_JSON_DATEIEN[@]}"; do
  if [[ -L "$CENTRIC_ZUSTAND_PFAD/$f" ]]; then
    log "FEHLER: $f im Zustandsverzeichnis ist ein Symlink"; exit 1
  elif [[ -f "$CENTRIC_ZUSTAND_PFAD/$f" ]]; then
    cp -- "$CENTRIC_ZUSTAND_PFAD/$f" "$ARBEIT/live/$f"
  fi
done
((N_LIVE > 0)) || { log "Kein Widerrufbuch in $CENTRIC_ZUSTAND_PFAD"; exit 1; }
RC=0
AUSGABE="$(im_bild -v "$ARBEIT/live:/buch:ro" -v "$NEU_ORDNER:/vorher:ro" -- \
  werkzeug/ablage-sicherung.mjs widerrufbuch-pruefen --zustand /buch --vorher /vorher)" || RC=$?
printf '%s\n' "$AUSGABE"
LIVE_FEHLEND="$(printf '%s\n' "$AUSGABE" | { grep '^WIDERRUFBUCH-PRUEFUNG ' || true; } | tail -n1 | zeile_zahl fehlend)"
: "${LIVE_FEHLEND:=0}"
if [[ $RC -eq $CODE_RUECKSPRUNG ]]; then
  ERGEBNIS="ruecksprung"
  log "RÜCKSPRUNG ERKANNT: $LIVE_FEHLEND Einträge des neuesten Snapshots fehlen im laufenden Widerrufbuch."
  log "Abhilfe: docs/BETRIEB-SICHERUNG.md §7 / ABNAHME-V4-BE3 §6.2 (Dienst stoppen, widerrufbuch-vereinen)."
  exit "$CODE_RUECKSPRUNG"
fi
[[ $RC -eq 0 ]] || { log "Prüfung laufendes Buch gegen neuesten Snapshot gescheitert (Code $RC) — Siegel, Herkunft, Pfeffer oder Container?"; exit 1; }
zusatz_ruecksprung_pruefen "$NEU_ORDNER" "$ARBEIT/live"
if ((ZUSATZ_FEHLEND > 0)); then
  LIVE_FEHLEND=$((LIVE_FEHLEND + ZUSATZ_FEHLEND))
  ERGEBNIS="ruecksprung"
  log "RÜCKSPRUNG ERKANNT: $ZUSATZ_FEHLEND Append-Only-Zusatzbücher fehlen im laufenden Zustand, sind kürzer oder weichen im gesicherten Präfix ab."
  exit "$CODE_RUECKSPRUNG"
fi
JS_RC=0
json_set_ruecksprung_pruefen "$NEU_ORDNER" "$ARBEIT/live" || JS_RC=$?
if ((JS_RC != 0)); then
  log "Prüfung der JSON-Mengenbücher gescheitert (Code $JS_RC) — beschädigt oder ungültig?"
  exit 1
fi
if ((JSON_SET_FEHLEND > 0)); then
  LIVE_FEHLEND=$((LIVE_FEHLEND + JSON_SET_FEHLEND))
  ERGEBNIS="ruecksprung"
  log "RÜCKSPRUNG ERKANNT: $JSON_SET_FEHLEND JSON-Mengenbücher fehlen im laufenden Zustand, haben die Generation gewechselt oder Einträge verloren."
  exit "$CODE_RUECKSPRUNG"
fi
OA_RC=0
opt_append_ruecksprung_pruefen "$NEU_ORDNER" "$ARBEIT/live" || OA_RC=$?
if ((OA_RC != 0)); then
  log "Prüfung der optionalen Append-Only-Protokolle gescheitert (Code $OA_RC) — beschädigt oder ungültig?"
  exit 1
fi
if ((OPT_APPEND_FEHLEND > 0)); then
  LIVE_FEHLEND=$((LIVE_FEHLEND + OPT_APPEND_FEHLEND))
  ERGEBNIS="ruecksprung"
  log "RÜCKSPRUNG ERKANNT: $OPT_APPEND_FEHLEND optionale Append-Only-Protokolle fehlen im laufenden Zustand, sind kürzer oder weichen im gesicherten Präfix ab."
  exit "$CODE_RUECKSPRUNG"
fi
OJ_RC=0
opt_json_ruecksprung_pruefen "$NEU_ORDNER" "$ARBEIT/live" || OJ_RC=$?
if ((OJ_RC != 0)); then
  log "Prüfung der optionalen JSON-Dateien gescheitert (Code $OJ_RC) — beschädigt oder ungültig?"
  exit 1
fi
if ((OPT_JSON_FEHLEND > 0)); then
  LIVE_FEHLEND=$((LIVE_FEHLEND + OPT_JSON_FEHLEND))
  ERGEBNIS="ruecksprung"
  log "RÜCKSPRUNG ERKANNT: $OPT_JSON_FEHLEND optionale JSON-Zustandsdatei(en) fehlen im laufenden Zustand oder weisen einen Höchststand-/Linienrücksprung auf."
  exit "$CODE_RUECKSPRUNG"
fi
log "Siegel gültig; laufendes Widerrufbuch enthält alles aus Snapshot ${NEU_ID:0:8}"

# --- 4. Rollback-Gegenprobe ---------------------------------------------------
SCHRITT="gegenprobe"
if [[ "$ALT_ID" == "$NEU_ID" ]]; then
  GEGENPROBE="nicht-moeglich"
  log "Hinweis: nur ein Snapshot — Rollback-Gegenprobe nicht möglich"
else
  RC=0
  AUSGABE="$(im_bild -v "$ALT_ORDNER:/buch:ro" -v "$NEU_ORDNER:/vorher:ro" -- \
    werkzeug/ablage-sicherung.mjs widerrufbuch-pruefen --zustand /buch --vorher /vorher 2>&1)" || RC=$?
  GEGEN_FEHLEND="$(printf '%s\n' "$AUSGABE" | { grep '^WIDERRUFBUCH-PRUEFUNG ' || true; } | tail -n1 | zeile_zahl fehlend)"
  : "${GEGEN_FEHLEND:=0}"
  case "$RC" in
    "$CODE_RUECKSPRUNG")
      GEGENPROBE="erkannt"
      log "Rollback-Gegenprobe: älterer Stand ${ALT_ID:0:8} gegen ${NEU_ID:0:8} als Rücksprung erkannt ($GEGEN_FEHLEND Einträge fehlen) — Erkennung greift" ;;
    0)
      zusatz_ruecksprung_pruefen "$NEU_ORDNER" "$ALT_ORDNER"
      if ((ZUSATZ_FEHLEND > 0)); then
        GEGENPROBE="erkannt"
        GEGEN_FEHLEND=$ZUSATZ_FEHLEND
        log "Rollback-Gegenprobe: älterer Stand ${ALT_ID:0:8} gegen ${NEU_ID:0:8} über $ZUSATZ_FEHLEND Append-Only-Zusatzbuch/-bücher als Rücksprung erkannt — Erkennung greift"
      else
        JS_RC=0
        json_set_ruecksprung_pruefen "$NEU_ORDNER" "$ALT_ORDNER" || JS_RC=$?
        if ((JS_RC != 0)); then
          log "Rollback-Gegenprobe: JSON-Mengenbuch beschädigt oder ungültig (Code $JS_RC)"
          exit 1
        elif ((JSON_SET_FEHLEND > 0)); then
          GEGENPROBE="erkannt"
          GEGEN_FEHLEND=$JSON_SET_FEHLEND
          log "Rollback-Gegenprobe: älterer Stand ${ALT_ID:0:8} gegen ${NEU_ID:0:8} über $JSON_SET_FEHLEND JSON-Mengenbuch/-bücher als Rücksprung erkannt — Erkennung greift"
        else
          OA_RC=0
          opt_append_ruecksprung_pruefen "$NEU_ORDNER" "$ALT_ORDNER" || OA_RC=$?
          if ((OA_RC != 0)); then
            log "Rollback-Gegenprobe: optionales Append-Only-Protokoll beschädigt oder ungültig (Code $OA_RC)"
            exit 1
          elif ((OPT_APPEND_FEHLEND > 0)); then
            GEGENPROBE="erkannt"
            GEGEN_FEHLEND=$OPT_APPEND_FEHLEND
            log "Rollback-Gegenprobe: älterer Stand ${ALT_ID:0:8} gegen ${NEU_ID:0:8} über $OPT_APPEND_FEHLEND optionales/optionale Append-Only-Protokoll(e) als Rücksprung erkannt — Erkennung greift"
          else
            OJ_RC=0
            opt_json_ruecksprung_pruefen "$NEU_ORDNER" "$ALT_ORDNER" || OJ_RC=$?
            if ((OJ_RC != 0)); then
              log "Rollback-Gegenprobe: optionale JSON-Datei beschädigt oder ungültig (Code $OJ_RC)"
              exit 1
            elif ((OPT_JSON_FEHLEND > 0)); then
              GEGENPROBE="erkannt"
              GEGEN_FEHLEND=$OPT_JSON_FEHLEND
              log "Rollback-Gegenprobe: älterer Stand ${ALT_ID:0:8} gegen ${NEU_ID:0:8} über $OPT_JSON_FEHLEND optionale JSON-Zustandsdatei(en) als Rücksprung erkannt — Erkennung greift"
            else
              GEGENPROBE="nicht-aussagekraeftig"
              log "Hinweis: Rollback-Gegenprobe nicht aussagekräftig — ${ALT_ID:0:8} enthält bereits alle Einträge von ${NEU_ID:0:8} (keine Widerrufe dazwischen)"
            fi
          fi
        fi
      fi ;;
    *)
      printf '%s\n' "$AUSGABE"
      log "Rollback-Gegenprobe: Werkzeug scheiterte (Code $RC) — älterer Snapshot beschädigt oder fremd?"
      exit 1 ;;
  esac
fi

# --- 5. Status, Ping ------------------------------------------------------------
SCHRITT="fertig"
status_schreiben "ok" 0   # schreibt die Statusdatei und veröffentlicht die gesiegelte Projektion (scheitert das → Fehlerlauf)
ERGEBNIS="ok"
log "Probe der Widerrufbücher bestanden: $SNAPSHOTS Snapshots, check --read-data, Rückholung, Siegel, live vollständig, Gegenprobe $GEGENPROBE, $(($(date +%s) - START_S)) s"
ping_senden "$PROBE_PING_URL" "" "centric-widerrufbuch-probe ok: ${NEU_ID:0:8}, gegenprobe $GEGENPROBE" ||
  log "WARNUNG: Erfolgs-Ping fehlgeschlagen"
exit 0
