#!/usr/bin/env bash
# =====================================================================
#  einrichten.sh — Modell C (Vorveröffentlichung) einmalig einrichten
#  VORBEREITET, NICHT AKTIV. Führt NUR der Betreiber aus, als root,
#  zuerst mit --trocken. Claude führt es nie auf dem Server aus.
#
#    sudo bash deploy/vorab/einrichten.sh --trocken
#    sudo bash deploy/vorab/einrichten.sh
#  (im frisch geklonten Repository auf genau dem Commit aus dem PR;
#   optional --quelle <Repository-Wurzel>)
#
#  Tut — und sonst nichts:
#    1. prüft jede Quelldatei gegen deploy/vorab/MANIFEST.sha256
#    2. /usr/local/lib/centric/vorab/ (root, 755) mit vorab-ausliefern.sh,
#       vorab-website.sh und website/ (unveränderte Kopien aus
#       deploy/website/), alle root-eigen, für andere nicht beschreibbar;
#       gleiche Dateien bleiben unberührt (idempotent)
#    3. /etc/centric/phase NUR anlegen, wenn sie fehlt — mit „kunde“
#       (sicherer Ausgangswert: keine Autonomie). Den Wert
#       „vorveroeffentlichung“ setzt der Betreiber selbst (eigener Befehl).
#    4. /etc/sudoers.d/centric-vorab aus sudoers.vorlage (visudo -cf geprüft,
#       0440) — genau eine Regel für vorab-website.sh
#    5. VORAB-FREIGABEN.md im App-Verzeichnis NUR anlegen, wenn sie fehlt
#       (leer, Eigentümer admin, 600)
#
#  Nicht: Phase auf „vorveroeffentlichung“ setzen, authorized_keys,
#  deploy.sh/freigabe-lib.sh/compose.yml/.env/FREIGEGEBENE-IMAGES.md,
#  Caddy, Container.
#
#  Rückgabe: 0 · 2 Aufruf · 4 Quelle/Prüfsumme/sudoers · 6 Selbstschutz
# =====================================================================
set -euo pipefail

# Feste Werte; die Prüfungen ersetzen genau diese Zeilen in einer Wegwerfkopie.
LIB_VERZ="/usr/local/lib/centric/vorab"
PHASE_DATEI="/etc/centric/phase"
SUDOERS_DATEI="/etc/sudoers.d/centric-vorab"
PROD_VERZ="/opt/apps/centric-dienstplanung"
EIGENTUEMER="root"
BETRIEB_BENUTZER="admin"

fehler() { printf 'FEHLER: %s\n' "$*" >&2; }
hinweis() { printf '%s\n' "$*"; }
selbstschutz() { fehler "SELBSTSCHUTZ: $* — nichts angelegt."; exit 6; }

trocken=0
quelle="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
while (($#)); do
  case "$1" in
    --trocken) trocken=1; shift ;;
    --quelle)
      [[ $# -ge 2 && -d "$2" ]] || { fehler "--quelle braucht ein vorhandenes Verzeichnis"; exit 2; }
      quelle="$(cd "$2" && pwd -P)"; shift 2 ;;
    *) fehler "unbekanntes Argument: $1 (erlaubt: --trocken, --quelle <verz>)"; exit 2 ;;
  esac
done

((trocken)) || [[ "$(id -un)" == "$EIGENTUEMER" ]] || { fehler "nur als $EIGENTUEMER ausführen (sudo)"; exit 2; }
for z in "$LIB_VERZ" "$PHASE_DATEI" "$SUDOERS_DATEI" "$PROD_VERZ"; do
  [[ "$z" == /* && "$z" != *..* ]] || selbstschutz "$z ist kein sauberer absoluter Pfad"
done
[[ "$LIB_VERZ" != "$PROD_VERZ" && "$LIB_VERZ" != "$PROD_VERZ"/* ]] || selbstschutz "Skriptverzeichnis liegt im App-Verzeichnis (dort für admin beschreibbar)"
for z in "$LIB_VERZ" "$LIB_VERZ/website" "$PHASE_DATEI" "$(dirname "$PHASE_DATEI")" "$SUDOERS_DATEI" "$PROD_VERZ/VORAB-FREIGABEN.md"; do
  [[ ! -L "$z" ]] || selbstschutz "$z ist eine Verknüpfung"
done
[[ -d "$PROD_VERZ" ]] || { fehler "App-Verzeichnis $PROD_VERZ fehlt"; exit 4; }

DATEIEN=(
  "deploy/vorab/vorab-ausliefern.sh:vorab-ausliefern.sh:755"
  "deploy/vorab/vorab-website.sh:vorab-website.sh:755"
  "deploy/website/website-ausliefern.sh:website/website-ausliefern.sh:755"
  "deploy/website/website-lib.sh:website/website-lib.sh:644"
  "deploy/website/website-zurueck.sh:website/website-zurueck.sh:755"
  "deploy/website/centric-dienstplanung.de.caddy:website/centric-dienstplanung.de.caddy:644"
)
SUDOERS_QUELLE="deploy/vorab/sudoers.vorlage"
LISTE_QUELLE="deploy/vorab/VORAB-FREIGABEN.vorlage.md"

# --- 1. Prüfsummen ------------------------------------------------------------
command -v sha256sum >/dev/null 2>&1 || { fehler "sha256sum fehlt"; exit 4; }
manifest="$quelle/deploy/vorab/MANIFEST.sha256"
[[ -f "$manifest" ]] || { fehler "$manifest fehlt"; exit 4; }
hash_von() { sha256sum "$1" | cut -d' ' -f1; }
for z in "${DATEIEN[@]}" "$SUDOERS_QUELLE::" "$LISTE_QUELLE::"; do
  rel="${z%%:*}"
  [[ -f "$quelle/$rel" ]] || { fehler "Quelle fehlt: $rel"; exit 4; }
  soll="$(awk -v p="$rel" '$2 == p { print $1 }' "$manifest")"
  [[ "$soll" =~ ^[0-9a-f]{64}$ ]] || { fehler "MANIFEST.sha256 nennt $rel nicht"; exit 4; }
  [[ "$(hash_von "$quelle/$rel")" == "$soll" ]] || { fehler "Prüfsumme weicht ab: $rel — nichts angelegt"; exit 4; }
done
hinweis "Prüfsummen: alle Quelldateien = MANIFEST.sha256 ($(hash_von "$manifest"))"

if ((trocken)); then
  hinweis "TROCKENLAUF — es wird nichts angelegt."
  for z in "${DATEIEN[@]}"; do IFS=: read -r rel n modus <<<"$z"; hinweis "  $rel → $LIB_VERZ/$n ($EIGENTUEMER, $modus)"; done
  if [[ -e "$PHASE_DATEI" ]]; then hinweis "  $PHASE_DATEI bleibt unverändert"; else hinweis "  $PHASE_DATEI anlegen mit „kunde“ (keine Autonomie)"; fi
  hinweis "  $SUDOERS_DATEI aus $SUDOERS_QUELLE (visudo -cf, 0440)"
  if [[ -e "$PROD_VERZ/VORAB-FREIGABEN.md" ]]; then hinweis "  VORAB-FREIGABEN.md bleibt unverändert"; else hinweis "  $PROD_VERZ/VORAB-FREIGABEN.md anlegen (leer, $BETRIEB_BENUTZER, 600)"; fi
  hinweis "  NICHT berührt: authorized_keys, deploy.sh, compose.yml, .env, FREIGEGEBENE-IMAGES.md, Caddy, Container"
  exit 0
fi

# --- 2. Skripte ------------------------------------------------------------------
umask 022
install -d -o "$EIGENTUEMER" -m 755 "$LIB_VERZ" "$LIB_VERZ/website"
for z in "${DATEIEN[@]}"; do
  IFS=: read -r rel n modus <<<"$z"
  if [[ -f "$LIB_VERZ/$n" && "$(hash_von "$LIB_VERZ/$n")" == "$(hash_von "$quelle/$rel")" ]]; then
    chown "$EIGENTUEMER" "$LIB_VERZ/$n"; chmod "$modus" "$LIB_VERZ/$n"
    hinweis "unverändert $n"
  else
    tmp="$(mktemp "$LIB_VERZ/.einrichten.XXXXXX")"
    cp "$quelle/$rel" "$tmp"; chown "$EIGENTUEMER" "$tmp"; chmod "$modus" "$tmp"; mv -f "$tmp" "$LIB_VERZ/$n"
    hinweis "geschrieben $n"
  fi
done

# --- 3. Phase (nur anlegen, nie umstellen) ----------------------------------------
if [[ -e "$PHASE_DATEI" ]]; then
  hinweis "unverändert $PHASE_DATEI"
else
  install -d -o "$EIGENTUEMER" -m 755 "$(dirname "$PHASE_DATEI")"
  tmp="$(mktemp "$(dirname "$PHASE_DATEI")/.phase.XXXXXX")"
  printf 'kunde\n' >"$tmp"; chown "$EIGENTUEMER" "$tmp"; chmod 644 "$tmp"; mv -f "$tmp" "$PHASE_DATEI"
  hinweis "angelegt $PHASE_DATEI = kunde (Autonomie aus)"
fi

# --- 4. sudo-Regel -------------------------------------------------------------------
tmp="$(mktemp "$(dirname "$SUDOERS_DATEI")/.centric-vorab.XXXXXX")"
sed "s#@BETRIEB_BENUTZER@#$BETRIEB_BENUTZER#; s#@LIB_VERZ@#$LIB_VERZ#" "$quelle/$SUDOERS_QUELLE" >"$tmp"
chmod 440 "$tmp"; chown "$EIGENTUEMER" "$tmp"
visudo -cf "$tmp" >/dev/null || { rm -f "$tmp"; fehler "sudoers-Regel ungültig (visudo) — nicht eingespielt"; exit 4; }
mv -f "$tmp" "$SUDOERS_DATEI"
hinweis "geschrieben $SUDOERS_DATEI"

# --- 5. Vorab-Liste ------------------------------------------------------------------
if [[ -e "$PROD_VERZ/VORAB-FREIGABEN.md" ]]; then
  hinweis "unverändert VORAB-FREIGABEN.md"
else
  install -o "$BETRIEB_BENUTZER" -m 600 "$quelle/$LISTE_QUELLE" "$PROD_VERZ/VORAB-FREIGABEN.md"
  hinweis "angelegt VORAB-FREIGABEN.md (leer)"
fi
hinweis "eingerichtet. Phase bleibt, wie sie ist; Autonomie erst nach: echo vorveroeffentlichung | sudo tee $PHASE_DATEI"
