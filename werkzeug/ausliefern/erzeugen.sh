#!/usr/bin/env bash
# erzeugen.sh — erzeugt aus ausliefern.sh.vorlage das Auslieferungsskript für genau einen Wechsel (kein Umstellen von Hand).
#
#   erzeugen.sh --neu-digest sha256:<64 hex> --neu-rev <40 hex> --vor-digest sha256:<64 hex> --vor-rev <40 hex> [--ausgabe <Verzeichnis>]
#
#  Prüft vor dem Schreiben: Formate; NEU und VOR verschieden; das neue Abbild steht nicht in der eingebauten Sperrtabelle von
#  deploy/ruecksprung.sh (weder Bild-ID noch Commit); es bleibt kein Platzhalter übrig. Schreibt ausliefern-<neu8>.sh (Modus 700) und
#  die Prüfsumme daneben. Rein lokal: kein Netz, kein Docker, kein Zugriff auf einen Server.
#  Rückgabe: 0 erzeugt · 2 Aufruf · 3 abgelehnt
set -euo pipefail
HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HIER/../.." && pwd)"
VORLAGE="$HIER/ausliefern.sh.vorlage"
fehler() { printf 'erzeugen.sh: %s\n' "$*" >&2; }

nd="" nr="" vd="" vr="" aus="$PWD"
while (($#)); do
  case "$1" in
    --neu-digest) nd="${2:-}"; shift 2 ;;
    --neu-rev) nr="${2:-}"; shift 2 ;;
    --vor-digest) vd="${2:-}"; shift 2 ;;
    --vor-rev) vr="${2:-}"; shift 2 ;;
    --ausgabe) aus="${2:-}"; shift 2 ;;
    -h | --hilfe) sed -n '2,10p' "$0"; exit 0 ;;
    *) fehler "unbekannter Aufruf: $1"; exit 2 ;;
  esac
done
[[ "$nd" =~ ^sha256:[0-9a-f]{64}$ && "$vd" =~ ^sha256:[0-9a-f]{64}$ ]] || { fehler "Digests müssen sha256:<64 hex> sein"; exit 2; }
[[ "$nr" =~ ^[0-9a-f]{40}$ && "$vr" =~ ^[0-9a-f]{40}$ ]] || { fehler "Revisionen müssen 40 Hexzeichen haben"; exit 2; }
[[ -d "$aus" && ! -L "$aus" ]] || { fehler "Ausgabeverzeichnis fehlt oder ist ein Verweis"; exit 2; }
[[ -f "$VORLAGE" ]] || { fehler "Vorlage fehlt"; exit 2; }
[[ "$nd" != "$vd" && "$nr" != "$vr" ]] || { fehler "NEU und VOR müssen verschieden sein"; exit 3; }

# Eingebaute Sperrtabelle (eine Quelle): Zeilen $'sha256:<id>\t<commit>\t<grund>' in deploy/ruecksprung.sh
tabelle="$REPO/deploy/ruecksprung.sh"
[[ -f "$tabelle" ]] || { fehler "deploy/ruecksprung.sh fehlt: Sperrtabelle nicht prüfbar"; exit 3; }
gesperrt=0 n=0
while IFS= read -r z; do
  if [[ "$z" =~ ^[[:space:]]*\$\'(sha256:[0-9a-f]{64})\\t([0-9a-f]{40})\\t ]]; then
    n=$((n + 1))
    [[ "$nd" == "${BASH_REMATCH[1]}" || "$nr" == "${BASH_REMATCH[2]}" ]] && gesperrt=1
  fi
done <"$tabelle"
((n > 0)) || { fehler "Sperrtabelle in deploy/ruecksprung.sh nicht lesbar: abgelehnt"; exit 3; }
((gesperrt == 0)) || { fehler "das neue Abbild steht in der eingebauten Sperrtabelle: abgelehnt"; exit 3; }

# Schalter, die vor der Auslieferung aus sein müssen. Kennt das Rückwegabbild (VOR-Revision) den Plan-Nachtrag-Schalter, ist ein gesetzter
# Schalter für den Rückweg unschädlich; ist die Revision nicht lesbar, bleibt er in der Liste (fail-closed).
schalter_liste="CENTRIC_LOESCHWEG_KONTROLLIERT CENTRIC_LOESCHBUCH"
if vor_schalter="$(git -C "$REPO" show "$vr:server/lib/schalter.mjs" 2>/dev/null)" && grep -q 'planNachtragAn' <<<"$vor_schalter"; then :; else schalter_liste="CENTRIC_LOESCHWEG_KONTROLLIERT CENTRIC_PLAN_NACHTRAG CENTRIC_LOESCHBUCH"; fi
ziel="$aus/ausliefern-${nr:0:8}.sh"
[[ ! -e "$ziel" ]] || { fehler "$ziel existiert schon"; exit 3; }
tmp="$(mktemp "$aus/.ausliefern.XXXXXX")"
trap 'rm -f -- "$tmp"' EXIT
sed -e "s|@NEU_DIGEST@|$nd|g" -e "s|@NEU_REV@|$nr|g" -e "s|@NEU_KURZ@|${nr:0:8}|g" \
  -e "s|@SCHALTER_LISTE@|$schalter_liste|g" -e "s|@VOR_DIGEST@|$vd|g" -e "s|@VOR_REV@|$vr|g" -e "s|@VOR_KURZ@|${vr:0:8}|g" "$VORLAGE" >"$tmp"
if grep -q '@[A-Z_]*@' "$tmp"; then fehler "Platzhalter nicht ersetzt"; exit 3; fi
bash -n "$tmp" || { fehler "erzeugtes Skript ist syntaktisch fehlerhaft"; exit 3; }
chmod 700 "$tmp"
mv -f -- "$tmp" "$ziel"
trap - EXIT
(cd "$aus" && sha256sum "$(basename "$ziel")" >"$(basename "$ziel").sha256")
printf 'erzeugt: %s\n' "$ziel"
