#!/usr/bin/env bash
# ===========================================================================
# ZUGÄNGE ANLEGEN
#
# Legt in einem Zug an — und nur, was noch fehlt:
#
#   1. einen Betreiberzugang für die Konsole
#   2. drei Demobetriebe, die auf der Anmeldeseite ohne Code offenstehen
#   3. einen leeren Testbetrieb ohne jede Beispieldaten
#
# Das Skript ist absichtlich nicht Teil der Anwendung. Es ruft nur die
# Schnittstellen auf, die es ohnehin gibt, und schreibt die zurückgegebenen
# Codes in eine Datei — sie erscheinen jeweils genau einmal.
#
# Aufruf:
#
#     CENTRIC_ADMIN='<Wert aus den Umgebungsvariablen>' \
#       werkzeug/zugaenge-anlegen.sh
#
# Der leere Testbetrieb entsteht über den öffentlichen Selbststart (POST /starten). Der ist geschlossen, solange die
# Rechtstexte nicht freigegeben sind (zweiter Verschluss neben CENTRIC_SELBSTSTART); das Skript meldet das und bricht
# an dieser Stelle ab, nachdem Betreiber und Demobetriebe angelegt sind. Ist er offen, gibt CENTRIC_EINWILLIGUNG_STAND=<Stand>
# den freigegebenen Rechtstextstand an (SELBSTSTART-1); ohne die Angabe wird keine Zustimmung mitgeschickt.
#
# ---------------------------------------------------------------------------
# Warum das Skript wiederholbar sein muss
#
# Es ist einmal zweimal gelaufen. Danach standen alle drei Demobetriebe
# doppelt auf der Startseite, es gab zwei Betreibercodes und zwei
# Testbetriebe — und die Ausgabedatei des ersten Laufs war vom zweiten
# überschrieben, die ersten Codes damit verloren.
#
# Jetzt fragt das Skript vor jedem Schritt nach, was es schon gibt
# (GET /einrichten/uebersicht), überspringt Vorhandenes und meldet das.
# Ausgabedateien tragen die Uhrzeit und werden nie überschrieben. Ein
# zweiter Lauf legt nichts an, ein dritter auch nicht.
#
# Der Server hält zusätzlich dagegen: Ein zweiter aktiver Demozugang für
# denselben Betrieb und dieselbe Rolle wird mit 409 abgewiesen.
#
# ---------------------------------------------------------------------------
# Warum der Demoraum „demo-schau" heißen muss
#
# `/api/demo` lässt einen Zugang ohne Code nur dann durch, wenn sein Raum mit
# `demo-` beginnt (siehe server/funktionen/daten.mjs). Der Raumname trägt die
# Absicht — ein versehentlich als Demo gekennzeichneter Zugang auf einen
# echten Betrieb wäre sonst öffentlich.
# ===========================================================================

set -euo pipefail

SITE="${SITE:-https://app.centric-dienstplanung.de}"
RAUM="${RAUM:-demo-schau}"
TESTBETRIEB="${TESTBETRIEB:-Eigener Testbetrieb}"
AUSGABE="${AUSGABE:-zugaenge-$(date +%Y-%m-%d-%H%M%S).txt}"

if [ -z "${CENTRIC_ADMIN:-}" ]; then
  echo "CENTRIC_ADMIN ist nicht gesetzt." >&2
  echo "Der Wert steht in den Umgebungsvariablen des Containers (deploy/compose.yml)." >&2
  exit 1
fi

# WP-32d: In der Auslieferung ist der zweite Faktor auch für den Verwalterschlüssel Pflicht. Einen Nachweis (15 Minuten,
# nur für diesen Schlüssel) stellt POST /einrichten/zweifaktor {"aktion":"nachweis","zweifaktor":"<Code>"} aus; er geht
# als Kopf mit. Ohne CENTRIC_ZWEIFAKTOR_NACHWEIS wird nichts mitgeschickt.
ZF_KOPF=()
if [ -n "${CENTRIC_ZWEIFAKTOR_NACHWEIS:-}" ]; then
  ZF_KOPF=(-H "x-centric-zweifaktor-nachweis: ${CENTRIC_ZWEIFAKTOR_NACHWEIS}")
fi

# Zugangsbeschränkung der geschützten Live-QA (docs/CADDY-UND-XFF.md Abschnitt 8): Ist die App gesperrt, antwortet sie ohne
# den Kopf X-Centric-Zugang mit 403. Mit CENTRIC_APP_ZUGANG (genau 64 Zeichen 0-9a-f) geht er an SITE mit, nur über https
# (SITE ist die App-Basis, kein anderer Host). Ein anderer Wert oder eine Nicht-https-Basis bricht ab, ohne etwas zu senden;
# der Wert steht in keiner Meldung. Ohne die Variable bleibt alles wie bisher.
if [ -n "${CENTRIC_APP_ZUGANG:-}" ]; then
  _xt=0; case "$-" in *x*) _xt=1; set +x ;; esac
  _gueltig=0; if [[ "$CENTRIC_APP_ZUGANG" =~ ^[0-9a-f]{64}$ ]]; then _gueltig=1; fi
  if [ "$_gueltig" = 1 ]; then ZF_KOPF+=(-H "X-Centric-Zugang: ${CENTRIC_APP_ZUGANG}"); fi
  if [ "$_xt" = 1 ]; then set -x; fi
  if [ "$_gueltig" != 1 ]; then
    echo "CENTRIC_APP_ZUGANG ungültig: erwartet genau 64 Zeichen 0-9a-f (der Wert wird nicht ausgegeben). Nichts gesendet." >&2
    exit 1
  fi
  case "$SITE" in
    https://*) ;;
    *) echo "CENTRIC_APP_ZUGANG wird nur über https gesendet, SITE ist keine https-Adresse. Nichts gesendet." >&2; exit 1 ;;
  esac
  unset _xt _gueltig
fi

for werkzeug in curl jq; do
  if ! command -v "$werkzeug" >/dev/null 2>&1; then
    echo "$werkzeug fehlt. Bitte installieren (apt install $werkzeug)." >&2
    exit 1
  fi
done

# Die Ausgabedatei wird nie überschrieben — nicht einmal mit Absicht.
if [ -e "$AUSGABE" ]; then
  echo "$AUSGABE gibt es schon. Bitte AUSGABE anders setzen oder die Datei wegräumen." >&2
  exit 1
fi

# Ein Aufruf gegen /einrichten. Gibt die rohe Antwort aus.
einrichten() {
  curl -sS ${ZF_KOPF[@]+"${ZF_KOPF[@]}"} -X POST "$SITE/einrichten" \
    -H "content-type: application/json" \
    -H "authorization: Bearer $CENTRIC_ADMIN" \
    -d "$1"
}

# Holt den Zugangscode aus der Antwort — oder bricht mit der Fehlermeldung ab.
code_aus() {
  local antwort="$1" beschreibung="$2"
  local code
  code=$(printf '%s' "$antwort" | jq -r '.zugangscode // empty')
  if [ -z "$code" ]; then
    echo "FEHLGESCHLAGEN: $beschreibung" >&2
    printf '%s\n' "$antwort" >&2
    exit 1
  fi
  printf '%s' "$code"
}

# --------------------------------------------------------------------------
# Was gibt es schon?
#
# Eine Abfrage für alles: Zugänge des Demoraums und die Liste der
# Selbststarts. Ohne Codes, ohne Prüfsummen — nur das, was zum Vergleich
# nötig ist.
# --------------------------------------------------------------------------
UEBERSICHT=$(curl -sS ${ZF_KOPF[@]+"${ZF_KOPF[@]}"} "$SITE/einrichten/uebersicht?bestand=$RAUM" \
  -H "authorization: Bearer $CENTRIC_ADMIN")
if ! printf '%s' "$UEBERSICHT" | jq -e '.zugaenge' >/dev/null 2>&1; then
  echo "FEHLGESCHLAGEN: Übersicht von $SITE nicht lesbar." >&2
  printf '%s\n' "$UEBERSICHT" >&2
  exit 1
fi

# Aktive Zugänge einer Rolle im Raum — Anzahl.
aktive() {                     # rolle  [jq-Zusatzfilter]
  printf '%s' "$UEBERSICHT" | jq "[.zugaenge[] | select(.gesperrt == false and .rolle == \"$1\" ${2:-})] | length"
}

# --------------------------------------------------------------------------
# Welcher Betrieb steht wo? (W244)
#
# Die Reihenfolge im Raum ist keine feste Größe. Stelle und Kennung kommen
# deshalb aus dem Server (GET /einrichten/bindung, reiner Trockenlauf),
# gesucht wird über den Betriebsnamen. Alles wird geprüft, BEVOR irgendetwas
# entsteht: Passt etwas nicht, bricht das Skript ohne Änderung ab.
# --------------------------------------------------------------------------
DEMO_NAMEN=("Nordwacht Sicherheitsdienste" "Seniorenzentrum Lindenhof" "Steinbach Fertigung")
declare -A DEMO_LAGE=()       # Name -> Stelle, Kennung, Name im Server (Tabulator)

abbruch() {
  echo "ABBRUCH: $1" >&2
  echo "Prüfen mit GET $SITE/einrichten/bindung?bestand=$RAUM (docs/acc45/DEMORAUM-KENNUNGEN-2026-12-07.md)." >&2
  exit 1
}

# Setzt BINDUNG_STATUS und BINDUNG.
bindung_lesen() {
  local roh
  roh=$(curl -sS ${ZF_KOPF[@]+"${ZF_KOPF[@]}"} -w '\n%{http_code}' "$SITE/einrichten/bindung?bestand=$RAUM" \
    -H "authorization: Bearer $CENTRIC_ADMIN")
  BINDUNG_STATUS=${roh##*$'\n'}
  BINDUNG=${roh%$'\n'*}
}

# Genau ein Betrieb dieses Namens (auch mit „ GmbH") mit eindeutiger Kennung, sonst nichts.
betrieb_zu() {                 # name
  printf '%s' "$BINDUNG" | jq -er --arg n "$1" '.betriebe as $b
    | [$b[] | select(.name == $n or .name == ($n + " GmbH"))]
    | select(length == 1) | .[0] as $t
    | select(($t.id | type) == "string" and $t.id != "" and ([$b[] | select(.id == $t.id)] | length) == 1)
    | "\($t.stelle)\t\($t.id)\t\($t.name)"'
}

# Anzahl aktiver Demozugänge (Leitung), die zum jq-Filter passen.
demozugaenge() {               # filter  name  kennung  stelle
  printf '%s' "$UEBERSICHT" | jq --arg n "$2" --arg id "$3" --argjson s "$4" \
    "[.zugaenge[] | select(.gesperrt == false and .rolle == \"leitung\" and .demo == true) | select($1)] | length"
}

AUSSTEHEND=0
bindung_lesen
case "$BINDUNG_STATUS" in
  409) AUSSTEHEND=1 ;;
  200)
    for n in "${DEMO_NAMEN[@]}"; do
      lage=$(betrieb_zu "$n") \
        || abbruch "Im Raum $RAUM gibt es nicht genau einen Betrieb „$n\" mit eindeutiger Kennung. Nichts geändert."
      DEMO_LAGE[$n]=$lage
      IFS=$'\t' read -r stelle kennung _ <<< "$lage"
      [ "$(demozugaenge '.name == $n and .mandantId != $id' "$n" "$kennung" "$stelle")" -eq 0 ] \
        || abbruch "Ein aktiver Demozugang „$n\" ist nicht an diesen Betrieb ($kennung) gebunden. Nichts geändert."
      # Fehlt der Zugang, darf die Stelle nicht noch von einem anderen belegt sein (der Server wiese ihn mit 409 ab).
      if [ "$(demozugaenge '.mandantId == $id' "$n" "$kennung" "$stelle")" -eq 0 ]; then
        [ "$(demozugaenge '(.betrieb // 0) == $s' "$n" "$kennung" "$stelle")" -eq 0 ] \
          || abbruch "„$n\" steht an Stelle $stelle, dort ist ein aktiver Demozugang eines anderen Betriebs vermerkt. Nichts geändert."
      fi
    done
    ;;
  *) abbruch "Betriebe des Raums $RAUM nicht lesbar (HTTP $BINDUNG_STATUS). Nichts geändert." ;;
esac

ANGELEGT=0
UEBERSPRUNGEN=0
angelegt() { ANGELEGT=$((ANGELEGT + 1)); echo "   angelegt: $1"; }
uebersprungen() { UEBERSPRUNGEN=$((UEBERSPRUNGEN + 1)); echo "   vorhanden, übersprungen: $1"; }

umask 077
set -o noclobber   # und auch die Schale selbst überschreibt nichts
{
  echo "CENTRIC — Zugänge, angelegt am $(date '+%Y-%m-%d %H:%M')"
  echo "Site: $SITE"
  echo
  echo "Jeder Code erscheint nur einmal. Gespeichert ist auf dem Server nur"
  echo "seine Prüfsumme; verloren heißt verloren."
  echo
} > "$AUSGABE"
chmod 600 "$AUSGABE"

# --------------------------------------------------------------------------
# 1. Betreiberkonsole
#
# Sie zeigt die Mandanten des angegebenen Raums plus — aus einem eigenen,
# raumübergreifenden Vermerk — alle Selbststarts. Ein Betreiberzugang ist
# nie ein Demozugang: /api/demos filtert die Rolle heraus, und /api/demo
# weist sie zurück.
# --------------------------------------------------------------------------
echo "→ Betreiberzugang"
if [ "$(aktive betreiber)" -gt 0 ]; then
  uebersprungen "Betreiberzugang ($(aktive betreiber) aktiv)"
  {
    echo "BETREIBERKONSOLE"
    echo "  bereits vorhanden — kein neuer Code. Der bestehende Code gilt weiter."
    echo
  } >> "$AUSGABE"
else
  ANTWORT=$(einrichten "{\"name\":\"Betreiberkonsole\",\"bestand\":\"$RAUM\",\"rolle\":\"betreiber\",\"demo\":false}")
  BETREIBER=$(code_aus "$ANTWORT" "Betreiberzugang")
  angelegt "Betreiberzugang"
  {
    echo "BETREIBERKONSOLE"
    echo "  Code:  $BETREIBER"
    echo "  Raum:  $RAUM"
    echo "  Weg:   $SITE → Code eingeben"
    echo "  2FA:   In der Auslieferung (NODE_ENV=production) ist der zweite Faktor Pflicht (WP-32d)."
    echo "         Vor der ersten Anmeldung einrichten: Anmeldemaske → Code → Zwei-Faktor einrichten"
    echo "         (oder zweifaktorAktion beginnen/bestaetigen an /api/anmelden), Wiederherstellungscodes sichern."
    echo "         Verloren? werkzeug/betreiber-2fa-zuruecksetzen.mjs (docs/acc45/wp32d-nachweis.md)."
    echo
  } >> "$AUSGABE"
fi

# --------------------------------------------------------------------------
# 2. Die drei Demobetriebe
#
# Alle drei liegen im selben Raum. Welcher Betrieb an welcher Stelle steht,
# sagt der Server (Vorprüfung oben) — nie eine feste Zahl hier.
#
# Vorhanden heißt: ein aktiver Demozugang der Rolle Leitung, gebunden an die
# Kennung dieses Betriebs.
# --------------------------------------------------------------------------
demo() {                       # name  gruppe  hinweis
  echo "→ Demobetrieb: $1"
  local stelle kennung
  IFS=$'\t' read -r stelle kennung _ <<< "${DEMO_LAGE[$1]}"
  if [ "$(demozugaenge '.mandantId == $id' "$1" "$kennung" "$stelle")" -gt 0 ]; then
    uebersprungen "Demobetrieb $1"
    {
      echo "DEMO — $1"
      echo "  bereits vorhanden — kein neuer Code."
      echo
    } >> "$AUSGABE"
    return
  fi
  # Unmittelbar vor der Anlage erneut lesen: Stelle, Kennung und Name müssen unverändert sein.
  local antwort code jetzt
  bindung_lesen
  jetzt=""
  if [ "$BINDUNG_STATUS" = "200" ]; then jetzt=$(betrieb_zu "$1") || jetzt=""; fi
  [ "$jetzt" = "${DEMO_LAGE[$1]}" ] \
    || abbruch "Der Betrieb „$1\" hat sich während des Laufs geändert. Nicht angelegt; bereits erzeugte Codes stehen in $AUSGABE."
  antwort=$(einrichten "{\"name\":\"$1\",\"bestand\":\"$RAUM\",\"rolle\":\"leitung\",\"betrieb\":$stelle,\"demo\":true,\"gruppe\":\"$2\",\"hinweis\":\"$3\"}")
  code=$(code_aus "$antwort" "Demobetrieb $1")
  angelegt "Demobetrieb $1"
  {
    echo "DEMO — $1"
    echo "  Code:  $code   (wird auf der Anmeldeseite nicht gebraucht)"
    echo "  Zeigt: $3"
    echo
  } >> "$AUSGABE"
}

# Seit Oktober 2026 entstehen Codes nur für einen eingerichteten Raum, und
# den Demobestand legt der Betreiber an: mit seinem Code anmelden,
# „Demo-Bestand anlegen" wählen (/api/bestand-anlegen, Vorlage demo — der
# Server prüft die drei Kennungen m-nordwacht, m-lindenhof, m-steinbach in
# dieser Reihenfolge). Vorher entstanden die Codes hier, und der erste
# Browser, der hineinkam, schrieb den Bestand.
if [ "$AUSSTEHEND" -eq 1 ]; then
  echo "→ Demobetriebe: Raum $RAUM ist noch nicht eingerichtet — ausstehend"
  {
    echo "DEMO — ausstehend"
    echo "  Der Raum $RAUM ist noch nicht eingerichtet. Mit dem Betreibercode"
    echo "  anmelden, „Demo-Bestand anlegen\" wählen und dieses Skript danach"
    echo "  erneut aufrufen. Erst dann entstehen die drei Demozugänge."
    echo
  } >> "$AUSGABE"
else
  demo "Nordwacht Sicherheitsdienste" "Sicherheitsdienst" \
    "Zwei Standorte, Rufbereitschaft, Sachkunde nach 34a GewO"
  demo "Seniorenzentrum Lindenhof" "Pflege" \
    "Drei Wohnbereiche, Pflegefachkraftquote, Wechselschicht"
  demo "Steinbach Fertigung" "Produktion" \
    "Vollkonti im Werk, Staplerschein mit Ablaufdatum"
fi

# --------------------------------------------------------------------------
# 3. Der leere Testbetrieb
#
# Über /starten statt /einrichten. Der Unterschied ist genau der, um den es
# hier geht: /starten legt den Betrieb mit baueLeerenBetrieb() an — kein
# Beispielpersonal, keine erfundenen Dienstpläne, nur Name, Branche und
# Bundesland. /einrichten legt nur einen Code an; der Betrieb dahinter würde
# beim ersten Öffnen mit den drei Beispielmandanten gefüllt.
#
# /starten kennt keine Eindeutigkeit — jeder Aufruf ist ein neuer Raum mit
# Zufallsanhang. Vorhanden heißt deshalb: ein Selbststart mit diesem Namen,
# dessen Testzeitraum noch läuft.
# --------------------------------------------------------------------------
echo "→ Leerer Testbetrieb"
VORHANDEN=$(printf '%s' "$UEBERSICHT" \
  | jq -r --arg n "$TESTBETRIEB" '[.selbststarts[] | select(.name == $n and .abgelaufen == false)] | map(.raum) | join(", ")')
if [ -n "$VORHANDEN" ]; then
  uebersprungen "Testbetrieb ($VORHANDEN)"
  {
    echo "LEERER TESTBETRIEB — ohne jede Beispieldaten"
    echo "  bereits vorhanden: $VORHANDEN — kein neuer Betrieb, keine neuen Codes."
    echo
  } >> "$AUSGABE"
else
  START=$(curl -sS ${ZF_KOPF[@]+"${ZF_KOPF[@]}"} -X POST "$SITE/starten" \
    -H "content-type: application/json" \
    -d "$(jq -cn --arg n "$TESTBETRIEB" --arg st "${CENTRIC_EINWILLIGUNG_STAND:-}" \
      '{name: $n, branche: "sonstige", land: "HE", rollen: ["mitarbeiter"]}
       + (if $st == "" then {} else {einwilligung: {stand: $st, texte: ["agb", "datenschutz"]}} end)')")

  if ! printf '%s' "$START" | jq -e '.ok == true' >/dev/null 2>&1; then
    echo "FEHLGESCHLAGEN: Testbetrieb" >&2
    printf '%s\n' "$START" >&2
    if printf '%s' "$START" | grep -q 'nicht freigeschaltet'; then
      echo "Der öffentliche Selbststart ist geschlossen. Zwei Verschlüsse (docs/SELBSTSTART-SCHALTER.md):" >&2
      echo "  1. Schalter CENTRIC_SELBSTSTART nicht auf true." >&2
      echo "  2. Kein freigegebener Rechtstextstand (FREIGEGEBENER_STAND, server/lib/einwilligung.mjs) — solange die" >&2
      echo "     Rechtstexte nicht freigegeben sind, bleibt der Selbststart auch bei Schalter true zu." >&2
      echo "Ist er offen, muss der freigegebene Stand angegeben werden (CENTRIC_EINWILLIGUNG_STAND=<Stand>); damit wird im" >&2
      echo "Zustimmung zu AGB und Datenschutz mitgeschickt — das darf nur, wer die freigegebenen Texte gelesen und angenommen hat." >&2
      echo "Der Rest (Betreiber, Demobetriebe) wurde bereits angelegt; dieser Schritt kann später allein wiederholt werden." >&2
    fi
    if printf '%s' "$START" | grep -q 'einwilligung'; then
      echo "Der Selbststart verlangt die Zustimmung zum Rechtstextstand: CENTRIC_EINWILLIGUNG_STAND=<freigegebener Stand> setzen." >&2
    fi
    exit 1
  fi
  angelegt "Testbetrieb $(printf '%s' "$START" | jq -r '.raum')"
  {
    echo "LEERER TESTBETRIEB — ohne jede Beispieldaten"
    printf '%s' "$START" | jq -r '.zugaenge[] | "  Rolle: \(.rolle)\n  Code:  \(.code)"'
    printf '%s' "$START" | jq -r '"  Raum:  \(.raum)\n  Läuft ab: \(.laeuftAb)"'
    echo
  } >> "$AUSGABE"
fi

{
  echo "Ergebnis: $ANGELEGT angelegt, $UEBERSPRUNGEN übersprungen."
} >> "$AUSGABE"

echo
echo "Fertig: $ANGELEGT angelegt, $UEBERSPRUNGEN übersprungen. Alle Codes stehen in: $AUSGABE"
echo
if [ "$AUSSTEHEND" -eq 1 ]; then
  echo "Ausstehend: Raum $RAUM einrichten (Betreibercode → „Demo-Bestand anlegen\"),"
  echo "  danach dieses Skript erneut aufrufen."
fi
if [ "$ANGELEGT" -gt 0 ]; then
  echo "Noch zu tun:"
  echo "  1. $AUSGABE an einen sicheren Ort, dann löschen."
  echo "  2. Mit dem Betreibercode ein benanntes Verwalterkonto anlegen"
  echo "     (BEREITSTELLUNG.md, Schritt 5.1), danach CENTRIC_ADMIN entfernen."
fi
