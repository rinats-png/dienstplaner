#!/usr/bin/env bash
# =====================================================================
#  CENTRIC — Löschvorschau für die restic-Aufbewahrung (S-2)
#
#  Aufruf:  restic-loeschvorschau.sh [KONFIG] [--regel ist|hoechstalter|variante1]
#                                    [--hoechstalter-tage N] [--taeglich-tage M]
#           KONFIG Vorgabe: ~/.config/centric-sicherung/env (Modus 600)
#           --regel Vorgabe: variante1 bei aktiver Staffel, sonst hoechstalter (Tage aus der
#           Konfiguration bzw. 60/14)
#
#  Rechnet mit `restic forget --dry-run --json` aus, was die Regel entfernen
#  würde. ÄNDERT NICHTS: nie --prune, nie forget ohne --dry-run. Nimmt dieselbe
#  Sperre wie der tägliche Lauf (sonst 75).
#
#  Ausgabe (für die Freigabevorlage): Zahl der Snapshots, bleibende,
#  entfallende (Zeit, Kurzkennung), ältester bleibender, letzte
#  Wiederherstellungsprobe (probe-status.json) und ob ihr Snapshot bliebe.
#  Die Auswertung braucht python3; fehlt es, bleibt die JSON-Antwort von restic
#  im Statusverzeichnis liegen (Modus 600) und wird genannt.
#
#  Exit-Codes: 0 gut · 2 Aufruf · 75 anderer Lauf aktiv · 78 Konfiguration · sonst Fehler
# =====================================================================
set -Eeuo pipefail
umask 077

# shellcheck source=SCRIPTDIR/gemeinsam.sh
. "$(dirname "${BASH_SOURCE[0]}")/gemeinsam.sh"

AUFRUF="Aufruf: $0 [KONFIG] [--regel ist|hoechstalter|variante1] [--hoechstalter-tage N] [--taeglich-tage M]"
KONFIG="$HOME/.config/centric-sicherung/env"
REGEL=""
TAGE_H=""
TAGE_T=""
if [[ $# -gt 0 && "$1" != --* ]]; then KONFIG="$1"; shift; fi
while (($#)); do
  case "$1" in
    --regel)
      [[ $# -ge 2 && -n "$2" ]] || { log "$AUFRUF — --regel benötigt einen Wert" >&2; exit 2; }
      REGEL="$2"; shift 2 ;;
    --hoechstalter-tage)
      [[ $# -ge 2 && -n "$2" ]] || { log "$AUFRUF — --hoechstalter-tage benötigt einen Wert" >&2; exit 2; }
      TAGE_H="$2"; shift 2 ;;
    --taeglich-tage)
      [[ $# -ge 2 && -n "$2" ]] || { log "$AUFRUF — --taeglich-tage benötigt einen Wert" >&2; exit 2; }
      TAGE_T="$2"; shift 2 ;;
    *) log "$AUFRUF — unbekannt: $1" >&2; exit 2 ;;
  esac
done

konfig_laden "$KONFIG"
konfig_pruefen
KONFIG_AUFBEWAHRUNG="$RESTIC_AUFBEWAHRUNG"
KONFIG_STAFFEL="${CENTRIC_RESTIC_STAFFEL:-}"
[[ "$KONFIG_AUFBEWAHRUNG" == ist || "$KONFIG_AUFBEWAHRUNG" == hoechstalter ]] ||
  abbruch_konfig "RESTIC_AUFBEWAHRUNG muss ist oder hoechstalter sein (Variante 1 via CENTRIC_RESTIC_STAFFEL=variante1)"
if [[ -n "$KONFIG_STAFFEL" ]]; then
  [[ "$KONFIG_STAFFEL" == variante1 && "$KONFIG_AUFBEWAHRUNG" == ist ]] ||
    abbruch_konfig "Unbekannte oder widersprüchliche Sicherungsstaffel"
fi
if [[ -n "$REGEL" ]]; then
  QUELLE_REGEL="CLI --regel"
elif [[ -n "$KONFIG_STAFFEL" ]]; then
  QUELLE_REGEL="Konfig CENTRIC_RESTIC_STAFFEL"
else
  QUELLE_REGEL="Vorgabe"
fi
RESTIC_AUFBEWAHRUNG="${REGEL:-${KONFIG_STAFFEL:-hoechstalter}}"
[[ -n "$TAGE_H" ]] && RESTIC_HOECHSTALTER_TAGE="$TAGE_H"
[[ -n "$TAGE_T" ]] && RESTIC_TAEGLICH_TAGE="$TAGE_T"
if [[ "$RESTIC_AUFBEWAHRUNG" == variante1 ]]; then
  [[ -z "$TAGE_H" && -z "$TAGE_T" ]] ||
    abbruch_konfig "Variante 1 hat feste Fristen"
  aufbewahrung_optionen --explizit
elif [[ -n "$REGEL" ]]; then
  aufbewahrung_optionen --explizit
else
  aufbewahrung_optionen
fi

if ! sperre_nehmen; then exit "$CODE_GESPERRT"; fi

ANTWORT=""
BEHALTEN_ANTWORT=0
# shellcheck disable=SC2317,SC2329
antwort_weg() { if [[ -n "$ANTWORT" && "$BEHALTEN_ANTWORT" -eq 0 ]]; then rm -f -- "$ANTWORT"; fi; }
trap antwort_weg EXIT   # W13 L-2: keine Restdatei, auch nicht nach einem Fehler
ANTWORT="$(mktemp "$STATUS_VERZEICHNIS/.loeschvorschau-XXXXXX.json")"
chmod 600 "$ANTWORT"
# Kein --prune: forget --dry-run entfernt weder Snapshots noch Daten.
restic_lauf forget --dry-run --json --host "$RESTIC_HOST" --tag centric --group-by host "${AUFBEWAHRUNG_OPTS[@]}" >"$ANTWORT"

echo "Löschvorschau restic ($(date -u +%Y-%m-%dT%H:%M:%SZ)), Regel $RESTIC_AUFBEWAHRUNG: ${AUFBEWAHRUNG_OPTS[*]}"
echo "Quelle: $QUELLE_REGEL · Konfig: RESTIC_AUFBEWAHRUNG=$KONFIG_AUFBEWAHRUNG, CENTRIC_RESTIC_STAFFEL=${KONFIG_STAFFEL:-leer} · Modus: dry-run (kein --prune)"
if ! command -v python3 >/dev/null; then
  BEHALTEN_ANTWORT=1
  echo "python3 fehlt — Antwort von restic liegt unter $ANTWORT (Modus 600); bitte von Hand auswerten und danach löschen."
  echo "Nichts gelöscht (forget --dry-run, kein --prune)."
  exit 0
fi
PROBE="$STATUS_VERZEICHNIS/probe-status.json"
python3 -I - "$ANTWORT" "$PROBE" <<'PY'
import json, sys, os
with open(sys.argv[1], encoding="utf-8") as f:
    roh = json.load(f)
if roh is None:
    gruppen = []
elif isinstance(roh, list) and all(isinstance(g, dict) for g in roh):
    gruppen = roh
else:
    raise SystemExit("restic-Antwort ist keine gültige Gruppenliste")
keep, remove = [], []
for g in gruppen:
    keep += g.get("keep") or []
    remove += g.get("remove") or []
zeit = lambda s: s.get("time", "")
keep.sort(key=zeit); remove.sort(key=zeit)
print(f"Snapshots: {len(keep) + len(remove)} · bleiben: {len(keep)} · entfielen: {len(remove)}")
if keep:
    print(f"ältester bleibender: {zeit(keep[0])} · jüngster: {zeit(keep[-1])}")
elif remove:
    print("WARNUNG: kein bleibender Snapshot in der Auswahl — letzte brauchbare Sicherung wäre gefährdet (fail-closed prüfen)")
for s in remove:
    print(f"entfiele: {zeit(s)} {s.get('short_id', '?')}")
if os.path.exists(sys.argv[2]):
    try:
        with open(sys.argv[2], encoding="utf-8") as f:
            p = json.load(f)
        if not isinstance(p, dict):
            raise ValueError("kein Objekt")
    except (OSError, ValueError):
        print("letzte Wiederherstellungsprobe: probe-status.json unlesbar (Snapshot-Schutz nicht prüfbar)")
    else:
        sid = str(p.get("snapshot_id", ""))
        treffer = lambda s: sid and (str(s.get("id", "")).startswith(sid) or sid.startswith(str(s.get("short_id", "-"))))
        lage = "bliebe" if any(treffer(s) for s in keep) else ("entfiele" if any(treffer(s) for s in remove) else "nicht in der Auswahl")
        print(f"letzte Wiederherstellungsprobe: {p.get('zeit', '?')} {p.get('ergebnis', '?')}, Snapshot {sid or '?'} {lage}")
        if lage == "entfiele":
            print("WARNUNG: Snapshot der letzten Wiederherstellungsprobe entfiele bei dieser Regel")
else:
    print("letzte Wiederherstellungsprobe: keine probe-status.json gefunden")
PY
echo "Nichts gelöscht (forget --dry-run, kein --prune)."
