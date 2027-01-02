#!/usr/bin/env bash
# =====================================================================
#  koordinator.sh — nur noch lokale Vorschau (W226; Auslieferungsweg stillgelegt, E-DEPLOY-1a, H2)
#
#  Aufruf:  koordinator.sh <commit 40 hex> [--trocken]
#    --trocken (Vorgabe)  nur lokale Prüfungen: kein fetch, kein ssh, keine bleibende Datei
#    --pruefen, --ausfuehren  enden fest mit „stillgelegt“ (Rückgabe 2). Von hier aus gelangt nichts auf den VPS;
#                          ausgeliefert wird nur über das Tor (tor/tor.sh) nach Freigabe des Betreibers.
#
#  Der Commit muss auf $CENTRIC_ZWEIG liegen und die Sperrliste (deploy/FREIGEGEBENE-IMAGES.md auf $CENTRIC_ZWEIG und
#  die eingebaute aus freigabe-lib.sh) bestehen. Die Zeile „DEPLOY-FREIGABE: <commit> bis=JJJJ-MM-TT“ in
#  docs/acc45/ENTSCHEIDUNG-BETREIBER-*.md wird nur angezeigt: eine Aufzeichnung, KEINE technische Durchsetzung.
#
#  Umgebung: CENTRIC_REPO, CENTRIC_ZWEIG (origin/acc45/steuerung-archiv)
#  Rückgabe: 0 Vorschau · 2 Aufruf oder stillgelegt · 4 Prüfung nicht bestanden
# =====================================================================
set -euo pipefail

fehler() { printf 'FEHLER: %s\n' "$*" >&2; }
abbruch() { fehler "$* — nichts verändert"; exit 4; }

(($# >= 1 && $# <= 2)) || { fehler "Aufruf: $0 <commit 40 hex> [--trocken]"; exit 2; }
commit="$1" modus="${2:---trocken}"
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || { fehler "Commit muss 40 Hex-Zeichen haben (kein Zweig, kein Tag)"; exit 2; }
case "$modus" in
  --trocken) ;;
  --pruefen | --ausfuehren) fehler "stillgelegt: Auslieferung nur über das Tor (E-DEPLOY-1a) — nichts verändert"; exit 2 ;;
  *) fehler "unbekannter Schalter: $modus"; exit 2 ;;
esac
repo="${CENTRIC_REPO:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
zweig="${CENTRIC_ZWEIG:-origin/acc45/steuerung-archiv}"
g() { git -C "$repo" "$@"; }
# shellcheck source=deploy/freigabe-lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/../freigabe-lib.sh" || abbruch "freigabe-lib.sh fehlt"
tmp="$(mktemp -d)" || abbruch "kein Arbeitsverzeichnis"
trap 'rm -rf -- "$tmp"' EXIT

g cat-file -e "$commit^{commit}" 2>/dev/null || abbruch "Commit unbekannt"
g merge-base --is-ancestor "$commit" "$zweig" 2>/dev/null || abbruch "Commit liegt nicht auf $zweig"

# Sperrliste vom aktuellen Zielzweig, nicht vom auszuliefernden Commit: eine spätere Sperre gilt.
CENTRIC_FREIGABEN="$tmp/FREIGEGEBENE-IMAGES.md"
g show "$zweig:deploy/FREIGEGEBENE-IMAGES.md" >"$CENTRIC_FREIGABEN" 2>/dev/null || abbruch "Sperrliste auf $zweig nicht lesbar"
{ freigaben_pruefen && [[ -n "$(freigaben_lesen)" ]]; } || abbruch "Sperrliste auf $zweig ungültig oder leer"
if grund="$(commit_gesperrt_grund "$commit")"; then abbruch "Commit ist gesperrt: $grund"; fi

freigabe="nein"
# Freigaben nur direkt in docs/acc45 (glob: * überschreitet kein „/“); Widerrufe zählen überall darunter.
dateien='docs/acc45/ENTSCHEIDUNG-BETREIBER-*.md'
widerruf=0
g grep -qE "^DEPLOY-FREIGABE-WIDERRUF: $commit" "$zweig" -- "$dateien" || widerruf=$?
((widerruf <= 1)) || abbruch "Freigabestand nicht lesbar"
if ((widerruf == 1)); then # 1 = kein Widerruf gefunden
  heute="$(date -u +%F)"
  spaetestens="$(date -u -d '+2 days' +%F)"
  bis="$(g grep -hE "^DEPLOY-FREIGABE: $commit bis=[0-9]{4}-[0-9]{2}-[0-9]{2}$" "$zweig" -- ":(glob)$dateien" |
    sed 's/.*bis=//' | awk -v h="$heute" -v s="$spaetestens" '$0 >= h && $0 <= s' | sort | tail -n1 || true)"
  if [[ -n "$bis" ]]; then freigabe="bis $bis"; fi
fi

printf 'Commit %s auf %s; Freigabe: %s\n' "$commit" "$zweig" "$freigabe"
printf 'TROCKENLAUF — nichts verändert. Ausgeliefert wird nur über das Tor.\n'
