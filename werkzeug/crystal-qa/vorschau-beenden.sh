#!/usr/bin/env bash
# Crystal-QA (d): beendet die mit vorschau-starten.sh gestarteten Prozesse (nur PIDs aus vorschau.pids, nur wenn die Befehlszeile passt).
set -u
[[ -n ${CENTRIC_QA_ABLAGE:-} ]] || { echo "Umgebungsvariable CENTRIC_QA_ABLAGE fehlt." >&2; exit 2; }
Z="$CENTRIC_QA_ABLAGE/vorschau"
[[ -f $Z/vorschau.pids ]] || { echo "Keine Vorschau verzeichnet ($Z/vorschau.pids)."; exit 0; }
while read -r name pid port; do
  [[ $pid =~ ^[0-9]+$ ]] || continue
  if ! kill -0 "$pid" 2>/dev/null; then echo "$name (PID $pid): läuft nicht mehr."; continue; fi
  cmd=$(tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null)
  case "$name:$cmd" in
    anwendung:*server.mjs*|startseite:*vorschau-dienste.mjs*) ;;
    *) echo "$name (PID $pid): Befehlszeile passt nicht, nicht beendet." >&2; continue ;;
  esac
  kill -TERM "$pid" 2>/dev/null
  for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
  if kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid" 2>/dev/null; echo "$name (PID $pid, Port $port): beendet (KILL)."; else echo "$name (PID $pid, Port $port): beendet."; fi
done <"$Z/vorschau.pids"
rm -f "$Z/vorschau.pids"
# Wegwerfdaten und Codes entfernen (nur diese Vorschau).
rm -rf "$Z/daten" "$Z/daten-zustand" "$Z/bau" "$Z/server-env.json" "$Z/zugaenge.txt" "$Z/startseite"
