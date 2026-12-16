#!/usr/bin/env bash
# Crystal-QA (d): startet die Anwendung eines Worktrees lokal (nur 127.0.0.1) mit synthetischen Demo-Daten und die Startseite „Vorschau“,
# die Referenz (Paketvorschau) und Anwendung, Light und Midnight, verlinkt. Kein Docker, kein Netz nach außen, kein Push.
#
#   werkzeug/crystal-qa/vorschau-starten.sh <Worktree> [Port]        (Port der Anwendung, Vorgabe 4173; Startseite auf Port+1)
#
# Umgebung (Pflicht, kein Standardwert): CENTRIC_QA_ABLAGE (Ordner außerhalb des Repositorys; Zustand in <CENTRIC_QA_ABLAGE>/vorschau/: PIDs, Wegwerfdaten, Codes)
#   und CENTRIC_QA_PAKET (Ordner des Designpakets mit vorschau/). Node 22 muss im PATH stehen.
# Beenden: werkzeug/crystal-qa/vorschau-beenden.sh   (beendet nur die eigenen, in vorschau.pids verzeichneten Prozesse)
set -u
HIER=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
[[ $# -ge 1 && $# -le 2 ]] || { sed -n 2,9p "$0" >&2; exit 2; }
WT=$(readlink -f -- "$1") || exit 2
PORT=${2:-4173}
[[ $PORT =~ ^[0-9]+$ && $PORT -ge 1024 && $PORT -lt 65535 ]] || { echo "Port ungültig" >&2; exit 2; }
[[ -n ${CENTRIC_QA_ABLAGE:-} ]] || { echo "Umgebungsvariable CENTRIC_QA_ABLAGE fehlt." >&2; exit 2; }
[[ -n ${CENTRIC_QA_PAKET:-} && -f ${CENTRIC_QA_PAKET}/vorschau/index.html ]] || { echo "Umgebungsvariable CENTRIC_QA_PAKET fehlt oder zeigt nicht auf ein Designpaket mit vorschau/." >&2; exit 2; }
export CENTRIC_QA_ABLAGE CENTRIC_QA_PAKET
Z="$CENTRIC_QA_ABLAGE/vorschau"
[[ $(node -v 2>/dev/null) == v22.* ]] || { echo "Node 22 nötig" >&2; exit 2; }
[[ -d $WT/.git || -f $WT/.git ]] || { echo "kein Git-Worktree: $WT" >&2; exit 2; }
[[ -f $WT/node_modules/vite/bin/vite.js && -f $WT/server.mjs ]] || { echo "node_modules oder server.mjs fehlt im Worktree" >&2; exit 2; }
mkdir -p "$Z" && chmod 700 "$Z"
if [[ -f $Z/vorschau.pids ]]; then
  lebt=0; while read -r _ pid _; do kill -0 "$pid" 2>/dev/null && lebt=1; done <"$Z/vorschau.pids"
  [[ $lebt == 0 ]] || { echo "Es läuft bereits eine Vorschau (siehe $Z/vorschau.pids). Zuerst vorschau-beenden.sh." >&2; exit 1; }
  rm -f "$Z/vorschau.pids"
fi
for p in "$PORT" $((PORT + 1)); do
  if (exec 3<>"/dev/tcp/127.0.0.1/$p") 2>/dev/null; then echo "Port $p ist belegt." >&2; exit 1; fi
done
echo "Phase 1: Bau und Einrichtung (synthetische Daten) …"
nice -n 19 node "$HIER/vorschau-einrichten.mjs" --worktree "$WT" --port "$PORT" --zustand "$Z" || { echo "Einrichtung gescheitert." >&2; exit 1; }
echo "Phase 2: Dienste starten …"
setsid nohup node "$HIER/vorschau-dienste.mjs" --worktree "$WT" --port "$PORT" --zustand "$Z" >"$Z/dienste.log" 2>&1 </dev/null &
for _ in $(seq 1 60); do
  [[ -f $Z/vorschau.pids ]] && break
  sleep 0.5
done
[[ -f $Z/vorschau.pids ]] || { echo "Dienste nicht gestartet, siehe $Z/dienste.log" >&2; exit 1; }
for _ in $(seq 1 60); do curl -fsS "http://127.0.0.1:$PORT/gesund" >/dev/null 2>&1 && break; sleep 0.5; done
curl -fsS "http://127.0.0.1:$PORT/gesund" >/dev/null 2>&1 || { echo "Anwendung antwortet nicht, siehe $Z/anwendung.log" >&2; exit 1; }
echo
echo "Vorschau bereit (nur lokal):"
echo "  Startseite  http://127.0.0.1:$((PORT + 1))/"
echo "  Anwendung   http://127.0.0.1:$PORT/"
echo
cat "$Z/zugaenge.txt"
echo
echo "Beenden: $HIER/vorschau-beenden.sh"
