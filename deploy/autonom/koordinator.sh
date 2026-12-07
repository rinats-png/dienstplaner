#!/usr/bin/env bash
# =====================================================================
#  koordinator.sh — Auslieferung vom Arbeitsrechner anstoßen (W226)
#
#  Aufruf:  koordinator.sh <commit 40 hex> [--trocken|--pruefen|--ausfuehren]
#    --trocken (Vorgabe)  nur lokale Prüfungen und Plan: kein fetch, kein ssh, keine bleibende Datei
#    --pruefen           Quellarchiv in ein neues ~/build-<sha>.XXXXXX auf dem VPS, dort Trockenlauf
#    --ausfuehren         wie --pruefen und danach die Auslieferung (vps-deploy.sh --ausfuehren)
#
#  Fail-closed: Der Commit muss auf $CENTRIC_ZWEIG liegen, und dort muss in einer
#  docs/acc45/ENTSCHEIDUNG-BETREIBER-*.md genau diese Zeile stehen (Pflicht für --ausfuehren):
#      DEPLOY-FREIGABE: <commit 40 hex> bis=JJJJ-MM-TT
#  Sie bestätigt die Freigabe des Betreibers und den Volllauf auf diesem Commit. Eine Zeile
#  „DEPLOY-FREIGABE-WIDERRUF: <commit>“ hebt sie auf. bis= darf höchstens 72 h voraus liegen
#  (Ende des genannten Tages, UTC: heute bis übermorgen). Die Zeile ist eine nachvollziehbare
#  Aufzeichnung, KEINE technische Durchsetzung (AUTONOMES-DEPLOY §3).
#
#  Ebenfalls fail-closed: Die Sperrliste (deploy/FREIGEGEBENE-IMAGES.md auf $CENTRIC_ZWEIG und die
#  eingebaute aus freigabe-lib.sh) muss gültig sein und darf den Commit nicht nennen; ein Vorfahre
#  des laufenden Commits (oder dieser selbst) wird nicht ausgeliefert.
#
#  Umgebung: CENTRIC_DEPLOY_ZIEL (ssh-Ziel, Pflicht außer --trocken), CENTRIC_REPO,
#    CENTRIC_ZWEIG (origin/acc45/steuerung-archiv)
#  Rückgabe: wie vps-deploy.sh; 4 abgebrochen vor jeder Änderung; 8 Verbindung während der
#  Ausführung verloren: Zustand unbekannt, Protokoll auf dem VPS lesen, NICHT blind wiederholen.
# =====================================================================
set -euo pipefail

fehler() { printf 'FEHLER: %s\n' "$*" >&2; }
abbruch() { fehler "$* — nichts verändert"; exit 4; }

(($# >= 1 && $# <= 2)) || { fehler "Aufruf: $0 <commit 40 hex> [--trocken|--pruefen|--ausfuehren]"; exit 2; }
commit="$1" modus="${2:---trocken}"
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || { fehler "Commit muss 40 Hex-Zeichen haben (kein Zweig, kein Tag)"; exit 2; }
case "$modus" in --trocken | --pruefen | --ausfuehren) ;; *) fehler "unbekannter Schalter: $modus"; exit 2 ;; esac
repo="${CENTRIC_REPO:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
zweig="${CENTRIC_ZWEIG:-origin/acc45/steuerung-archiv}"
g() { git -C "$repo" "$@"; }
# shellcheck source=deploy/freigabe-lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/../freigabe-lib.sh" || abbruch "freigabe-lib.sh fehlt"
tmp="$(mktemp -d)" || abbruch "kein Arbeitsverzeichnis"
trap 'rm -rf -- "$tmp"' EXIT

if [[ "$modus" != --trocken ]]; then
  [[ "${CENTRIC_DEPLOY_ZIEL:-}" =~ ^[A-Za-z0-9._@-]+$ && "$CENTRIC_DEPLOY_ZIEL" != -* ]] || abbruch "CENTRIC_DEPLOY_ZIEL fehlt oder ist ungültig"
  g fetch --quiet origin || abbruch "git fetch scheitert — Freigabestand nicht aktuell"
fi
g cat-file -e "$commit^{commit}" 2>/dev/null || abbruch "Commit unbekannt"
g merge-base --is-ancestor "$commit" "$zweig" 2>/dev/null || abbruch "Commit liegt nicht auf $zweig"
g cat-file -e "$commit:deploy/autonom/vps-deploy.sh" 2>/dev/null || abbruch "Commit enthält deploy/autonom nicht"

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
if [[ "$modus" == --trocken ]]; then
  printf 'TROCKENLAUF — nichts verändert. Plan: git archive, Übertragung nach build-%s.*, vps-deploy.sh (Trockenlauf, dann --ausfuehren).\n' "${commit:0:8}"
  [[ "$freigabe" != nein ]] || printf 'Ohne gültige Freigabezeile wird --ausfuehren abgelehnt.\n'
  exit 0
fi
if [[ "$modus" == --ausfuehren && "$freigabe" == nein ]]; then abbruch "keine gültige DEPLOY-FREIGABE für diesen Commit"; fi

g archive --format=tar -o "$tmp/quelle.tar" "$commit" || abbruch "git archive scheitert"
summe="$(sha256sum "$tmp/quelle.tar" | cut -d' ' -f1)"
fern() { ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=15 "$CENTRIC_DEPLOY_ZIEL" "$@"; }

ort="$(fern "set -e; umask 077; d=\$(mktemp -d \"\$HOME/build-${commit:0:8}.XXXXXX\"); cat >\"\$d/quelle.tar\"; echo \"$summe  \$d/quelle.tar\" | sha256sum -c --status; mkdir \"\$d/quelle\"; tar -xf \"\$d/quelle.tar\" -C \"\$d/quelle\"; echo \"\$d\"" <"$tmp/quelle.tar")" ||
  abbruch "Übertragung scheitert (Produktion unberührt)"
[[ "$ort" =~ ^/[A-Za-z0-9._/-]+/build-${commit:0:8}\.[A-Za-z0-9]+$ ]] || abbruch "unerwartete Antwort der Gegenstelle"
printf 'Quelle auf dem VPS: %s (sha256 %s)\n' "$ort" "$summe"

code=0
aus="$(fern "bash '$ort/quelle/deploy/autonom/vps-deploy.sh' $commit $summe --trocken")" || code=$?
printf '%s\n' "$aus"
((code == 0)) || abbruch "Trockenlauf auf dem VPS nicht bestanden"
laufend="$(sed -nE 's/^LAUFEND ([0-9a-f]{7,40})$/\1/p' <<<"$aus")"
unbekannt="laufender Commit der Gegenstelle unbekannt — Rückschritt nicht ausschließbar"
[[ -n "$laufend" ]] || abbruch "$unbekannt"
laufend="$(g rev-parse --verify --quiet "$laufend^{commit}")" || abbruch "$unbekannt"
code=0
g merge-base --is-ancestor "$commit" "$laufend" || code=$?
((code == 1)) || abbruch "Commit ist der laufende oder ein Vorfahre davon ($laufend)"
[[ "$modus" == --ausfuehren ]] || exit 0

code=0
fern "bash '$ort/quelle/deploy/autonom/vps-deploy.sh' $commit $summe --ausfuehren" || code=$?
case "$code" in
  0 | 1 | 2 | 3 | 4 | 8) exit "$code" ;;
  *) fehler "Verbindung oder Lauf abgebrochen (Code $code): Zustand UNBEKANNT. deploy-protokoll-*.txt lesen, nicht blind wiederholen."; exit 8 ;;
esac
