#!/usr/bin/env bash
# Lokaler Trockenlauf der VPS-Messung, isoliert (kein Netz): werkzeug/vps-messung/lokal.sh --messung NAME [--klein] [--ausgabe DATEI]
# Ohne --ausgabe wird das Ergebnis nur ausgegeben; mit --ausgabe liegt die Datei im Repository-Baum (isoliert.sh verdeckt /tmp).
set -eu
hier=$(cd "$(dirname "$0")/../.." && pwd)
cd "$hier"
for n in "$HOME"/.nvm/versions/node/v22*/bin; do [[ -x $n/node ]] && PATH=$n:$PATH; done
export PATH
exec werkzeug/isoliert.sh --zeit 1200 -- node werkzeug/vps-messung/lokal.mjs "$@"
