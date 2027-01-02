#!/usr/bin/env bash
# =====================================================================
#  CENTRIC Sicherungsalarm, Server-Lauf (Host, per cron alle 15 Minuten)
#  Aufruf:  server-lauf.sh            Lauf (senden nur mit ALARM_SENDEN=ja)
#           server-lauf.sh probe      genau eine gekennzeichnete Probemail
#  Liest die Statusdateien unter ~/sicherung NUR lesend, bewertet sie mit
#  werkzeug/sicherung-alarm.mjs in einem kurzlebigen Container aus dem Bild der
#  laufenden Anwendung und mailt über deren vorhandenen Versandweg
#  (server/lib/post-smtp.mjs, dieselben Zugangsdaten; nichts wird kopiert).
#  Ändert weder Anwendung noch Daten noch Sicherung. Meldungen sind feste Texte.
#  Einrichtung, Grenzen, Rückweg: docs/BETRIEB-SICHERUNGSALARM.md
# =====================================================================
set +x # nie mitschreiben: Zugangsdaten stehen zeitweise in der Umgebung dieses Prozesses
set -uo pipefail
umask 077
export LC_ALL=C

A="${ALARM_VERZ:-$HOME/centric-alarm}"
# Eigene Default-Dateien/Ordner, getrennt von deploy/alarm/alarm.sh (~/centric-alarm/alarm.env, ~/centric-alarm/zustand).
KONFIG="${ALARM_KONFIG:-$A/sicherung-alarm.env}"
ZUSTAND="$A/sicherung-zustand"
DOCKER="${ALARM_DOCKER:-docker}"

ALARM_SENDEN="nein"
ALARM_AN=""
ALARM_STATUS_VERZ="$HOME/sicherung"
ALARM_PROD_ENV="/opt/apps/centric-dienstplanung/.env"
ALARM_CONTAINER="centric-dp-web"
ALARM_IMAGE=""
ALARM_REPO="$HOME/sicherungsarchiv"   # Platzhalter: bei ALARM_LAGEBERICHT_VEROEFFENTLICHEN=ja den echten Pfad in sicherung-alarm.env setzen
ALARM_LAGEBERICHT_VEROEFFENTLICHEN="nein"
ALARM_SCHLUESSEL="ja"
ALARM_DATEN="/opt/apps/centric-dienstplanung/data"
ALARM_ZUSTAND_APP="/opt/apps/centric-dienstplanung/zustand"
ALARM_SCHLUESSEL_MODUL="/app/server/lib/sicherungsschluessel-ablauf.mjs"
ALARM_FRIST_S=120

meldung_log() { printf '%s sicherungsalarm: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }

# --- Konfiguration: nur gelesen, nie ausgeführt; eigene Datei mit Rechten 600 ---
konfig_lesen() {
  [[ -e "$KONFIG" || -L "$KONFIG" ]] || return 0
  if [[ ! -f "$KONFIG" || -L "$KONFIG" || ! -O "$KONFIG" || ! "$(stat -c %a "$KONFIG")" =~ ^[46]00$ ]]; then
    meldung_log "Konfiguration verworfen (eigene Datei, kein Verweis, Rechte 600)"
    return 1
  fi
  local zeile name wert
  while IFS= read -r zeile || [[ -n "$zeile" ]]; do
    [[ "$zeile" =~ ^(ALARM_[A-Z_]+)=(.*)$ ]] || continue
    name="${BASH_REMATCH[1]}" wert="${BASH_REMATCH[2]}"
    wert="${wert%$'\r'}"
    [[ "$wert" =~ ^\"(.*)\"$ ]] && wert="${BASH_REMATCH[1]}"
    case "$name" in
      ALARM_SENDEN | ALARM_AN | ALARM_STATUS_VERZ | ALARM_PROD_ENV | ALARM_CONTAINER | ALARM_IMAGE | ALARM_REPO | \
        ALARM_LAGEBERICHT_VEROEFFENTLICHEN | ALARM_SCHLUESSEL | ALARM_DATEN | ALARM_ZUSTAND_APP | ALARM_SCHLUESSEL_MODUL | ALARM_FRIST_S)
        printf -v "$name" '%s' "$wert" ;;
      *) meldung_log "Konfiguration: unbekannter Name $name" ;;
    esac
  done <"$KONFIG"
}

pruefe_empfaenger() {
  local roh="$1" mail='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$' teil n=0
  [[ -n "$roh" && "$roh" != *$'\n'* && "$roh" != *$'\r'* ]] || return 1
  [[ "$roh" != ,* && "$roh" != *, && "$roh" != *",,"* ]] || return 1
  local IFS=','
  local -a teile=()
  read -r -a teile <<<"$roh"
  for teil in "${teile[@]}"; do
    teil="${teil#"${teil%%[![:space:]]*}"}"
    teil="${teil%"${teil##*[![:space:]]}"}"
    [[ -n "$teil" && ${#teil} -le 254 && "$teil" =~ $mail ]] || return 1
    n=$((n + 1))
  done
  ((n >= 1 && n <= 5))
}

pruefe_werte() {
  local pfad='^/[A-Za-z0-9._/-]+$'
  [[ "$ALARM_SENDEN" == ja || "$ALARM_SENDEN" == nein ]] || { meldung_log "ALARM_SENDEN: ja oder nein"; return 1; }
  [[ "$ALARM_LAGEBERICHT_VEROEFFENTLICHEN" == ja || "$ALARM_LAGEBERICHT_VEROEFFENTLICHEN" == nein ]] || { meldung_log "ALARM_LAGEBERICHT_VEROEFFENTLICHEN: ja oder nein"; return 1; }
  [[ "$ALARM_SCHLUESSEL" == ja || "$ALARM_SCHLUESSEL" == nein ]] || { meldung_log "ALARM_SCHLUESSEL: ja oder nein"; return 1; }
  if [[ "$ALARM_SENDEN" == ja || "${1:-}" == probe ]]; then
    pruefe_empfaenger "$ALARM_AN" || { meldung_log "ALARM_AN fehlt oder ist ungültig"; return 1; }
  fi
  local v
  for v in ALARM_STATUS_VERZ ALARM_PROD_ENV ALARM_REPO ALARM_DATEN ALARM_ZUSTAND_APP ALARM_SCHLUESSEL_MODUL; do
    [[ "${!v}" =~ $pfad ]] || { meldung_log "$v ist kein absoluter, einfacher Pfad"; return 1; }
  done
  [[ "$ALARM_CONTAINER" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || { meldung_log "ALARM_CONTAINER ungültig"; return 1; }
  [[ -z "$ALARM_IMAGE" || "$ALARM_IMAGE" =~ ^(sha256:[0-9a-f]{64}|centric-dp:[0-9a-f]{8})$ ]] || { meldung_log "ALARM_IMAGE ungültig"; return 1; }
  if [[ ! "$ALARM_FRIST_S" =~ ^[0-9]{1,3}$ ]] || ((ALARM_FRIST_S < 2 || ALARM_FRIST_S > 600)); then meldung_log "ALARM_FRIST_S: 2 bis 600"; return 1; fi
  [[ -d "$ALARM_STATUS_VERZ" ]] || { meldung_log "Statusverzeichnis fehlt"; return 1; }
  [[ -f "$A/werkzeug/sicherung-alarm.mjs" ]] || { meldung_log "Werkzeug fehlt ($A/werkzeug/sicherung-alarm.mjs)"; return 1; }
}

# Das Bild der laufenden Anwendung (hat den Versandweg und dieselbe Laufzeit); sonst das eingetragene.
bild_bestimmen() {
  local id
  id="$(timeout 20 "$DOCKER" inspect --format '{{.Image}}' "$ALARM_CONTAINER" 2>/dev/null)" || id=""
  if [[ "$id" =~ ^sha256:[0-9a-f]{64}$ ]]; then BILD="$id"; return 0; fi
  if [[ -n "$ALARM_IMAGE" ]]; then BILD="$ALARM_IMAGE"; return 0; fi
  meldung_log "kein Anwendungsbild bestimmbar (Container nicht gefunden, ALARM_IMAGE leer)"
  return 1
}

# Zugangsdaten des Versandwegs aus der .env der Anwendung: nur diese Namen, nur in der Umgebung dieses Prozesses, nie in
# einer Befehlszeile (docker run -e NAME ohne Wert übernimmt aus der Umgebung). Passwörter werden nie ausgegeben.
UMGEBUNG_NAMEN=(CENTRIC_MAIL_WEG CENTRIC_SMTP_HOST CENTRIC_SMTP_PORT CENTRIC_SMTP_SICHER CENTRIC_SMTP_BENUTZER CENTRIC_SMTP_PASSWORT CENTRIC_SMTP_ABSENDER CENTRIC_ABLAGE)
umgebung_lesen() {
  [[ -f "$ALARM_PROD_ENV" && -r "$ALARM_PROD_ENV" ]] || { meldung_log "Umgebungsdatei der Anwendung nicht lesbar"; return 1; }
  local zeile name wert n
  while IFS= read -r zeile || [[ -n "$zeile" ]]; do
    [[ "$zeile" =~ ^([A-Z][A-Z0-9_]*)=(.*)$ ]] || continue
    name="${BASH_REMATCH[1]}" wert="${BASH_REMATCH[2]}"
    wert="${wert%$'\r'}"
    [[ "$wert" =~ ^\"(.*)\"$ || "$wert" =~ ^\'(.*)\'$ ]] && wert="${BASH_REMATCH[1]}"
    for n in "${UMGEBUNG_NAMEN[@]}"; do
      if [[ "$name" == "$n" ]]; then export "$name=$wert"; fi
    done
  done <"$ALARM_PROD_ENV"
}

# Enthält das Anwendungsbild das Prüfmodul der Sicherungsschlüssel? Ohne Netz, ohne Einhängungen, ohne Zugangsdaten.
modul_im_bild() {
  timeout 30 "$DOCKER" run --rm --pull never --network none --user "$(id -u):$(id -g)" --read-only --cap-drop ALL --security-opt no-new-privileges \
    --memory 64m --pids-limit 16 --entrypoint test "$BILD" -f "$ALARM_SCHLUESSEL_MODUL" >/dev/null 2>&1
}

lageberichtveroeffentlichen() {
  [[ "$ALARM_LAGEBERICHT_VEROEFFENTLICHEN" == ja ]] || return 0
  local quelle="$ZUSTAND/lagebericht.json" ziel="$ALARM_REPO/lagebericht.json" tmp
  if [[ ! -s "$quelle" ]] || ! jq -e . "$quelle" >/dev/null 2>&1; then meldung_log "Lagebericht nicht veröffentlicht (fehlt oder ungültig)"; return 1; fi
  [[ -d "$ALARM_REPO" && -f "$ALARM_REPO/config" ]] || { meldung_log "Lagebericht nicht veröffentlicht (Repository nicht gefunden)"; return 1; }
  tmp="$ziel.neu.$$"
  cp -- "$quelle" "$tmp" && sync "$tmp" 2>/dev/null; mv -f -- "$tmp" "$ziel" || { rm -f -- "$tmp"; meldung_log "Lagebericht nicht veröffentlicht (Schreibfehler)"; return 1; }
}

# Fällt der Lauf selbst aus (Konfiguration, Bild, Umgebung, Frist, Werkzeug), kann er nichts mailen: Er legt dann einen
# Lagebericht mit fester kritischer Meldung ab. Der Lenovo holt ihn, spiegelt die Meldung und nennt die Ursache, statt nur
# "Lagebericht ausgeblieben" zu melden. Der Mailstand und die übrigen offenen Meldungen des letzten Berichts bleiben erhalten.
ausfall_melden() {
  local id="$1" text="$2"
  [[ "$ALARM_LAGEBERICHT_VEROEFFENTLICHEN" == ja ]] || return 0
  [[ "$ALARM_REPO" =~ ^/[A-Za-z0-9._/-]+$ && -d "$ALARM_REPO" && -f "$ALARM_REPO/config" ]] || return 0
  command -v jq >/dev/null 2>&1 || return 0
  local jetzt ziel="$ALARM_REPO/lagebericht.json" basis="" tmp b
  jetzt="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  for b in "$ziel" "$ZUSTAND/lagebericht.json"; do
    if [[ -s "$b" ]] && jq -e '.version == 1 and .art == "sicherung-lagebericht" and (.offen | type) == "array"' "$b" >/dev/null 2>&1; then basis="$b"; break; fi
  done
  tmp="$ziel.neu.$$"
  if [[ -n "$basis" ]]; then
    jq --arg zeit "$jetzt" --arg id "$id" --arg text "$text" '
      ((.offen | map(select(.id == $id)) | .[0].seit) // $zeit) as $seit
      | .zeit = $zeit | .modus = "scharf" | del(.stand)
      | .offen = ([{id: $id, stufe: "kritisch", text: $text, seit: $seit, meldbar: true, gemeldet: false}] + [.offen[] | select(.id | startswith("serverlauf:") | not)])
      | .ungemeldet = ([$id] + [(.ungemeldet // [])[] | select(startswith("serverlauf:") | not)])
      | .aeltesteUngemeldet = ((.aeltesteUngemeldet // $seit))' "$basis" >"$tmp" 2>/dev/null || { rm -f -- "$tmp"; return 1; }
  else
    jq -n --arg zeit "$jetzt" --arg id "$id" --arg text "$text" '{version: 1, art: "sicherung-lagebericht", zeit: $zeit, lauf: 0, modus: "scharf",
      offen: [{id: $id, stufe: "kritisch", text: $text, seit: $zeit, meldbar: true, gemeldet: false}],
      kanaele: {mail: {letzterErfolg: null, fehlerFolge: 0, begrenzt: false}}, ungemeldet: [$id], aeltesteUngemeldet: $zeit}' >"$tmp" 2>/dev/null || { rm -f -- "$tmp"; return 1; }
  fi
  mv -f -- "$tmp" "$ziel" || { rm -f -- "$tmp"; return 1; }
}

haupt() {
  local modus="${1:-lauf}"
  [[ "$modus" == lauf || "$modus" == probe ]] || { meldung_log "Aufruf: server-lauf.sh [probe]"; return 2; }
  if ! mkdir -p "$ZUSTAND" || ! chmod 700 "$A" "$ZUSTAND"; then meldung_log "Arbeitsverzeichnis nicht anlegbar"; return 2; fi
  exec 9>"$A/lauf.sperre"
  flock -n 9 || { meldung_log "vorheriger Lauf läuft noch"; return 0; }
  konfig_lesen || return 2
  pruefe_werte "$modus" || { ausfall_melden "serverlauf:konfiguration" "Der Alarmlauf auf dem Server hat eine ungültige Konfiguration und läuft nicht."; return 2; }
  bild_bestimmen || { ausfall_melden "serverlauf:bild" "Der Alarmlauf auf dem Server findet kein Anwendungsbild (Container nicht gefunden, ALARM_IMAGE nicht gesetzt) und läuft nicht."; return 5; }
  local senden=0
  [[ "$ALARM_SENDEN" == ja || "$modus" == probe ]] && senden=1
  if ((senden)) && ! umgebung_lesen; then
    ausfall_melden "serverlauf:umgebung" "Der Alarmlauf auf dem Server kann die Umgebungsdatei der Anwendung nicht lesen und läuft nicht."
    return 5
  fi

  local -a args=(run --rm --pull never --name "centric-alarm-lauf-$$" --user "$(id -u):$(id -g)" --read-only --cap-drop ALL
    --security-opt no-new-privileges --memory 192m --pids-limit 64 --cpus 0.5 --tmpfs "/tmp:rw,noexec,nosuid,size=16m"
    -v "$ALARM_STATUS_VERZ:/status:ro" -v "$ZUSTAND:/zustand" -v "$A/werkzeug:/alarm:ro")
  local -a werkzeug=(/alarm/sicherung-alarm.mjs server --status-verz /status --zustand-verz /zustand)
  if ((senden)); then
    export ALARM_AN
    args+=(-e ALARM_AN -e ALARM_POST_MODUL=/app/server/lib/post-smtp.mjs)
    local n
    for n in "${UMGEBUNG_NAMEN[@]}"; do [[ -n "${!n:-}" ]] && args+=(-e "$n"); done
    werkzeug+=(--senden)
  fi
  [[ "$modus" == probe ]] && werkzeug+=(--probe)
  if [[ "$ALARM_SCHLUESSEL" == ja ]]; then
    # Mit Pflicht: Ein fehlendes Prüfmodul ist eine Meldung (Übergang: einmalig als bekannte Einschränkung), nie Schweigen.
    werkzeug+=(--schluessel-modul "$ALARM_SCHLUESSEL_MODUL" --schluessel-pflicht)
    # Daten und Zustand der Anwendung (nur lesend) nur, wenn das Bild das Prüfmodul wirklich enthält und die Verzeichnisse da
    # sind: Ohne Modul gäbe es nichts zu lesen, und Docker legt fehlende Verzeichnisse als root an.
    # Jeder Fall ohne Einhängung wird protokolliert. Läuft das Modul trotzdem (falsches „nein“ der Vorprüfung, Verzeichnis fehlt),
    # meldet das Werkzeug die nicht lesbare Schlüsselepoche als Warnung (sk:epoche-nicht-lesbar), statt „alles in Ordnung“ zu zeigen.
    if ! modul_im_bild; then
      meldung_log "Schlüsselprüfung: Prüfmodul im Bild nicht gefunden (Übergang bis zum Bild mit Modul); Daten und Zustand nicht eingehängt"
    elif [[ ! -d "$ALARM_DATEN" || ! -d "$ALARM_ZUSTAND_APP" ]]; then
      meldung_log "Schlüsselprüfung: Daten- oder Zustandsverzeichnis der Anwendung fehlt ($ALARM_DATEN, $ALARM_ZUSTAND_APP); nicht eingehängt"
    else
      args+=(-v "$ALARM_DATEN:/daten:ro" -v "$ALARM_ZUSTAND_APP:/zustand-app:ro" -e CENTRIC_DATEN=/daten -e CENTRIC_ZUSTAND=/zustand-app)
      [[ -n "${CENTRIC_ABLAGE:-}" ]] || args+=(-e CENTRIC_ABLAGE=dateien)
    fi
  fi
  local rc=0
  timeout "$ALARM_FRIST_S" "$DOCKER" "${args[@]}" --entrypoint node "$BILD" "${werkzeug[@]}" || rc=$?
  if ((rc == 124)); then
    "$DOCKER" rm -f "centric-alarm-lauf-$$" >/dev/null 2>&1
    meldung_log "Lauf nach ${ALARM_FRIST_S}s abgebrochen"
  fi
  # Zugangsdaten sofort aus der Umgebung nehmen
  local u
  for u in "${UMGEBUNG_NAMEN[@]}"; do unset "$u"; done
  # Der Lagebericht wird auch nach einem Versandfehler (Rückgabe 3) veröffentlicht: Er enthält gerade diese Lage.
  if ((rc == 0 || rc == 3)); then lageberichtveroeffentlichen || true
  elif ((rc == 124)); then ausfall_melden "serverlauf:frist" "Der Alarmlauf auf dem Server wurde wegen Zeitüberschreitung abgebrochen." || true
  elif ((rc == 4)); then ausfall_melden "serverlauf:zustand" "Der Alarmlauf auf dem Server kann seinen Zustand nicht schreiben." || true
  else ausfall_melden "serverlauf:werkzeug" "Das Werkzeug des Alarmlaufs auf dem Server ist mit einem Fehler beendet." || true; fi
  ((rc == 0)) || meldung_log "Werkzeug endete mit Rückgabe $rc"
  return "$rc"
}

haupt "$@"
