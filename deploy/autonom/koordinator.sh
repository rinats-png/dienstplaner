#!/usr/bin/env bash
# =====================================================================
#  koordinator.sh — Auslieferung vom Arbeitsrechner anstoßen (W226)
#
#  Aufruf:  koordinator.sh <commit 40 hex> [--trocken|--pruefen|--ausfuehren]
#    --trocken (Vorgabe)  nur lokale Prüfungen und Plan: kein fetch, kein ssh, keine Datei
#    --pruefen            Quellarchiv in ein neues ~/build-<sha>.XXXXXX auf dem VPS, dort Trockenlauf
#    --ausfuehren         wie --pruefen und danach die Auslieferung (vps-deploy.sh --ausfuehren)
#
#  Fail-closed: Der Commit muss auf $CENTRIC_ZWEIG liegen, und dort muss in einer
#  docs/acc45/ENTSCHEIDUNG-BETREIBER-*.md genau diese Zeile stehen (Pflicht für --ausfuehren):
#      DEPLOY-FREIGABE: <commit 40 hex> bis=JJJJ-MM-TT
#  Sie bestätigt die Freigabe des Betreibers und den Volllauf auf diesem Commit. Eine Zeile
#  „DEPLOY-FREIGABE-WIDERRUF: <commit>“ hebt sie auf. Die Zeile ist eine nachvollziehbare
#  Aufzeichnung, kein kryptografischer Nachweis.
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

if [[ "$modus" != --trocken ]]; then
  [[ "${CENTRIC_DEPLOY_ZIEL:-}" =~ ^[A-Za-z0-9._@-]+$ && "$CENTRIC_DEPLOY_ZIEL" != -* ]] || abbruch "CENTRIC_DEPLOY_ZIEL fehlt oder ist ungültig"
  g fetch --quiet origin || abbruch "git fetch scheitert — Freigabestand nicht aktuell"
fi
g cat-file -e "$commit^{commit}" 2>/dev/null || abbruch "Commit unbekannt"
g merge-base --is-ancestor "$commit" "$zweig" 2>/dev/null || abbruch "Commit liegt nicht auf $zweig"
g cat-file -e "$commit:deploy/autonom/vps-deploy.sh" 2>/dev/null || abbruch "Commit enthält deploy/autonom nicht"

freigabe="nein"
dateien='docs/acc45/ENTSCHEIDUNG-BETREIBER-*.md'
widerruf=0
g grep -qE "^DEPLOY-FREIGABE-WIDERRUF: $commit" "$zweig" -- "$dateien" || widerruf=$?
((widerruf <= 1)) || abbruch "Freigabestand nicht lesbar"
if ((widerruf == 1)); then # 1 = kein Widerruf gefunden
  bis="$(g grep -hE "^DEPLOY-FREIGABE: $commit bis=[0-9]{4}-[0-9]{2}-[0-9]{2}$" "$zweig" -- "$dateien" | sed 's/.*bis=//' | sort | tail -n1 || true)"
  if [[ -n "$bis" && ! "$(date -u +%F)" > "$bis" ]]; then freigabe="bis $bis"; fi
fi

printf 'Commit %s auf %s; Freigabe: %s\n' "$commit" "$zweig" "$freigabe"
if [[ "$modus" == --trocken ]]; then
  printf 'TROCKENLAUF — nichts verändert. Plan: git archive, Übertragung nach build-%s.*, vps-deploy.sh (Trockenlauf, dann --ausfuehren).\n' "${commit:0:8}"
  [[ "$freigabe" != nein ]] || printf 'Ohne gültige Freigabezeile wird --ausfuehren abgelehnt.\n'
  exit 0
fi
if [[ "$modus" == --ausfuehren && "$freigabe" == nein ]]; then abbruch "keine gültige DEPLOY-FREIGABE für diesen Commit"; fi

tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
g archive --format=tar -o "$tmp/quelle.tar" "$commit" || abbruch "git archive scheitert"
summe="$(sha256sum "$tmp/quelle.tar" | cut -d' ' -f1)"
fern() { ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=15 "$CENTRIC_DEPLOY_ZIEL" "$@"; }

ort="$(fern "set -e; umask 077; d=\$(mktemp -d \"\$HOME/build-${commit:0:8}.XXXXXX\"); cat >\"\$d/quelle.tar\"; echo \"$summe  \$d/quelle.tar\" | sha256sum -c --status; mkdir \"\$d/quelle\"; tar -xf \"\$d/quelle.tar\" -C \"\$d/quelle\"; echo \"\$d\"" <"$tmp/quelle.tar")" ||
  abbruch "Übertragung scheitert (Produktion unberührt)"
[[ "$ort" =~ ^/[A-Za-z0-9._/-]+/build-${commit:0:8}\.[A-Za-z0-9]+$ ]] || abbruch "unerwartete Antwort der Gegenstelle"
printf 'Quelle auf dem VPS: %s (sha256 %s)\n' "$ort" "$summe"

fern "bash '$ort/quelle/deploy/autonom/vps-deploy.sh' $commit $summe --trocken" || abbruch "Trockenlauf auf dem VPS nicht bestanden"
[[ "$modus" == --ausfuehren ]] || exit 0

code=0
fern "bash '$ort/quelle/deploy/autonom/vps-deploy.sh' $commit $summe --ausfuehren" || code=$?
case "$code" in
  0 | 1 | 2 | 3 | 4 | 8) exit "$code" ;;
  *) fehler "Verbindung oder Lauf abgebrochen (Code $code): Zustand UNBEKANNT. deploy-protokoll-*.txt lesen, nicht blind wiederholen."; exit 8 ;;
esac
