#!/bin/bash
# CENTRIC-Website: reproduzierbares Auslieferungsarchiv aus dem geprueften Quellstand bauen. Liefert NICHTS aus.
#
# Nutzung:  bash website/archiv-bauen.sh [ziel-ordner]
#   Python 3 wird gesucht (python3, python) oder per WEBSITE_PYTHON vorgegeben.
#
# Ablauf (jeder Schritt bricht bei Abweichung mit Exit != 0 ab):
#   1 Quellstand: liegt website/ in einem Git-Arbeitsbaum, muss website/ dort unveraendert zum Commit sein
#     (sonst Abbruch); der Commit wird als QUELL_COMMIT ausgegeben. Ausserhalb von Git: QUELL_COMMIT=keiner.
#   2 Bau: build.py in einen Temp-Ordner, ohne CENTRIC_APP/CENTRIC_WEBSITE (Live-Adressen, wie die Pruefung).
#   3 Bindung an den geprueften Stand: Dateiliste und SHA-256 JEDER Datei = website/DIST-SHA256 (dieselbe Liste,
#     die pruefungen/website-quelle.test.js und der Pruefsatz gegen den Bau halten). Keine Datei mehr, keine weniger.
#   4 Archiv: tar mit './'-Praefix, sortierten Namen, festem Zeitstempel (UTC), Eigentuemer 0, normierten Rechten;
#     gzip ohne Name/Zeit. Gleicher Inhalt ergibt dieselbe Summe, unabhaengig von Rechner und Zeitzone (GNU tar).
#   5 Ausgabe als KEY=VALUE-Zeilen (fuer Menschen und Skripte):
#       ARCHIV=<pfad>  ARCHIV_SHA256=<64 hex>  QUELL_COMMIT=<commit|keiner>  DIST_LISTE_SHA256=<64 hex>  DATEIEN=<n>
#
# Verbindlich ist die ARCHIV_SHA256 aus dem Linux-CI/Workflow, der dieses Skript aus dem geprueften Quell-Commit
# selbst ausfuehrt; eine lokal (z. B. Windows/Git Bash) gebaute Summe ist nicht massgeblich. Keine freie
# Summen-Eingabe, kein Archiv von einem beschreibbaren Zweig (Sicherheitsreview #725 B-3).
# Auslieferung nur mit Freigabe (deploy/website/dist-bauen.md).
set -eo pipefail
set -u

HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LISTE="$HIER/DIST-SHA256"
ZIEL="${1:-}"
fehler() { echo "FEHLER: $*" >&2; exit 1; }

command -v tar >/dev/null && command -v gzip >/dev/null && command -v sha256sum >/dev/null \
  || fehler "tar, gzip und sha256sum werden gebraucht."
tar --version 2>/dev/null | head -n 1 | grep -q "GNU tar" || fehler "GNU tar wird gebraucht (--sort=name)."
[ -f "$LISTE" ] || fehler "website/DIST-SHA256 fehlt."

# 1 Quellstand
QUELL_COMMIT="keiner"
if command -v git >/dev/null && git -C "$HIER" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  if [ -n "$(git -C "$HIER" status --porcelain --untracked-files=all -- . 2>/dev/null)" ]; then
    fehler "website/ weicht vom Commit ab (git status). Nur ein eingecheckter, gepruefter Stand wird gebaut."
  fi
  QUELL_COMMIT="$(git -C "$HIER" rev-parse HEAD)"
fi

# Python 3
PY="${WEBSITE_PYTHON:-}"
if [ -z "$PY" ]; then
  for k in python3 python; do
    if command -v "$k" >/dev/null && "$k" -c 'import sys; sys.exit(0 if sys.version_info[0] == 3 else 1)' 2>/dev/null; then
      PY="$k"; break
    fi
  done
fi
[ -n "$PY" ] || fehler "Python 3 nicht gefunden (WEBSITE_PYTHON setzen)."

ARBEIT="$(mktemp -d)"
TEIL=""
trap 'rm -rf "$ARBEIT"; [ -z "$TEIL" ] || rm -f -- "$TEIL"' EXIT
DIST="$ARBEIT/dist"

# 2 Bau
env -u CENTRIC_APP -u CENTRIC_WEBSITE CENTRIC_OUT="$DIST" PYTHONDONTWRITEBYTECODE=1 \
  "$PY" -B -I "$HIER/build.py" >/dev/null || fehler "Bau (build.py) fehlgeschlagen."

# 3 Bindung an DIST-SHA256
SOLL_NAMEN="$ARBEIT/soll.txt"; IST_NAMEN="$ARBEIT/ist.txt"
grep -v '^[[:space:]]*$' "$LISTE" | sed -E 's/^[0-9a-f]{64}  //' | LC_ALL=C sort > "$SOLL_NAMEN"
(cd "$DIST" && find . -type f | sed 's#^\./##' | LC_ALL=C sort) > "$IST_NAMEN"
diff -u "$SOLL_NAMEN" "$IST_NAMEN" >&2 || fehler "Dateiliste des Baus weicht von website/DIST-SHA256 ab."
(cd "$DIST" && sha256sum --strict --quiet -c "$LISTE") >&2 || fehler "Pruefsumme einer gebauten Datei weicht von website/DIST-SHA256 ab."
DATEIEN="$(wc -l < "$IST_NAMEN" | tr -d ' ')"

# 4 Archiv
if [ -z "$ZIEL" ]; then ZIEL="$(mktemp -d)"; fi
mkdir -p -- "$ZIEL"
ARCHIV="$(cd -- "$ZIEL" && pwd)/centric-website-dist.tgz"
# Erst in eine Temp-Datei im Zielordner (gleiches Dateisystem, mv ist atomar), dann umbenennen; ein abgebrochener
# Lauf hinterlaesst kein halbes Archiv (die EXIT-Falle loescht die Temp-Datei).
TEIL="$ZIEL/.centric-website-dist.tgz.teil.$$"
(cd "$DIST" && TZ=UTC tar --format=gnu --sort=name --mtime='2026-11-04 00:00:00' --owner=0 --group=0 --numeric-owner \
  --mode='u=rwX,go=rX' -cf - .) | gzip -n -9 > "$TEIL"
mv -f -- "$TEIL" "$ARCHIV"

# 5 Ausgabe
echo "ARCHIV=$ARCHIV"
echo "ARCHIV_SHA256=$(sha256sum "$ARCHIV" | awk '{print $1}')"
echo "QUELL_COMMIT=$QUELL_COMMIT"
echo "DIST_LISTE_SHA256=$(sha256sum "$LISTE" | awk '{print $1}')"
echo "DATEIEN=$DATEIEN"
