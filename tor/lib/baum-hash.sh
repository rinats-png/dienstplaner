#!/bin/bash -p
# =====================================================================
#  baum-hash.sh <verzeichnis> — eine Prüfsumme über den Code eines installierten Tors (E-DEPLOY-1a, M1).
#  Dieselbe Rechnung für status (tor.sh), Installation und Gegenprobe: sha256 über die nach Namen sortierten
#  Zeilen „sha256  ./pfad“ aller regulären Dateien. Nicht enthalten sind die Dateien, die je Server entstehen
#  (Konfiguration, Sperren, Schlüssellisten). Ausgabe: 64 Hex-Zeichen. Rückgabe ungleich 0: nicht verlässlich.
# =====================================================================
set -euo pipefail
export LC_ALL=C PATH=/usr/bin:/bin
(($# == 1)) || exit 2
cd -- "$1" || exit 2
find . -type f ! -path ./tor.conf ! -path ./sperrliste ! -path ./betreiber-schluessel \
  ! -path ./erlaubte-signierer ! -path ./schluessel-sperre -print0 | sort -z | xargs -0 -r sha256sum -- | sha256sum | cut -d' ' -f1
