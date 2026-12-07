#!/usr/bin/env bash
# =====================================================================
#  CENTRIC Alarmierung (W227) — Host-Skript, unabhängig vom Anwendungscontainer
#  Aufruf:  alarm.sh pruefen
#           alarm.sh ereignis <deploy-fehlgeschlagen|rueckweg|rueckweg-fehlgeschlagen|sicherung-fehlgeschlagen|probe>
#           alarm.sh umschliessen <deploy|sicherung> -- <Befehl> [Argumente]
#  Vorgabe TROCKENLAUF: gesendet wird nur mit ALARM_SENDEN=ja in der Konfiguration
#  (ALARM_KONFIG, sonst ~/centric-alarm/alarm.env). Meldungen sind feste Texte zu
#  festen Kennungen: nie Ausgaben, Pfade, Namen oder Fehlertexte.
#  Einrichtung, Grenzen, Rückweg: docs/BETRIEB-ALARMIERUNG.md
# =====================================================================
set +x # nie mitschreiben: Schlüssel und Ping-URL
set -uo pipefail
# Eigene Werte merken: der umschlossene Befehl bekommt umask und LC_ALL unverändert (M2).
URSPRUNG_UMASK="$(umask)"
URSPRUNG_LC_GESETZT="${LC_ALL+ja}"
URSPRUNG_LC="${LC_ALL-}"
umask 077
export LC_ALL=C

# --- Konfiguration (nur gelesen, nie ausgeführt) -----------------------
ALARM_SENDEN="nein"
ALARM_VON=""
ALARM_AN=""
ALARM_SCHLUESSEL_DATEI="$HOME/centric-alarm/resend.key"
ALARM_LEBENSZEICHEN_URL=""
ALARM_GESUND_URL="https://app.centric-dienstplanung.de/gesund"
ALARM_CONTAINER="centric-dp-web"
ALARM_PFADE="/ /opt/apps/centric-dienstplanung/data"
ALARM_SICHERUNG_VERZ="$HOME/sicherung"
ALARM_ZUSTAND_VERZ="$HOME/centric-alarm/zustand"
ALARM_MEMINFO="/proc/meminfo"
ALARM_ERSATZ_VERZ="/dev/shm/centric-alarm-$UID" # Arbeitsspeicher: Zustand bei voller Platte
ERSATZ=0
ALARM_SCHWELLE=2
ALARM_WIEDERHOLUNG_S=21600
ALARM_MINDESTABSTAND_S=1800
ALARM_EREIGNIS_SPERRE_S=600
ALARM_SICHERUNG_MAX_H=30
ALARM_PLATTE_WARNUNG=85
ALARM_PLATTE_KRITISCH=95
ALARM_SPEICHER_MIN_PROZENT=7
ALARM_SPERRE_S=5 # Wartezeit eines Ereignisses auf die Sperre
ALARM_FLATTER_FENSTER=6
ALARM_FLATTER_TREFFER=3
SENDEZEIT=20
KONFIG_FEHLER=0
KONFIG_UNGUELTIG=0 # ungültiger Zahlenwert: nichts prüfen, nichts senden, Rückgabe ungleich 0

KONFIG="${ALARM_KONFIG:-$HOME/centric-alarm/alarm.env}"

meldung_log() { printf '%s alarm: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }

konfig_fehler() { meldung_log "Konfiguration: $*"; KONFIG_FEHLER=1; }

konfig_ungueltig() { meldung_log "Konfiguration abgewiesen: $*"; KONFIG_UNGUELTIG=1; }

# Erlaubter Bereich je Zahlenwert: "<kleinster> <größter>"
bereich_zu() {
  case "$1" in
    ALARM_SCHWELLE | ALARM_FLATTER_FENSTER | ALARM_FLATTER_TREFFER) echo "1 30" ;;
    ALARM_WIEDERHOLUNG_S | ALARM_MINDESTABSTAND_S) echo "1 604800" ;;
    ALARM_EREIGNIS_SPERRE_S) echo "1 86400" ;;
    ALARM_SICHERUNG_MAX_H) echo "1 720" ;;
    ALARM_PLATTE_WARNUNG | ALARM_PLATTE_KRITISCH) echo "1 100" ;;
    ALARM_SPEICHER_MIN_PROZENT) echo "1 99" ;;
    ALARM_SPERRE_S) echo "1 60" ;;
    *) return 1 ;;
  esac
}

zahl_uebernehmen() { # <Name> <Wert>; der Wert erscheint nie in der Meldung
  local min max
  read -r min max <<<"$(bereich_zu "$1")"
  if [[ "$2" =~ ^[0-9]{1,7}$ ]] && ((10#$2 >= min && 10#$2 <= max)); then printf -v "$1" '%s' "$((10#$2))"
  else konfig_ungueltig "$1 muss eine ganze Zahl von $min bis $max sein"; fi
}

konfig_lesen() {
  [[ -e "$KONFIG" || -L "$KONFIG" ]] || return 0
  # Die Datei bestimmt Ziel und Versand: nur eine eigene, reguläre Datei mit Rechten 600/400, sonst Trockenlauf.
  if [[ ! -f "$KONFIG" || -L "$KONFIG" || ! -O "$KONFIG" || ! "$(stat -c %a "$KONFIG")" =~ ^[46]00$ ]]; then
    konfig_fehler "Datei verworfen (eigene Datei, kein Verweis, Rechte 600)"
    return 0
  fi
  local zeile name wert
  local vorgabe_url="$ALARM_GESUND_URL" vorgabe_container="$ALARM_CONTAINER"
  while IFS= read -r zeile || [[ -n "$zeile" ]]; do
    if [[ ! "$zeile" =~ ^(ALARM_[A-Z_]+)=(.*)$ ]]; then
      # Fast richtige Zeilen (Einrückung, export, Leerzeichen, fehlendes =) nicht still übergehen.
      [[ "$zeile" =~ ^[[:space:]]*(export[[:space:]]+)?(ALARM_[A-Z_]+) ]] &&
        konfig_ungueltig "${BASH_REMATCH[2]} steht nicht in der Form NAME=Wert"
      continue
    fi
    name="${BASH_REMATCH[1]}" wert="${BASH_REMATCH[2]}"
    wert="${wert%$'\r'}"
    [[ "$wert" =~ ^\"(.*)\"$ ]] && wert="${BASH_REMATCH[1]}"
    case "$name" in
      ALARM_SENDEN | ALARM_VON | ALARM_AN | ALARM_SCHLUESSEL_DATEI | ALARM_LEBENSZEICHEN_URL | ALARM_GESUND_URL | \
        ALARM_CONTAINER | ALARM_PFADE | ALARM_SICHERUNG_VERZ | ALARM_ZUSTAND_VERZ | ALARM_MEMINFO | ALARM_ERSATZ_VERZ)
        printf -v "$name" '%s' "$wert" ;;
      *)
        if bereich_zu "$name" >/dev/null; then zahl_uebernehmen "$name" "$wert"
        else meldung_log "Konfiguration: unbekannter Name $name"; fi ;;
    esac
  done <"$KONFIG"
  local url='^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._~/?=&%-]*)?$'
  if [[ ! "$ALARM_GESUND_URL" =~ $url ]]; then ALARM_GESUND_URL="$vorgabe_url"; konfig_fehler "ALARM_GESUND_URL ungültig, Vorgabe bleibt"; fi
  if [[ ! "$ALARM_CONTAINER" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]]; then ALARM_CONTAINER="$vorgabe_container"; konfig_fehler "ALARM_CONTAINER ungültig, Vorgabe bleibt"; fi
  ((ALARM_SCHWELLE <= ALARM_FLATTER_FENSTER)) || konfig_ungueltig "ALARM_SCHWELLE darf ALARM_FLATTER_FENSTER nicht übersteigen"
  ((ALARM_FLATTER_TREFFER <= ALARM_FLATTER_FENSTER)) || konfig_ungueltig "ALARM_FLATTER_TREFFER darf ALARM_FLATTER_FENSTER nicht übersteigen"
  ((ALARM_PLATTE_WARNUNG < ALARM_PLATTE_KRITISCH)) || konfig_ungueltig "ALARM_PLATTE_WARNUNG muss kleiner als ALARM_PLATTE_KRITISCH sein"
}

scharf() { [[ "$ALARM_SENDEN" == "ja" ]]; }

# --- Feste Texte --------------------------------------------------------
# Ausgabe: "<STUFE>|<Text>"; unbekannte Kennung: Rückgabe 1. Texte ohne " und \.
text_zu() {
  case "$1" in
    produktion-ausfall) echo "KRITISCH|Die öffentliche Gesundheitsadresse antwortet nicht mit 200." ;;
    gesundheit-nicht-lesbar) echo "KRITISCH|Die Detailprüfung im Container ist nicht lesbar." ;;
    container-nicht-aktiv) echo "KRITISCH|Der Anwendungscontainer läuft nicht." ;;
    container-unhealthy) echo "KRITISCH|Der Anwendungscontainer ist unhealthy." ;;
    container-neustart) echo "WARNUNG|Der Anwendungscontainer wurde neu gestartet." ;;
    speicher-oom) echo "KRITISCH|Der Anwendungscontainer wurde wegen Speichermangel beendet." ;;
    speicher-knapp) echo "KRITISCH|Der freie Arbeitsspeicher des Hosts ist knapp." ;;
    platte-warnung) echo "WARNUNG|Ein überwachtes Dateisystem ist fast voll (Platz oder Inodes)." ;;
    platte-kritisch) echo "KRITISCH|Ein überwachtes Dateisystem ist voll (Platz oder Inodes)." ;;
    platte-nicht-lesbar) echo "WARNUNG|Ein überwachtes Dateisystem ist nicht prüfbar." ;;
    sicherung-veraltet) echo "KRITISCH|Die letzte erfolgreiche Sicherung ist zu alt." ;;
    sicherung-unbekannt) echo "WARNUNG|Das Alter der letzten Sicherung ist nicht feststellbar." ;;
    sicherung-letzter-lauf) echo "KRITISCH|Der letzte Sicherungslauf endete mit Fehler." ;;
    sicherung-warnung) echo "WARNUNG|Der letzte Sicherungslauf endete mit Warnung." ;;
    sicherung-fehlgeschlagen) echo "KRITISCH|Ein Sicherungslauf ist fehlgeschlagen." ;;
    deploy-abgebrochen) echo "WARNUNG|Eine Auslieferung wurde vor dem Wechsel abgebrochen oder abgelehnt (auch: eine andere läuft bereits). Nichts wurde verändert." ;;
    deploy-fehlgeschlagen) echo "KRITISCH|Eine Auslieferung ist fehlgeschlagen." ;;
    rueckweg) echo "KRITISCH|Nach einer fehlgeschlagenen Auslieferung wurde automatisch zurückgesetzt." ;;
    rueckweg-fehlgeschlagen) echo "KRITISCH|Auslieferung fehlgeschlagen und der Rückweg wurde nicht sicher erreicht." ;;
    sicherheit-bremse-ausfall) echo "KRITISCH|Die Anfragebremse zählte wegen eines Ablagefehlers nur eingeschränkt." ;;
    sicherheit-widerrufbuch) echo "KRITISCH|Das Widerrufbuch meldet eine Auffälligkeit." ;;
    sicherheit-kontowiderrufbuch) echo "KRITISCH|Das Konto-Widerrufbuch meldet eine Auffälligkeit." ;;
    sicherheit-widerrufbuchsicherung) echo "KRITISCH|Sicherung der Widerrufbücher gestört oder Rücksprung erkannt." ;;
    sicherheit-zustellschluessel) echo "WARNUNG|Ein Zustellanbieter lehnt Schlüssel oder Absender ab." ;;
    daten-unlesbar) echo "KRITISCH|Der Dienst zählte unlesbare Datenbestände." ;;
    daten-journal) echo "WARNUNG|Der Dienst zählte Wiederanläufe aus dem Journal." ;;
    fehler-5xx) echo "WARNUNG|Gehäufte Serverfehler (5xx)." ;;
    fehler-429-last) echo "WARNUNG|Die Lastgrenze weist gehäuft Anfragen ab." ;;
    gesund-sperre | gesund-ablage | gesund-zustand) echo "KRITISCH|Eine Kernprüfung des Dienstes ist nicht in Ordnung." ;;
    gesund-platz | gesund-loeschlauf | gesund-planer | gesund-zustellung | gesund-bestandgroesse | gesund-schluessel | \
      gesund-umgebung | gesund-verwalter | gesund-fehler | gesund-sonstige)
      echo "WARNUNG|Eine Gesundheitsprüfung des Dienstes ist nicht in Ordnung." ;;
    probe) echo "PROBE|Probemeldung, kein Störfall." ;;
    *) return 1 ;;
  esac
}

# --- Versand ------------------------------------------------------------
schluessel_lesen() { # setzt SCHLUESSEL; Datei: eigene, regulär, Rechte 600
  SCHLUESSEL=""
  local d="$ALARM_SCHLUESSEL_DATEI"
  [[ -f "$d" && ! -L "$d" && -O "$d" ]] || { meldung_log "Schlüsseldatei fehlt, ist ein Verweis oder gehört nicht diesem Benutzer"; return 1; }
  [[ "$(stat -c %a "$d")" =~ ^[46]00$ ]] || { meldung_log "Schlüsseldatei braucht Rechte 600"; return 1; }
  IFS= read -r SCHLUESSEL <"$d" || true
  [[ "$SCHLUESSEL" =~ ^re_[A-Za-z0-9_-]{8,200}$ ]] || { SCHLUESSEL=""; meldung_log "Schlüsseldatei: Inhalt hat nicht die erwartete Form"; return 1; }
}

# senden <Kennung> <alarm|entwarnung>; 0 nur bei Annahme (bzw. Trockenlauf)
senden() {
  local kennung="$1" art="$2" eintrag stufe text betreff
  eintrag="$(text_zu "$kennung")" || { meldung_log "unbekannte Kennung, nichts gesendet"; return 1; }
  stufe="${eintrag%%|*}" text="${eintrag#*|}"
  if [[ "$art" == "entwarnung" ]]; then stufe="ENTWARNUNG" text="Der zuvor gemeldete Zustand besteht nicht mehr."; fi
  betreff="[CENTRIC] $stufe: $kennung"
  if ! scharf; then meldung_log "TROCKENLAUF, nicht gesendet: $betreff - $text"; return 0; fi
  local mail='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$'
  [[ "$ALARM_VON" =~ $mail && "$ALARM_AN" =~ $mail ]] || { meldung_log "ALARM_VON/ALARM_AN fehlen oder sind ungültig"; return 1; }
  schluessel_lesen || return 1
  local rumpf code
  # Kein Zwischenspeichern auf der Platte: der Versand muss auch bei voller Platte gelingen.
  printf -v rumpf '{"from":"%s","to":["%s"],"subject":"%s","text":"%s\\n\\nKennung: %s\\nZeit (UTC): %s\\nAnleitung: docs/BETRIEB-ALARMIERUNG.md"}' \
    "$ALARM_VON" "$ALARM_AN" "$betreff" "$text" "$kennung" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  # Schlüssel nur über die Standardeingabe (printf ist eingebaut): nie in der Prozessliste.
  code="$(printf 'header = "Authorization: Bearer %s"\n' "$SCHLUESSEL" |
    curl -q --silent --max-time "$SENDEZEIT" --output /dev/null --write-out '%{http_code}' --config - \
      --header 'Content-Type: application/json' --data-binary @<(printf %s "$rumpf") https://api.resend.com/emails 2>/dev/null)"
  SCHLUESSEL=""
  if [[ "$code" =~ ^2[0-9][0-9]$ ]]; then meldung_log "gesendet: $betreff"; return 0; fi
  meldung_log "Versand fehlgeschlagen (HTTP ${code:-000}): $betreff"
  return 1
}

# --- Zustand und Entprellung -------------------------------------------
# Neue Datei mit Inhalt: scheitert bei fehlendem Platz und bei fehlenden Inodes.
schreibbar() {
  local probe="$1/.probe-$$" rc=0
  { printf 'probe\n' >"$probe"; } 2>/dev/null || rc=1
  rm -f -- "$probe" 2>/dev/null
  return "$rc"
}

# Auf die volle Platte wird nichts freigeräumt (sonst pendelt die Ablage): dort bleiben die Lagen stehen,
# nur offene Meldungen wandern, damit sie nicht doppelt hinausgehen.
ersatz_fuellen() { # <Platte> <Ersatz>
  local f ziel
  for f in "$1"/*; do
    ziel="$2/${f##*/}"
    [[ -f "$f" && ! -e "$ziel" ]] && cp -- "$f" "$ziel" 2>/dev/null
    [[ "${f##*/}" == offen-* && -e "$ziel" ]] && rm -f -- "$f"
  done
  return 0
}

zurueckholen() { # <Ersatz> <Platte>: was nicht kopiert werden kann, bleibt
  local f
  for f in "$1"/*; do
    [[ -f "$f" ]] && cp -- "$f" "$2/" 2>/dev/null && rm -f -- "$f"
  done
  return 0
}

ablage_anlegen() {
  local art="trocken" platte ersatz
  scharf && art="echt" # Trockenlauf sperrt nie eine spätere echte Meldung
  platte="$ALARM_ZUSTAND_VERZ/$art" ersatz="$ALARM_ERSATZ_VERZ/$art"
  mkdir -p "$platte" 2>/dev/null
  if [[ -d "$platte" ]] && schreibbar "$platte"; then
    ABLAGE="$platte"
    [[ -d "$ersatz" && -O "$ALARM_ERSATZ_VERZ" && ! -L "$ALARM_ERSATZ_VERZ" ]] && zurueckholen "$ersatz" "$platte"
    return 0
  fi
  # Platte voll oder nicht schreibbar: Entprellung im Arbeitsspeicher weiterführen, kein Lebenszeichen.
  mkdir -m 700 "$ALARM_ERSATZ_VERZ" 2>/dev/null
  [[ -d "$ALARM_ERSATZ_VERZ" && ! -L "$ALARM_ERSATZ_VERZ" && -O "$ALARM_ERSATZ_VERZ" ]] &&
    mkdir -p "$ersatz" 2>/dev/null && schreibbar "$ersatz" || { meldung_log "Zustandsverzeichnis nicht schreibbar"; return 1; }
  meldung_log "Zustandsverzeichnis nicht schreibbar, Ersatz im Arbeitsspeicher"
  ABLAGE="$ersatz" ERSATZ=1
  ersatz_fuellen "$platte" "$ersatz"
}

sperren() { # <Wartezeit in Sekunden>
  local datei="$ALARM_ZUSTAND_VERZ/.sperre"
  ((ERSATZ)) && [[ ! -e "$datei" ]] && datei="$ALARM_ERSATZ_VERZ/.sperre"
  exec 8>"$datei"
  flock -w "$1" 8 || { meldung_log "Sperre nicht erhalten"; return 1; }
  VERSANDFEHLER=0
}

lage_lesen() { # <Kennung> -> ZAEHLER ZULETZT GEMELDET VERLAUF (Bitfolge der letzten Läufe)
  ZAEHLER=0 ZULETZT=0 GEMELDET=0 VERLAUF=0
  [[ -r "$ABLAGE/$1" ]] && read -r ZAEHLER ZULETZT GEMELDET VERLAUF <"$ABLAGE/$1"
  [[ "$ZAEHLER" =~ ^[0-9]+$ ]] || ZAEHLER=0
  [[ "$ZULETZT" =~ ^[0-9]+$ ]] || ZULETZT=0
  [[ "$GEMELDET" =~ ^[01]$ ]] || GEMELDET=0
  [[ "$VERLAUF" =~ ^[0-9]+$ ]] || VERLAUF=0
}
lage_schreiben() { printf '%d %d %d %d\n' "$ZAEHLER" "$ZULETZT" "$GEMELDET" "$VERLAUF" >"$ABLAGE/$1" || ERSATZ=1; }

# zustand_melden <Kennung> <1 liegt vor | 0 liegt nicht vor>
# Meldet nach ALARM_SCHWELLE Läufen in Folge ODER bei Flattern (TREFFER in den letzten FENSTER Läufen);
# Entwarnung erst nach ALARM_SCHWELLE unauffälligen Läufen in Folge.
zustand_melden() {
  local k="$1" aktiv="$2" jetzt abstand rest treffer=0 ruhig=0
  jetzt="$(date +%s)"
  lage_lesen "$k"
  ((aktiv)) || [[ -e "$ABLAGE/$k" ]] || return 0
  VERLAUF=$((((VERLAUF << 1) | (aktiv ? 1 : 0)) & ((1 << ALARM_FLATTER_FENSTER) - 1)))
  for ((rest = VERLAUF; rest > 0; rest >>= 1)); do treffer=$((treffer + (rest & 1))); done
  if ((aktiv)); then
    ((ZAEHLER < 1000000)) && ZAEHLER=$((ZAEHLER + 1))
    abstand="$ALARM_MINDESTABSTAND_S"
    ((GEMELDET)) && abstand="$ALARM_WIEDERHOLUNG_S"
    if (((ZAEHLER >= ALARM_SCHWELLE || treffer >= ALARM_FLATTER_TREFFER) && jetzt - ZULETZT >= abstand)); then
      if senden "$k" alarm; then ZULETZT="$jetzt" GEMELDET=1; else VERSANDFEHLER=1; fi
    fi
  else
    ZAEHLER=0
    for ((rest = 0; rest < ALARM_SCHWELLE && rest < ALARM_FLATTER_FENSTER; rest++)); do
      (((VERLAUF >> rest) & 1)) || ruhig=$((ruhig + 1))
    done
    if ((GEMELDET && ruhig >= ALARM_SCHWELLE)); then
      if senden "$k" entwarnung; then GEMELDET=0 VERLAUF=0; else VERSANDFEHLER=1; fi
    fi
  fi
  lage_schreiben "$k"
}

# Ereignis: sofort, mit Wiederholsperre. Der offen-Merker entsteht VOR Sperre und Versand (M1):
# scheitert eines davon oder wird der Lauf abgebrochen, holt "pruefen" die Meldung nach.
ereignis_vormerken() {
  text_zu "$1" >/dev/null || { meldung_log "unbekannte Kennung"; return 2; }
  : >"$ABLAGE/offen-$1"
}

ereignis_melden() {
  local k="$1" jetzt
  ereignis_vormerken "$k" || return
  jetzt="$(date +%s)"
  lage_lesen "ereignis-$k"
  if [[ "$k" != "probe" ]] && ((jetzt - ZULETZT < ALARM_EREIGNIS_SPERRE_S)); then
    meldung_log "Wiederholsperre: $k"
    rm -f -- "$ABLAGE/offen-$k"
    return 0
  fi
  if senden "$k" alarm; then
    ZULETZT="$jetzt"
    lage_schreiben "ereignis-$k"
    rm -f -- "$ABLAGE/offen-$k"
  else
    VERSANDFEHLER=1
    return 1
  fi
}

# Mehrere Ereignisse: erst alle vormerken, dann mit kurzer Wartezeit senden.
ereignisse() {
  local k rc=0
  ablage_anlegen || return 1
  for k in "$@"; do ereignis_vormerken "$k" || return; done
  if ((KONFIG_UNGUELTIG)); then meldung_log "nur vorgemerkt, nicht gesendet (Konfiguration abgewiesen)"; return 1; fi
  sperren "$ALARM_SPERRE_S" || return 1
  for k in "$@"; do ereignis_melden "$k" || rc=$?; done
  return "$rc"
}

# --- Prüfungen ----------------------------------------------------------
pruefe_erreichbarkeit() {
  local code
  code="$(curl -q --silent --max-time 10 --output /dev/null --write-out '%{http_code}' "$ALARM_GESUND_URL" 2>/dev/null)"
  if [[ "$code" == "200" ]]; then zustand_melden produktion-ausfall 0; else zustand_melden produktion-ausfall 1; fi
}

pruefe_container() {
  local roh status gesund neustarts oom id start jetzt alt_id="" alt_n=0 alt_start="" alt_zeit=""
  roh="$(timeout 20 docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}ohne{{end}} {{.RestartCount}} {{.State.OOMKilled}} {{.Id}} {{.State.StartedAt}}' "$ALARM_CONTAINER" 2>/dev/null)"
  read -r status gesund neustarts oom id start <<<"$roh"
  if [[ ! "${neustarts:-}" =~ ^[0-9]+$ ]]; then zustand_melden container-nicht-aktiv 1; return; fi
  zustand_melden container-nicht-aktiv "$([[ "$status" == running ]] && echo 0 || echo 1)"
  case "$gesund" in # "starting" ist noch keine Entwarnung
    unhealthy) zustand_melden container-unhealthy 1 ;;
    healthy | ohne) zustand_melden container-unhealthy 0 ;;
  esac
  [[ -r "$ABLAGE/merker-container" ]] && read -r alt_id alt_n alt_start alt_zeit <"$ABLAGE/merker-container"
  jetzt="$(date +%s)"
  # Neue Kennung (Auslieferung) ist kein Neustart. Die Startzeit zählt mit: Docker setzt RestartCount beim Hochfahren zurück.
  if [[ "$id" == "$alt_id" ]]; then
    if ((neustarts > alt_n)) || [[ -n "$alt_start" && "$start" != "$alt_start" ]]; then ereignis_melden container-neustart || true; fi
  fi
  # Nach dem automatischen Neustart steht OOMKilled wieder auf false: Docker-Ereignisse seit dem letzten Lauf lesen.
  if [[ "$oom" != true && "$id" == "$alt_id" && "$alt_zeit" =~ ^[0-9]+$ ]] &&
    [[ -n "$(timeout 20 docker events --since "$alt_zeit" --until "$jetzt" --filter "container=$id" --filter event=oom --format '{{.Action}}' 2>/dev/null)" ]]; then
    ereignis_melden speicher-oom || true
  fi
  printf '%s %s %s %s\n' "$id" "$neustarts" "${start:--}" "$jetzt" >"$ABLAGE/merker-container" || ERSATZ=1
  if [[ "$oom" == true ]]; then ALARM_SCHWELLE=1 zustand_melden speicher-oom 1; else zustand_melden speicher-oom 0; fi
}

# Läuft im Container (Detail gibt es nur über 127.0.0.1). Gibt NUR Namen und Stufen aus.
DETAIL_JS='fetch("http://127.0.0.1:3000/gesund?detail=1").then(r=>r.json()).then(e=>{const p=e.pruefungen;if(!p)process.exit(1);for(const [n,w] of Object.entries(p)){if(w.stufe==="ok")continue;console.log("pruefung "+n);if(n==="fehler")for(const u of w.ursachen||[])console.log("ursache "+u);if(n==="zustellung"&&((w.mail||{}).konfiguration>0||(w.push||{}).konfiguration>0))console.log("ursache zustellschluessel")}console.log("ende")}).catch(()=>process.exit(1))'
DETAIL_KENNUNGEN=(gesund-sperre gesund-ablage gesund-zustand gesund-platz gesund-loeschlauf gesund-planer gesund-zustellung
  gesund-bestandgroesse gesund-schluessel gesund-umgebung gesund-verwalter gesund-fehler gesund-sonstige
  sicherheit-widerrufbuch sicherheit-kontowiderrufbuch sicherheit-widerrufbuchsicherung sicherheit-bremse-ausfall
  sicherheit-zustellschluessel daten-unlesbar daten-journal fehler-5xx fehler-429-last)

pruefe_detail() {
  local aus art name k
  local -A aktiv=()
  aus="$(timeout 30 docker exec "$ALARM_CONTAINER" node -e "$DETAIL_JS" 2>/dev/null)"
  if [[ "$aus" != *ende ]]; then # unbekannt ist nicht "behoben": die übrigen Lagen bleiben stehen
    zustand_melden gesundheit-nicht-lesbar 1
    return
  fi
  zustand_melden gesundheit-nicht-lesbar 0
  while read -r art name; do
    k=""
    case "$art $name" in
      "pruefung widerrufbuch" | "pruefung kontowiderrufbuch" | "pruefung widerrufbuchsicherung") k="sicherheit-$name" ;;
      "pruefung sicherung" | "pruefung fehler") ;; # Sicherung prüft der Host selbst; Fehler nach Ursache
      "pruefung "*)
        k="gesund-$name"
        text_zu "$k" >/dev/null 2>&1 || k="gesund-sonstige" ;;
      "ursache bremse-ausfall") k="sicherheit-bremse-ausfall" ;;
      "ursache zustellschluessel") k="sicherheit-zustellschluessel" ;;
      "ursache unlesbar") k="daten-unlesbar" ;;
      "ursache journal") k="daten-journal" ;;
      "ursache 5xx") k="fehler-5xx" ;;
      "ursache 429-last") k="fehler-429-last" ;;
      "ursache "*) k="gesund-fehler" ;;
    esac
    [[ -n "$k" ]] && aktiv["$k"]=1
  done <<<"$aus"
  for k in "${DETAIL_KENNUNGEN[@]}"; do zustand_melden "$k" "${aktiv[$k]:-0}"; done
}

pruefe_platte() {
  local pfad wert schalter schlimmste=0 unlesbar=0
  for pfad in $ALARM_PFADE; do
    for schalter in -P -Pi; do
      wert="$(df "$schalter" -- "$pfad" 2>/dev/null | awk 'NR==2 {sub(/%$/,"",$5); print $5}')"
      if [[ "$wert" =~ ^[0-9]+$ ]]; then ((wert > schlimmste)) && schlimmste="$wert"
      elif [[ "$wert" != "-" ]]; then unlesbar=1; fi # "-": Dateisystem ohne Inode-Zählung
    done
  done
  zustand_melden platte-nicht-lesbar "$unlesbar"
  # Keine Entwarnung, solange ein Pfad unlesbar ist; "kritisch" entwarnt nie die Warnung.
  local kritisch=$((schlimmste >= ALARM_PLATTE_KRITISCH))
  local warnung=$((!kritisch && schlimmste >= ALARM_PLATTE_WARNUNG))
  if ((kritisch || !unlesbar)); then zustand_melden platte-kritisch "$kritisch"; fi
  if ((warnung || (!kritisch && !unlesbar))); then zustand_melden platte-warnung "$warnung"; fi
}

pruefe_speicher() {
  local prozent
  prozent="$(awk '$1=="MemTotal:"{t=$2} $1=="MemAvailable:"{a=$2} END{if(t>0) printf "%d", a*100/t}' "$ALARM_MEMINFO" 2>/dev/null)"
  [[ "$prozent" =~ ^[0-9]+$ ]] || return 0
  zustand_melden speicher-knapp "$((prozent < ALARM_SPEICHER_MIN_PROZENT))"
}

pruefe_sicherung() {
  local zeit="" epoche="" inhalt
  inhalt="$(cat "$ALARM_SICHERUNG_VERZ/letzte-erfolgreiche.json" 2>/dev/null)"
  [[ "$inhalt" =~ \"zeit\":\"([0-9TZ:+.-]+)\" ]] && zeit="${BASH_REMATCH[1]}"
  [[ -n "$zeit" ]] && epoche="$(date -d "$zeit" +%s 2>/dev/null)"
  if [[ "$epoche" =~ ^[0-9]+$ ]]; then
    zustand_melden sicherung-unbekannt 0
    zustand_melden sicherung-veraltet "$(($(date +%s) - epoche > ALARM_SICHERUNG_MAX_H * 3600))"
  else
    zustand_melden sicherung-unbekannt 1
  fi
  inhalt="$(cat "$ALARM_SICHERUNG_VERZ/status.json" 2>/dev/null)"
  # Fehlende oder unlesbare Datei entwarnt nichts; "fehler" entwarnt nie die Warnung.
  case "$inhalt" in
    *'"ergebnis":"fehler"'*) ALARM_SCHWELLE=1 zustand_melden sicherung-letzter-lauf 1 ;;
    *'"ergebnis":"warnung"'*)
      zustand_melden sicherung-letzter-lauf 0
      ALARM_SCHWELLE=1 zustand_melden sicherung-warnung 1 ;;
    *'"ergebnis":"ok"'*)
      zustand_melden sicherung-letzter-lauf 0
      zustand_melden sicherung-warnung 0 ;;
  esac
}

# Dead-man-Schalter: nur nach vollständigem Lauf ohne Versandfehler.
lebenszeichen() {
  [[ -n "$ALARM_LEBENSZEICHEN_URL" ]] || return 0
  if ! scharf; then meldung_log "TROCKENLAUF: kein Lebenszeichen"; return 0; fi
  [[ "$ALARM_LEBENSZEICHEN_URL" =~ ^https://[A-Za-z0-9._~:/?=\&%+-]+$ ]] || { meldung_log "Lebenszeichen-URL ungültig"; return 1; }
  printf 'url = "%s"\n' "$ALARM_LEBENSZEICHEN_URL" |
    curl -q --silent --fail --max-time 10 --output /dev/null --config - 2>/dev/null ||
    meldung_log "Lebenszeichen nicht zugestellt"
}

befehl_pruefen() {
  if ((KONFIG_UNGUELTIG)); then meldung_log "keine Prüfung, kein Lebenszeichen (Konfiguration abgewiesen)"; return 1; fi
  ablage_anlegen && sperren 120 || return 1
  local offen
  for offen in "$ABLAGE"/offen-*; do
    [[ -e "$offen" ]] && { ereignis_melden "${offen##*/offen-}" || true; }
  done
  pruefe_erreichbarkeit
  pruefe_container
  pruefe_detail
  pruefe_platte
  pruefe_speicher
  pruefe_sicherung
  if ((VERSANDFEHLER)); then meldung_log "Versandfehler: kein Lebenszeichen"; return 1; fi
  if ((ERSATZ)); then meldung_log "Zustand nicht auf der Platte: kein Lebenszeichen"; return 1; fi
  if ((KONFIG_FEHLER)); then meldung_log "Konfigurationsfehler: kein Lebenszeichen"; return 1; fi
  lebenszeichen
}

befehl_ereignis() { ereignisse "$1"; }

# Führt den Befehl unverändert aus, meldet nach dessen Rückgabewert und gibt ihn zurück.
# TERM/INT/HUP an den Umschlag gehen an das Kind; gewartet wird, bis es beendet ist (M3).
KIND="" SIGNAL="" SIGNAL_NEU=0
weiterreichen() {
  SIGNAL="$1" SIGNAL_NEU=1
  [[ -n "$KIND" ]] && kill -s "$1" "$KIND" 2>/dev/null
  return 0
}

befehl_umschliessen() {
  local art="$1" rc=0 trocken=0
  shift 2
  trap 'weiterreichen TERM' TERM
  trap 'weiterreichen INT' INT
  trap 'weiterreichen HUP' HUP
  (
    trap - INT QUIT # sonst ignoriert ein Hintergrundprozess diese Signale
    umask "$URSPRUNG_UMASK"
    if [[ -n "$URSPRUNG_LC_GESETZT" ]]; then export LC_ALL="$URSPRUNG_LC"; else unset LC_ALL; fi
    exec "$@"
  ) <&0 &
  KIND=$!
  [[ -n "$SIGNAL" ]] && kill -s "$SIGNAL" "$KIND" 2>/dev/null
  while :; do
    SIGNAL_NEU=0
    rc=0
    wait "$KIND" || rc=$?
    ((SIGNAL_NEU)) || break
  done
  KIND=""
  trap '' TERM INT HUP PIPE # die Meldung nicht mehr abbrechen (z. B. getrennte Sitzung)
  [[ " $* ${SSH_ORIGINAL_COMMAND:-} " == *" --trocken "* ]] && trocken=1
  local kennungen=()
  case "$art" in
    deploy) # Rückgaben siehe deploy.sh: 2 = Aufruffehler; 3, 4, 5, 7 = vor jedem Wechsel abgebrochen
      case "$rc" in      # (3 Digest gesperrt; 4 auch "läuft bereits"; 5 Bild; 7 Docker)
        0 | 2) ;;
        3 | 4 | 5 | 7) kennungen=(deploy-abgebrochen) ;;
        1) kennungen=(deploy-fehlgeschlagen rueckweg) ;;
        8) kennungen=(deploy-fehlgeschlagen rueckweg-fehlgeschlagen) ;;
        *) kennungen=(deploy-fehlgeschlagen) ;;
      esac
      ((trocken)) && kennungen=() ;;
    sicherung) ((rc != 0 && rc != 75)) && kennungen=(sicherung-fehlgeschlagen) ;; # 75 = gesperrt
  esac
  if ((${#kennungen[@]})); then
    SENDEZEIT=8 # den Rückgabewert nicht lange aufhalten
    (ereignisse "${kennungen[@]}") </dev/null >&2
  fi
  return "$rc"
}

nutzung() {
  sed -n '3,7s/^#  \{0,1\}//p' "${BASH_SOURCE[0]}" >&2
  return 2
}

haupt() {
  konfig_lesen
  case "${1:-}" in
    pruefen) (($# == 1)) || { nutzung; return; }; befehl_pruefen ;;
    ereignis) (($# == 2)) || { nutzung; return; }; befehl_ereignis "$2" ;;
    umschliessen)
      if (($# < 4)) || [[ "$2" != deploy && "$2" != sicherung ]] || [[ "$3" != "--" ]]; then nutzung; return; fi
      befehl_umschliessen "$2" "$3" "${@:4}" ;;
    *) nutzung ;;
  esac
}

haupt "$@"
