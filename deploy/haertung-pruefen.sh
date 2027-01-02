#!/usr/bin/env bash
# =====================================================================
#  haertung-pruefen.sh — Härtung vor der Umschaltung und nach dem Start prüfen (W88, F14e)
#  Entscheidung: docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md F14e
#
#  Aufruf:  ./haertung-pruefen.sh config      vor der Umschaltung: aufgelöste Compose-Konfiguration
#           ./haertung-pruefen.sh container   nach dem Start: docker inspect des laufenden Dienstes
#           ./haertung-pruefen.sh config --trocken   wie config, ohne Protokolleintrag (Trockenläufe von
#                                                    deploy.sh und ruecksprung.sh, W96; nur lesend)
#
#  config    `docker compose … config --format json` mit DERSELBEN Dateiliste wie deploy.sh, ruecksprung.sh
#            und abschalten.sh (compose() in freigabe-lib.sh: compose.yml und, falls vorhanden,
#            compose.override.yml). Bild und .env wie beim folgenden `up`.
#  container `docker inspect <dienst>`.
#  Beides geht per Pipe an haertung-pruefen.py und wird gegen haertung-soll.json geprüft. Die
#  JSON-Ausgabe von Docker enthält Werte der Umgebung; sie wird nie angezeigt, gespeichert oder
#  protokolliert — ausgegeben werden nur Merkmale und Namen.
#
#  Rückgabe: 0 Sollstand · 1 Abweichung oder Docker-Fehler: KEINE Umschaltung (bzw. nach dem
#  Start: Rückweg des Schritts) · 2 Aufruf
# =====================================================================
set -euo pipefail

# shellcheck source=deploy/freigabe-lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/freigabe-lib.sh"

SOLL="${CENTRIC_HAERTUNG_SOLL:-$FREIGABE_SKRIPT_VERZ/haertung-soll.json}"
PRUEFER="$FREIGABE_SKRIPT_VERZ/haertung-pruefen.py"

modus="${1:-}"
case "$modus" in
  config | container) ;;
  -h | --hilfe) sed -n '2,21p' "$0"; exit 0 ;;
  *) fehler "Aufruf: $0 config|container"; exit 2 ;;
esac
trocken=0
if (($# == 2)) && [[ "$modus" == config && "$2" == --trocken ]]; then
  trocken=1
elif (($# != 1)); then
  fehler "Aufruf: $0 config|container (config auch mit --trocken)"; exit 2
fi
[[ -r "$SOLL" && -r "$PRUEFER" ]] || { fehler "Sollliste oder Prüfer fehlt neben dem Skript ($SOLL)"; exit 2; }
command -v python3 >/dev/null || { fehler "python3 fehlt — keine Prüfung, keine Umschaltung"; exit 1; }

hinweis "Dateiliste: $(compose_dateien | tr '\n' ' ')"
# Die Docker-Ausgabe bleibt in der Pipe; bricht Docker ab, bricht die Pipe ab (pipefail).
if [[ "$modus" == config ]]; then
  quelle() { compose config --format json; }
else
  quelle() { docker inspect "$CENTRIC_DIENST"; }
fi
if quelle 2>/dev/null | python3 -I "$PRUEFER" "$modus" --soll "$SOLL" --verz "$CENTRIC_VERZ" --dienst "$CENTRIC_DIENST"; then
  ((trocken)) || protokoll "haertung $modus ok"
  exit 0
fi
fehler "Härtung ($modus) nicht im Sollstand oder Docker-Fehler — keine Umschaltung (F14e)."
((trocken)) || protokoll "haertung $modus ABWEICHUNG"
exit 1
