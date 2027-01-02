#!/usr/bin/env bash
# Graphify: immer vollständiger Neubau mit Plausibilitätsprüfung (die inkrementelle Aktualisierung verlor am
# 07.12.2026 über die Hälfte der Dateien). Exit 0 = Graph verwendbar; sonst liegt er nur als graph.json.ungeprueft vor.
# Aufruf: werkzeug/graph-neu.sh [--basis-annehmen]   (nach geprüfter, gewollter Abweichung)
set -euo pipefail
WURZEL="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
GRAPHIFY="${GRAPHIFY:-$WURZEL/.werkzeuge/venv/bin/graphify}"
ZIEL="$WURZEL/server"
STAND="${GRAPH_STAND:-$WURZEL/.werkzeuge/graph-stand.json}"
[ -x "$GRAPHIFY" ] || { echo "FEHLER: graphify fehlt: $GRAPHIFY" >&2; exit 2; }
rm -rf "$ZIEL/graphify-out"   # erzeugtes, von Git ausgenommenes Verzeichnis
( cd "$ZIEL" && timeout 600 "$GRAPHIFY" update . --no-cluster >/dev/null )
python3 -I - "$ZIEL" "$STAND" "${1:-}" <<'PY'
import hashlib, json, os, subprocess, sys
ziel, stand, wahl = sys.argv[1:4]
graph = os.path.join(ziel, "graphify-out", "graph.json")
d = json.load(open(graph))
knoten, kanten = len(d["nodes"]), len(d.get("links", d.get("edges", [])))
erfasst = {n.get("source_file") for n in d["nodes"]}
code = [f for f in subprocess.check_output(["git", "-C", ziel, "ls-files"], text=True).splitlines()
        if f.endswith((".mjs", ".js", ".jsx"))]
fehlt = sorted(set(code) - erfasst)
regeln = ""
for name in (".graphifyignore", ".gitignore", "../.graphifyignore", "../.gitignore"):
    p = os.path.join(ziel, name)
    if os.path.exists(p):
        regeln += name + "\0" + open(p, encoding="utf-8").read()
neu = {"knoten": knoten, "kanten": kanten, "dateien": len(code), "regeln": hashlib.sha256(regeln.encode()).hexdigest()}
gruende = []
if not code or knoten == 0 or kanten == 0:
    gruende.append("leerer Graph oder keine Code-Dateien")
if len(fehlt) > max(2, len(code) // 50):
    gruende.append(f"{len(fehlt)} von {len(code)} Code-Dateien fehlen, z. B. {fehlt[:5]}")
alt = json.load(open(stand)) if os.path.exists(stand) else None
if alt and wahl != "--basis-annehmen":
    for k in ("knoten", "kanten", "dateien"):
        if alt[k] and abs(neu[k] - alt[k]) / alt[k] > 0.10:
            gruende.append(f"{k}: {alt[k]} -> {neu[k]} (mehr als 10 %)")
    if alt["regeln"] != neu["regeln"]:
        gruende.append("Ausschlussregeln geändert")
print(f"Graph: {knoten} Knoten, {kanten} Kanten, {len(code) - len(fehlt)}/{len(code)} Code-Dateien erfasst")
if gruende:
    os.replace(graph, graph + ".ungeprueft")
    print("NICHT VERWENDBAR: " + "; ".join(gruende), file=sys.stderr)
    sys.exit(1)
json.dump(neu, open(stand, "w"))
print("VERWENDBAR")
PY
