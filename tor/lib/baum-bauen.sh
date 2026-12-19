#!/bin/bash -p
# =====================================================================
#  baum-bauen.sh <quelle> <ziel> — legt den Code-Baum des Tors (Ausführer-Modus, E-DEPLOY-1a) an, genau so, wie er
#  installiert wird. Dieselbe Funktion für die Installation (als root, danach gehört alles root) und für die
#  Gegenprobe tor-pruefsumme.yml (M1): Beide rechnen danach baum-hash.sh über <ziel> und müssen denselben Wert zeigen.
#  <quelle>: Wurzel eines Arbeitsbaums (Klon oder git-archive) · <ziel>: darf noch nicht bestehen.
#  Nur reguläre Dateien; ein Verweis in tor/ oder deploy/ bricht ab (N2). Rechte: 755, wenn die Quelle ausführbar ist,
#  sonst 644; Verzeichnisse 755. Konfiguration, Sperrliste und Betreiberliste entstehen je Server (Installation).
#  Rückgabe: 0 angelegt · 2 Aufruf · 3 Quelle unvollständig oder unsicher (Ziel kann halb angelegt sein).
# =====================================================================
set -euo pipefail
umask 022
export LC_ALL=C PATH=/usr/bin:/bin
(($# == 2)) || exit 2
Q="${1%/}" Z="${2%/}"
[[ -n "$Q" && -n "$Z" && -d "$Q/tor" && -d "$Q/deploy" && ! -L "$Q/tor" && ! -L "$Q/deploy" ]] || exit 2
[[ ! -e "$Z" && ! -L "$Z" ]] || exit 2
v="$(find "$Q/tor" "$Q/deploy" -type l -print -quit)"
[[ -z "$v" ]] || { echo "Verweis in der Quelle: ${v#"$Q"/}" >&2; exit 3; }

mkdir -m 755 -- "$Z"
datei() { # quelle-relativ ziel-relativ
  local m=644
  [[ -f "$Q/$1" && ! -L "$Q/$1" ]] || { echo "fehlt: $1" >&2; exit 3; }
  [[ ! -x "$Q/$1" ]] || m=755
  install -D -m "$m" -- "$Q/$1" "$Z/$2"
}
baum() { # quelle-verzeichnis ziel-verzeichnis: alle regulären Dateien, nach Namen sortiert
  local f
  [[ -d "$Q/$1" ]] || { echo "fehlt: $1" >&2; exit 3; }
  while IFS= read -r -d '' f; do
    [[ -f "$f" ]] || { echo "keine reguläre Datei: ${f#"$Q"/}" >&2; exit 3; }
    datei "${f#"$Q"/}" "$2/${f#"$Q/$1"/}"
  done < <(find "$Q/$1" ! -type d -print0 | sort -z)
}

# Tor
for f in tor.sh tor-ssh Dockerfile Dockerfile.dockerignore compose.yml pruefung/smoke.mjs pruefung/abbild.mjs docker-config/config.json \
  lib/ausfuehrer.sh lib/baum-hash.sh lib/sshd-stand.sh lib/inventur.sh lib/website.sh lib/website-tar.py lib/lockfile.py; do
  datei "tor/$f" "$f"
done
# Schalter (deploy/autonom/vps-deploy.sh) mit allem, was er über relative Pfade lädt
datei deploy/autonom/vps-deploy.sh schalter/autonom/vps-deploy.sh
datei deploy/autonom/bestand-lesen.mjs schalter/autonom/bestand-lesen.mjs
for f in freigabe-lib.sh haertung-pruefen.sh haertung-pruefen.py haertung-soll.json abschalten.sh rueckweg-sichern.sh rueckweg-daten.py ruecksprung.sh deploy-smoke.mjs; do
  datei "deploy/$f" "schalter/$f"
done
baum deploy/sicherung schalter/sicherung
# Sicherungsskripte (SICHERUNG_VERZ), die der Schalter als Betriebskonto aufruft
baum deploy/sicherung sicherung
