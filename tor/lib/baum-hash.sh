#!/bin/bash -p
# =====================================================================
#  baum-hash.sh --konfig <verzeichnis> — Prüfsumme über die je Server entstehenden Dateien, die Quelle, Zugänge und
#  Sperren bestimmen (tor.conf, sperrliste, betreiber-schluessel, tor-schluessel); fehlt eine, geht genau das in die
#  Summe ein.
#  baum-hash.sh <verzeichnis> — eine Prüfsumme über den Code eines installierten Tors (E-DEPLOY-1a, M1).
#  baum-hash.sh --liste <verzeichnis> — die Zeilen, über die diese Prüfsumme gerechnet wird (zum Vergleich je Datei).
#  Dieselbe Rechnung für status (tor.sh), Installation und Gegenprobe: sha256 über die nach Namen sortierten
#  Zeilen „sha256  ./pfad“ aller regulären Dateien. Nicht enthalten sind die Dateien, die je Server entstehen
#  (Konfiguration, Sperren, Schlüssellisten). Dieses Skript prüft sich dabei selbst (M-1): Maßgeblich ist die vom
#  Betreiber getippte Zeile aus Systemwerkzeugen in docs/acc45/E-DEPLOY-1a-STAND-2026-12-08.md („Gegenprobe“); sie
#  rechnet genau diese Definition. Wer hier die Ausnahmen oder die Sortierung ändert, ändert sie dort mit. Ausgabe: 64 Hex-Zeichen. Rückgabe ungleich 0: nicht verlässlich.
# =====================================================================
set -euo pipefail
export LC_ALL=C PATH=/usr/bin:/bin
if (($# == 2)) && [[ "$1" == --konfig ]]; then
  cd -- "$2" || exit 2
  for f in tor.conf sperrliste betreiber-schluessel tor-schluessel; do
    if [[ -f "$f" && ! -L "$f" ]]; then sha256sum -- "./$f"; else printf 'fehlt  ./%s\n' "$f"; fi
  done | sha256sum | cut -d' ' -f1
  exit 0
fi
liste() {
  find . -type f ! -path ./tor.conf ! -path ./sperrliste ! -path ./betreiber-schluessel \
    ! -path ./tor-schluessel \
    ! -path ./erlaubte-signierer ! -path ./schluessel-sperre -print0 | sort -z | xargs -0 -r sha256sum --
}
if (($# == 2)) && [[ "$1" == --liste ]]; then
  cd -- "$2" || exit 2
  liste
  exit 0
fi
(($# == 1)) || exit 2
cd -- "$1" || exit 2
liste | sha256sum | cut -d' ' -f1
