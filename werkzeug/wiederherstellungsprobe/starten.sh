#!/usr/bin/env bash
# Wiederherstellungsprobe der Widerrufbuch-Kette: Lauf und automatische Abgrenzung (Entscheidung 15.12.2026, Option B).
#
#   WH_RESTIC=<restic-Programmdatei> [WH_ARBEIT=<Arbeitsordner>] [WH_SPERRE=<Sperrdatei>] \
#     werkzeug/wiederherstellungsprobe/starten.sh <massgeblich|vergleich|beide> [--behalten]
#
#   massgeblich  p0r-Variante (wh-lauf-p0r.mjs), Soll 55 von 55, 0 Abweichungen
#   vergleich    Originalprobe (wh-lauf.mjs), Soll genau die acht Abweichungen aus erwartete-abweichungen.json
#   beide        erst massgeblich, dann vergleich
#
# Rein lokal, synthetisch, isoliert: eigenes restic (nur die Programmdatei wird kopiert), lokale Repositorys im Arbeitsordner,
# Server nur innerhalb werkzeug/isoliert.sh (Loopback). Kein Netz, kein Server, kein Docker, keine echten Daten, kein Zugriff auf
# ~/.config/centric-sicherung. WH_RESTIC ist Pflicht (kein Vorgabewert). WH_ARBEIT: Vorgabe $TMPDIR/centric-wiederherstellungsprobe
# (wird beschrieben und im Unterordner lauf/ zu Beginn jedes Laufs geleert). WH_SPERRE: wenn gesetzt, läuft der Lauf unter
# `flock -s <Sperrdatei> nice -n 19` (geteilte Sperre für Mehrfachbetrieb). Empfohlen: Node 22 (die Version steht im Ergebnis).
# Dauer je Lauf rund zwei Minuten. Exit: 0 beide Bewertungen grün, 1 mindestens eine rot (erneut untersuchen), 2 Aufruf-/Laufzeitfehler.
set -u
HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
wahl="${1:-}"; [[ $# -gt 0 ]] && shift
case "$wahl" in massgeblich|vergleich|beide) ;; *) echo "Aufruf: WH_RESTIC=<restic> $0 <massgeblich|vergleich|beide> [--behalten]" >&2; exit 2 ;; esac
if [[ -z "${WH_RESTIC:-}" || ! -f "$WH_RESTIC" ]]; then echo "WH_RESTIC fehlt oder ist keine Datei (Pfad der restic-Programmdatei angeben)." >&2; exit 2; fi
export WH_RESTIC
export WH_ARBEIT="${WH_ARBEIT:-${TMPDIR:-/tmp}/centric-wiederherstellungsprobe}"
export WH_ERGEBNISSE="${WH_ERGEBNISSE:-$WH_ARBEIT/ergebnisse}"
mkdir -p "$WH_ERGEBNISSE"
echo "Node $(node -v), Arbeitsordner $WH_ARBEIT, Ergebnisse $WH_ERGEBNISSE"

vor=(); [[ -n "${WH_SPERRE:-}" ]] && vor=(flock -s "$WH_SPERRE" nice -n 19)
gesamt=0
einzeln() {   # $1 Skript, $2 Variante für abgrenzung.mjs
  local skript="$1" variante="$2" aus bericht rc r
  shift 2
  aus="$WH_ERGEBNISSE/lauf-$variante-stdout.$$.txt"
  "${vor[@]}" node "$HIER/$skript" "$@" >"$aus" 2>&1
  rc=$?
  tail -n 6 "$aus"
  bericht="$(sed -n 's/^.*Bericht: //p' "$aus" | tail -n 1)"
  rm -f "$aus"
  if [[ -z "$bericht" || ! -f "$bericht" ]]; then echo "Kein Ergebnis erzeugt (Lauf Exit $rc): Probe nicht ausgewertet." >&2; gesamt=2; return; fi
  node "$HIER/abgrenzung.mjs" "$variante" "$bericht" || { r=$?; [[ $r -gt $gesamt ]] && gesamt=$r; }
}
extra=("$@")
if [[ "$wahl" == massgeblich || "$wahl" == beide ]]; then echo "== p0r-Variante (maßgeblich)"; einzeln wh-lauf-p0r.mjs p0r "${extra[@]}"; fi
if [[ "$wahl" == vergleich || "$wahl" == beide ]]; then echo "== Originalprobe (Vergleichslauf)"; einzeln wh-lauf.mjs original "${extra[@]}"; fi
exit "$gesamt"
