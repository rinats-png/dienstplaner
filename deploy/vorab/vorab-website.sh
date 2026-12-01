#!/usr/bin/env bash
# =====================================================================
#  vorab-website.sh — Modell C: Website in der Vorveröffentlichungsphase
#  ausliefern (läuft als root über genau EINE sudo-Regel)
#
#  VORBEREITET, NICHT AKTIV.
#  Ort (fest, root-eigen): /usr/local/lib/centric/vorab/vorab-website.sh
#  sudo-Regel (/etc/sudoers.d/centric-vorab, aus sudoers.vorlage):
#    admin ALL=(root) NOPASSWD: /usr/local/lib/centric/vorab/vorab-website.sh
#  Aufruf nur durch vorab-ausliefern.sh:  sudo -n …/vorab-website.sh <64 hex> [--trocken]
#
#  Ablauf: Selbstschutz (Ort, Eigentum root) → Phasen-Schloss ERNEUT
#  (unabhängig vom Aufrufer) → Archiv von der FESTEN Quelle laden
#  (https, nur raw.githubusercontent.com/rinats-png/dienstplaner, Größe
#  begrenzt) → sha256 = Argument → Inhalt prüfen (keine absoluten Pfade,
#  kein „..“, keine Verknüpfungen/Geräte; index.html, 404.html, assets/)
#  → entpacken in frisches Temp-Verzeichnis → UNVERÄNDERTE root-eigene
#  Kopie von deploy/website/website-ausliefern.sh (Sicherung, Validierung,
#  Rollback) in leerer Umgebung (Vorgaben aus website-lib.sh).
#
#  Rückgabe: 0 · 2 Aufruf · 4 Archiv/Prüfsumme/Inhalt · 6 Selbstschutz ·
#  9 Phase erlaubt keine Autonomie · sonst website-ausliefern.sh
# =====================================================================
set -euo pipefail

LIB_VERZ="/usr/local/lib/centric/vorab"
PHASE_DATEI="/etc/centric/phase"
EIGENTUEMER="root"
PHASE_AUTONOM="vorveroeffentlichung"
QUELLE_URL="https://raw.githubusercontent.com/rinats-png/dienstplaner/website/dist/centric-website-dist.tgz"
MAX_BYTES=20000000

fehler() { printf 'FEHLER: %s\n' "$*" >&2; }
hinweis() { printf '%s\n' "$*"; }
selbstschutz() { fehler "SELBSTSCHUTZ: $* — nichts verändert."; exit 6; }
nur_eigentuemer() {
  [[ -e "$1" && ! -L "$1" ]] || return 1
  [[ "$(stat -c %U "$1" 2>/dev/null)" == "$EIGENTUEMER" ]] || return 1
  [[ -z "$(find "$1" -maxdepth 0 -perm /022 2>/dev/null)" ]]
}

(($# >= 1 && $# <= 2)) || { fehler "Aufruf: vorab-website.sh <64 hex> [--trocken]"; exit 2; }
[[ "$1" =~ ^[0-9a-f]{64}$ ]] || { fehler "keine sha256-Summe (64 Hex)"; exit 2; }
soll="$1"; trocken=0
if (($# == 2)); then [[ "$2" == "--trocken" ]] || { fehler "unbekanntes Argument: $2"; exit 2; }; trocken=1; fi

skript_verz="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
[[ "$skript_verz" == "$LIB_VERZ" ]] || selbstschutz "Skript liegt nicht in $LIB_VERZ"
for n in "$LIB_VERZ" "$LIB_VERZ/vorab-website.sh" "$LIB_VERZ/website" "$LIB_VERZ/website/website-ausliefern.sh" "$LIB_VERZ/website/website-lib.sh" "$LIB_VERZ/website/website-zurueck.sh"; do
  nur_eigentuemer "$n" || selbstschutz "$n gehört nicht $EIGENTUEMER, ist für andere beschreibbar oder eine Verknüpfung"
done

phase_lesen() {
  if nur_eigentuemer "$PHASE_DATEI" && [[ -f "$PHASE_DATEI" ]]; then
    head -c 64 "$PHASE_DATEI" | head -n 1 | tr -d '[:space:]'
  else
    printf '%s' "(fehlt oder ungültig)"
  fi
}
# Phase vor jedem irreversiblen Schritt erneut; $1 = Ort.
phase_noch() {
  local p; p="$(phase_lesen)"
  [[ "$p" == "$PHASE_AUTONOM" ]] && return 0
  fehler "Phase '$p' ≠ $PHASE_AUTONOM ($1) — autonome Auslieferung ist entzogen."
  return 1
}
phase_noch "Start" || exit 9

[[ "$QUELLE_URL" =~ ^https://raw\.githubusercontent\.com/rinats-png/dienstplaner/[A-Za-z0-9._/-]+\.tgz$ && "$QUELLE_URL" != *..* ]] ||
  selbstschutz "Quelle ist nicht in der Allowlist"
arbeit="$(mktemp -d "${TMPDIR:-/tmp}/centric-vorab-web.XXXXXX")"
trap 'rm -rf "$arbeit"' EXIT
archiv="$arbeit/dist.tgz"
curl -fsSL --proto '=https' --max-filesize "$MAX_BYTES" --max-time 120 -o "$archiv" "$QUELLE_URL" ||
  { fehler "Archiv nicht ladbar"; exit 4; }
ist="$(sha256sum "$archiv" | cut -d' ' -f1)"
[[ "$ist" == "$soll" ]] || { fehler "Prüfsumme des Archivs ($ist) ≠ angefordert ($soll) — nichts verändert"; exit 4; }
phase_noch "nach dem Laden" || exit 9

liste="$(tar -tvzf "$archiv")" || { fehler "Archiv unlesbar"; exit 4; }
if grep -Eq '^[^-d]' <<<"$liste"; then fehler "Archiv enthält Verknüpfungen oder Sonderdateien"; exit 4; fi
namen="$(tar -tzf "$archiv")"
if grep -Eq '^/|(^|/)\.\.(/|$)' <<<"$namen"; then fehler "Archiv enthält absolute Pfade oder '..'"; exit 4; fi
for pflicht in index.html 404.html assets/; do
  grep -Eq "^(\./)?${pflicht//./\\.}\$" <<<"$namen" || { fehler "Archiv ohne $pflicht"; exit 4; }
done

if ((trocken)); then
  hinweis "TROCKENLAUF — Archiv geprüft ($soll, $(wc -l <<<"$namen") Einträge); würde ausgeliefert über website-ausliefern.sh. Nichts verändert."
  exit 0
fi
mkdir "$arbeit/dist"
tar -xzf "$archiv" -C "$arbeit/dist" --no-same-owner --no-same-permissions
phase_noch "unmittelbar vor dem Umschalten" || exit 9
umgebung=(env -i "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH}" "HOME=/root" "LANG=C.UTF-8")
rc=0
"${umgebung[@]}" bash "$LIB_VERZ/website/website-ausliefern.sh" "$arbeit/dist" >"$arbeit/ausgabe" 2>&1 || rc=$?
cat "$arbeit/ausgabe"
if ((rc == 0)) && ! phase_noch "während des Umschaltens"; then
  # Entzug während des Laufs: zurück auf den Stand vor diesem Lauf (website-zurueck.sh, unverändert).
  stempel="$(sed -n 's#^[[:space:]]*sudo -E .*/website-zurueck\.sh \([A-Za-z0-9][A-Za-z0-9_.-]*\)$#\1#p' "$arbeit/ausgabe" | tail -n 1)"
  [[ -n "$stempel" ]] || { fehler "Stempel für den Rückweg nicht erkannt — website-zurueck.sh von Hand"; exit 8; }
  "${umgebung[@]}" bash "$LIB_VERZ/website/website-zurueck.sh" "$stempel" || exit 8
  exit 9
fi
exit "$rc"
