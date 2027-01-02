#!/usr/bin/env bash
# =====================================================================
#  CENTRIC — befüllte synthetische Wiederherstellungsprobe über den verschlüsselten Weg
#  (S-6, Betreiberentscheidung 04.12. Nr. 10: „0/0 Konten reicht nicht“) — NUR Test/CI, nie auf dem VPS.
#
#  Aufruf:  LAUFZEIT=docker BILD=<bild> befuellte-probe.sh      (gegen das gebaute Bild, wie auf dem VPS)
#           LAUFZEIT=node befuellte-probe.sh                   (Server-Code aus diesem Checkout, ohne Docker)
#  Optional: PROBE_ARBEIT=<leeres Verzeichnis>  PROBE_AUFHEBEN=1 (Arbeitsordner behalten, ohne Klartext-
#            Zwischenstände)  PROBE_STOERUNG=konto-weg|zustand-anders|kopie-veraendert (Gegenproben, müssen scheitern)
#
#  Kette — alles in einem eigenen 0700-Arbeitsordner, mit zufälligem Pfeffer und eigenem Kopienschlüssel:
#    1. befuellte-testdaten.mjs: 3 Räume, 6 Konten (1 gesperrt), 6 Codezugänge, 5 aktive zweite Faktoren,
#       Plan und Abwesenheiten; Zustand: Schlüsselepoche, Konto-Widerrufbuch
#    2. ablage-sicherung sichern → lokal/centric-sicherung-<UTC>/
#    3. kopien-verschluesseln verschluesseln → lokal/<name>.tar.gpg, Klartext entfernt (wie Schritt 6a)
#    4. entschluesseln in ein neues Verzeichnis → pruefen → wiederherstellen in ein leeres Ziel
#    5. Manifest-Abgleich (hilfen/abgleich.mjs), Bestände zählen (hilfen/bestaende-zaehlen.mjs, eigener leerer
#       Zustand), Inhaltsabgleich (befuellte-pruefung.mjs: Prüfsummen, Faktoren mit frischem Code)
#    6. Rückwegsatz: rueckweg-sichern.sh sichern → pruefen --gegen → entpacken; data, .env, compose.override.yml
#       byte-gleich, Zustandsdateien byte-gleich als zustand.nur-ansehen (nie unter dem Namen zustand)
#    7. Protokoll auf Geheimnisse des Laufs prüfen
#
#  Ausgabe: Protokoll (auch aus/protokoll.txt), letzte Zeile JSON. Exit 0 bestanden · 1 gescheitert · 2 Aufruf
# =====================================================================
set -Eeuo pipefail
umask 077

HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SICH="$(cd "$HIER/.." && pwd)"
WURZEL="$(cd "$SICH/../.." && pwd)"
LAUFZEIT="${LAUFZEIT:-docker}"
STOERUNG="${PROBE_STOERUNG:-}"
case "$LAUFZEIT" in
  node) command -v node >/dev/null || { echo "node fehlt" >&2; exit 2; } ;;
  docker) [[ -n "${BILD:-}" ]] || { echo "LAUFZEIT=docker braucht BILD" >&2; exit 2; } ;;
  *) echo "LAUFZEIT muss node oder docker sein" >&2; exit 2 ;;
esac
case "$STOERUNG" in ""|konto-weg|zustand-anders|kopie-veraendert) ;; *) echo "PROBE_STOERUNG unbekannt" >&2; exit 2 ;; esac
command -v gpg >/dev/null || { echo "gpg fehlt" >&2; exit 2; }

if [[ -n "${PROBE_ARBEIT:-}" ]]; then
  [[ -d "$PROBE_ARBEIT" && -z "$(ls -A "$PROBE_ARBEIT")" ]] || { echo "PROBE_ARBEIT muss ein leeres Verzeichnis sein" >&2; exit 2; }
  A="$(cd "$PROBE_ARBEIT" && pwd)"
else
  A="$(mktemp -d "${TMPDIR:-/tmp}/centric-befuellt-XXXXXX")"
fi
chmod 700 "$A"
mkdir -m 700 "$A/app" "$A/app/data" "$A/app/zustand" "$A/konfig" "$A/lokal" "$A/aus" "$A/tmp"
PROTOKOLL="$A/aus/protokoll.txt"
: >"$PROTOKOLL"
export TMPDIR="$A/tmp"

SCHRITT="vorbereiten"
ERGEBNIS="gescheitert"
declare -A Z=([raeume]=0 [konten]=0 [gesperrt]=0 [zugaenge]=0 [zweifaktor]=0 [abwesenheiten]=0 [planeintraege]=0
  [manifest]=0 [gleich]=0 [abweichend]=0 [fehlend]=0 [ueberzaehlig]=0 [zustand_dateien]=0 [rueckweg_teile]=0)
log() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*" | tee -a "$PROTOKOLL"; }
fehl() { log "FEHLER in Schritt $SCHRITT: $*"; exit 1; }
json_zahl() { sed -n "s/.*\"$1\":\([0-9][0-9]*\).*/\1/p" | head -n1; }

# shellcheck disable=SC2317,SC2329
ende() {
  local code=$?
  trap - EXIT
  set +e
  chmod -R u+rwX "$A" 2>/dev/null
  rm -rf -- "$A/zurueck" "$A/ziel" "$A/rueckweg-neu" "$A/hilfen" "$A/tmp"
  [[ "$ERGEBNIS" == "bestanden" ]] || log "Probe GESCHEITERT (Schritt $SCHRITT)"
  local j
  j="$(printf '{"art":"befuellte-probe","ergebnis":"%s","schritt":"%s","laufzeit":"%s"' "$ERGEBNIS" "$SCHRITT" "$LAUFZEIT")"
  for k in raeume konten gesperrt zugaenge zweifaktor abwesenheiten planeintraege manifest gleich abweichend fehlend \
    ueberzaehlig zustand_dateien rueckweg_teile; do j+=",\"$k\":${Z[$k]}"; done
  printf '%s}\n' "$j" | tee -a "$PROTOKOLL"
  [[ "${PROBE_AUFHEBEN:-}" == 1 ]] || rm -rf -- "$A"
  [[ "$ERGEBNIS" == "bestanden" ]] && exit 0
  exit $((code == 0 ? 1 : code == 2 ? 1 : code))
}
trap ende EXIT

# --- synthetische Geheimnisse: nur in Dateien (600), nie in Argumenten oder im Protokoll ----------------
printf 'CENTRIC_PFEFFER=%s\nCENTRIC_ADMIN=%s\n' "$(openssl rand -base64 32)" "$(openssl rand -hex 24)" >"$A/app/.env"
chmod 600 "$A/app/.env"
printf 'services: {}\n' >"$A/app/compose.override.yml"
PFEFFER="$(sed -n 's/^CENTRIC_PFEFFER=//p' "$A/app/.env")"
SCHL="$A/konfig/kopien.schluessel"
bash "$SICH/kopien-verschluesseln.sh" schluessel-anlegen "$SCHL" >/dev/null 2>&1 || fehl "Kopienschlüssel nicht angelegt"
log "Arbeitsordner angelegt (0700), Laufzeit $LAUFZEIT, Pfeffer und Kopienschlüssel zufällig (nur in Dateien)"

# Node-Lauf: DATEN ZUSTAND -- SKRIPT ARGS…  (gleiche Pfade innen und außen). ZUSTAND „-“: ohne CENTRIC_ZUSTAND,
# wie das Werkzeug in wiederherstellung-probe.sh (im_bild) — die Probe legt nie einen Zustand zurück.
HILFEN="$SICH/hilfen"
if [[ "$LAUFZEIT" == node ]]; then
  # Die Hilfen laden den Server-Code aus /app (Bild); hier ist /app der Checkout — nur diese Wurzel wird ersetzt.
  mkdir -m 700 "$A/hilfen"
  for h in abgleich.mjs bestaende-zaehlen.mjs; do
    sed "s#\"/app/server/lib/#\"$WURZEL/server/lib/#g" "$SICH/hilfen/$h" >"$A/hilfen/$h"
  done
  HILFEN="$A/hilfen"
  WERKZEUG="$WURZEL/werkzeug/ablage-sicherung.mjs"
else
  WERKZEUG="werkzeug/ablage-sicherung.mjs"
fi
lauf() {
  local daten="$1" zustand="$2"
  shift 3
  if [[ "$LAUFZEIT" == node ]]; then
    if [[ "$zustand" == - ]]; then
      CENTRIC_PFEFFER="$PFEFFER" CENTRIC_DATEN="$daten" CENTRIC_APP_WURZEL="$WURZEL" \
        CENTRIC_ABLAGE=dateien NODE_ENV=production PORT=1 env -u CENTRIC_ZUSTAND node "$@"
    else
      CENTRIC_PFEFFER="$PFEFFER" CENTRIC_DATEN="$daten" CENTRIC_ZUSTAND="$zustand" CENTRIC_APP_WURZEL="$WURZEL" \
        CENTRIC_ABLAGE=dateien NODE_ENV=production PORT=1 node "$@"
    fi
  else
    local z=(-e CENTRIC_ZUSTAND="$zustand")
    [[ "$zustand" == - ]] && z=()
    docker run --rm --network none --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
      --memory 512m --user "$(id -u):$(id -g)" --env-file "$A/app/.env" \
      -e CENTRIC_DATEN="$daten" ${z[@]+"${z[@]}"} -e CENTRIC_ABLAGE=dateien \
      -v "$A:$A" -v "$HIER:$HIER:ro" -v "$SICH/hilfen:$SICH/hilfen:ro" --entrypoint node "$BILD" "$@"
  fi
}

# --- 1. Testdaten -----------------------------------------------------------------------------------------
SCHRITT="testdaten"
lauf "$A/app/data" "$A/app/zustand" -- "$HIER/befuellte-testdaten.mjs" --erwartung "$A/aus/erwartung.json" \
  >"$A/aus/testdaten.txt" 2>&1 || { tail -n 5 "$A/aus/testdaten.txt" | sed 's/^/  | /' >&2; fehl "Testdaten nicht angelegt"; }
log "Testdaten: $(tail -n1 "$A/aus/testdaten.txt")"
Z[zustand_dateien]="$(find "$A/app/zustand" -type f | wc -l)"
log "Zustandsdateien der Quelle: ${Z[zustand_dateien]} ($(find "$A/app/zustand" -type f -printf '%f ' | sed 's/ $//'))"
((Z[zustand_dateien] >= 2)) || fehl "zu wenige Zustandsdateien"

# --- 2. Sicherung -----------------------------------------------------------------------------------------
SCHRITT="sichern"
lauf "$A/app/data" - -- "$WERKZEUG" sichern --quelle "$A/app/data" --ziel "$A/lokal" \
  >"$A/aus/sichern.txt" 2>&1 || fehl "ablage-sicherung sichern: $(tail -n1 "$A/aus/sichern.txt")"
NAME="$(sed -n 's|^Sicherung vollständig: .*/\(centric-sicherung-[0-9TZ]*\)$|\1|p' "$A/aus/sichern.txt")"
[[ -n "$NAME" && -f "$A/lokal/$NAME/FERTIG" ]] || fehl "Sicherung ohne FERTIG"
log "Sicherung: $NAME, $(sed -n 's/^  \([0-9]* Dateien, [0-9]* Bytes\)$/\1/p' "$A/aus/sichern.txt")"

# --- 3. verschlüsseln, Klartext weg (wie sicherung-ausser-haus.sh Schritt 6a) ------------------------------
SCHRITT="verschluesseln"
bash "$SICH/kopien-verschluesseln.sh" verschluesseln --schluessel "$SCHL" "$A/lokal/$NAME" "$A/lokal/$NAME.tar.gpg" \
  >>"$A/aus/gpg.txt" 2>&1 || fehl "verschlüsseln"
rm -rf -- "${A:?}/lokal/$NAME"
[[ "$(stat -c %a "$A/lokal/$NAME.tar.gpg")" == 600 ]] || fehl "Kopie nicht 600"
[[ -z "$(find "$A/lokal" -mindepth 1 ! -name '*.tar.gpg' -print -quit)" ]] || fehl "Klartext neben der Kopie"
log "verschlüsselt: $NAME.tar.gpg (600), Klartext entfernt, Schlüssel außerhalb von lokal/"
if [[ "$STOERUNG" == kopie-veraendert ]]; then
  printf '\x00\x01' | dd of="$A/lokal/$NAME.tar.gpg" bs=1 seek=200 conv=notrunc status=none
  log "Gegenprobe: verschlüsselte Kopie verändert"
fi

# --- 4. entschlüsseln, pruefen, wiederherstellen ------------------------------------------------------------
SCHRITT="entschluesseln"
bash "$SICH/kopien-verschluesseln.sh" entschluesseln --schluessel "$SCHL" "$A/lokal/$NAME.tar.gpg" "$A/zurueck" \
  >>"$A/aus/gpg.txt" 2>&1 || fehl "Kopie nicht entschlüsselbar (gpg weist sie ab)"
S="$A/zurueck/$NAME"
[[ -f "$S/FERTIG" ]] || fehl "entschlüsselte Sicherung ohne FERTIG"
log "entschlüsselt in ein neues Verzeichnis"
SCHRITT="pruefen"
mkdir -m 700 "$A/ziel" "$A/ziel/daten" "$A/ziel/zustand"     # eigener, LEERER Zustand — nie der der Quelle
lauf "$A/ziel/daten" - -- "$WERKZEUG" pruefen --sicherung "$S" >"$A/aus/pruefen.txt" 2>&1 ||
  fehl "ablage-sicherung pruefen: $(tail -n1 "$A/aus/pruefen.txt")"
SCHRITT="wiederherstellen"
lauf "$A/ziel/daten" - -- "$WERKZEUG" wiederherstellen --sicherung "$S" --ziel "$A/ziel/daten" \
  >"$A/aus/wiederherstellen.txt" 2>&1 || fehl "wiederherstellen: $(tail -n1 "$A/aus/wiederherstellen.txt")"
log "geprüft und in ein leeres Ziel wiederhergestellt"
if [[ "$STOERUNG" == konto-weg ]]; then
  weg="$(find "$A/ziel/daten/centric" -maxdepth 1 -type f -name 'account%3A*' -print -quit)"
  [[ -n "$weg" ]] || fehl "Gegenprobe: keine Kontodatei gefunden"
  rm -f -- "$weg"
  log "Gegenprobe: eine Kontodatei nach der Wiederherstellung entfernt"
fi

# --- 5. Abgleich ------------------------------------------------------------------------------------------
SCHRITT="manifest-abgleich"
AB="$(lauf "$A/ziel/daten" "$A/ziel/zustand" -- "$HILFEN/abgleich.mjs" "$S" "$A/ziel/daten" 2>/dev/null | tail -n1)" || true
for k in manifest gleich abweichend fehlend ueberzaehlig; do
  v="$(printf '%s' "$AB" | json_zahl "$k")"; [[ "$v" =~ ^[0-9]+$ ]] || fehl "Abgleich ohne Ergebnis"; Z[$k]="$v"
done
log "Manifest-Abgleich: ${Z[gleich]} gleich, ${Z[abweichend]} abweichend, ${Z[fehlend]} fehlend, ${Z[ueberzaehlig]} überzählig (Manifest ${Z[manifest]})"
((Z[manifest] > 0 && Z[gleich] == Z[manifest] && Z[abweichend] == 0 && Z[fehlend] == 0 && Z[ueberzaehlig] == 0)) ||
  fehl "Manifest-Abgleich nicht vollständig (Konten/Dateien fehlen)"

SCHRITT="bestaende-lesen"
ZA="$(lauf "$A/ziel/daten" "$A/ziel/zustand" -- "$HILFEN/bestaende-zaehlen.mjs" 2>/dev/null | tail -n1)" || true
lesbar="$(printf '%s' "$ZA" | json_zahl lesbar)"; bestaende="$(printf '%s' "$ZA" | json_zahl bestaende)"
konten="$(printf '%s' "$ZA" | json_zahl konten)"; zugaenge="$(printf '%s' "$ZA" | json_zahl zugaenge)"
log "Bestände lesbar: ${lesbar:-?} von ${bestaende:-?}, Konten: ${konten:-?}, Zugänge: ${zugaenge:-?}"
[[ "${lesbar:-x}" == 3 && "${bestaende:-x}" == 3 && "${konten:-x}" == 6 && "${zugaenge:-x}" == 6 ]] ||
  fehl "Bestände, Konten oder Zugänge nicht wie erwartet"

SCHRITT="inhaltsabgleich"
IA="$(lauf "$A/ziel/daten" "$A/ziel/zustand" -- "$HIER/befuellte-pruefung.mjs" "$A/aus/erwartung.json" 2>/dev/null | tail -n1)" || true
for k in raeume konten gesperrt zugaenge zweifaktor abwesenheiten; do
  v="$(printf '%s' "$IA" | json_zahl "$k")"; Z[$k]="${v:-0}"
done
Z[planeintraege]="$(printf '%s' "$IA" | json_zahl abweichungen)"; : "${Z[planeintraege]:=0}"
log "Inhalt: Räume ${Z[raeume]}, Abwesenheiten ${Z[abwesenheiten]}, Planeinträge ${Z[planeintraege]}, Konten: ${Z[konten]} (gesperrt ${Z[gesperrt]}), Zugänge ${Z[zugaenge]}, zweite Faktoren: ${Z[zweifaktor]} von 5"
[[ "$IA" == *'"ok":true'* ]] || fehl "Inhaltsabgleich: $(printf '%s' "$IA" | sed -n 's/.*"befunde":\(\[[^]]*\]\).*/\1/p')"

# --- 6. Rückwegsatz (data, zustand, .env, compose.override.yml) -------------------------------------------
SCHRITT="rueckweg"
ST="$(date -u +%Y%m%dT%H%M%SZ)"
CENTRIC_KOPIEN_WERKZEUG="$SICH/kopien-verschluesseln.sh" bash "$SICH/../rueckweg-sichern.sh" sichern --verz "$A/app" \
  --schluessel "$SCHL" --stempel "$ST" >>"$A/aus/gpg.txt" 2>&1 || fehl "Rückwegsatz nicht verschlüsselt"
mapfile -t TEILE < <(find "$A/app" -maxdepth 1 -name "*.vor-$ST.tar.gpg" -printf '%f\n')
Z[rueckweg_teile]="${#TEILE[@]}"
for t in "${TEILE[@]}"; do [[ "$(stat -c %a "$A/app/$t")" == 600 ]] || fehl "$t nicht 600"; done
CENTRIC_KOPIEN_WERKZEUG="$SICH/kopien-verschluesseln.sh" bash "$SICH/../rueckweg-sichern.sh" pruefen --verz "$A/app" \
  --schluessel "$SCHL" --stempel "$ST" --gegen "$A/app" >>"$A/aus/gpg.txt" 2>&1 || fehl "Rückwegsatz: pruefen --gegen"
CENTRIC_KOPIEN_WERKZEUG="$SICH/kopien-verschluesseln.sh" bash "$SICH/../rueckweg-sichern.sh" entpacken --verz "$A/app" \
  --schluessel "$SCHL" --stempel "$ST" --nach "$A/rueckweg-neu" >>"$A/aus/gpg.txt" 2>&1 || fehl "Rückwegsatz: entpacken"
if [[ "$STOERUNG" == zustand-anders ]]; then
  printf '{}' >"$A/rueckweg-neu/zustand.nur-ansehen/konto-widerrufe.json"
  log "Gegenprobe: Zustandsdatei im entpackten Satz verändert"
fi
[[ ! -e "$A/rueckweg-neu/zustand" ]] || fehl "zustand unter seinem Namen entpackt"
diff -r -q "$A/app/data" "$A/rueckweg-neu/data" >/dev/null || fehl "data weicht ab"
cmp -s "$A/app/.env" "$A/rueckweg-neu/.env" || fehl ".env weicht ab"
cmp -s "$A/app/compose.override.yml" "$A/rueckweg-neu/compose.override.yml" || fehl "compose.override.yml weicht ab"
diff -r -q "$A/app/zustand" "$A/rueckweg-neu/zustand.nur-ansehen" >/dev/null || fehl "zustand weicht ab (Zustandsdateien)"
[[ "$(stat -c %a "$A/rueckweg-neu/.env")" == 600 ]] || fehl ".env nach entpacken nicht 600"
log "Rückwegsatz $ST: ${Z[rueckweg_teile]} Teile (600), pruefen --gegen bestanden, data/.env byte-gleich, zustand.nur-ansehen byte-gleich (${Z[zustand_dateien]} Zustandsdateien)"

# --- 7. Geheimnisse im Protokoll? --------------------------------------------------------------------------
SCHRITT="geheimnisse"
while IFS= read -r zeile; do
  w="${zeile#*=}"
  [[ -n "$w" ]] && grep -qF -- "$w" "$PROTOKOLL" "$A/aus/"*.txt && fehl "ein Wert aus .env steht im Protokoll"
done <"$A/app/.env"
grep -qF -- "$(cat "$SCHL")" "$PROTOKOLL" "$A/aus/"*.txt && fehl "der Kopienschlüssel steht im Protokoll"
log "Protokoll ohne Geheimnisse (Pfeffer, Admin-Wert, Kopienschlüssel geprüft)"

SCHRITT="fertig"
ERGEBNIS="bestanden"
log "Probe bestanden: befüllt (3 Räume, 6 Konten, 6 Zugänge, 5 zweite Faktoren), verschlüsselt gesichert und wiederhergestellt"
