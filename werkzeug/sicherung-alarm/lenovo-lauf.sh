#!/usr/bin/env bash
# =====================================================================
#  CENTRIC Sicherungsalarm, Lenovo-Lauf (WSL, systemd-Nutzerzeitgeber alle 15 Minuten)
#  Holt den Lagebericht des Servers über den bestehenden, lesenden Abholweg (gleicher Schlüssel, nur Lesen),
#  prüft die eigene Abholung und meldet lokal (Windows-Benachrichtigung, Meldungsdatei, OFFEN.md).
#  Bleibt der Lagebericht aus oder ist der Mailweg des Servers gestört, meldet dieser Lauf das (Toter Mann).
#  Schreibt nie Richtung Server. Keine Geheimnisse in Meldungen.
#  Einrichtung, Grenzen, Rückweg: docs/BETRIEB-SICHERUNGSALARM.md
# =====================================================================
set +x
set -uo pipefail
umask 077
export LC_ALL=C

A="${ALARM_LENOVO_VERZ:-$HOME/.local/share/centric-alarm}"
ABH="${ALARM_ABHOLUNG_VERZ:-$HOME/.local/share/centric-abholung}"
KONFIG="${ALARM_KONFIG:-$A/alarm.env}"

ALARM_NODE=""
ALARM_ERWARTET="nein"
ALARM_FENSTER="auto"
ALARM_FERN=""
ALARM_POWERSHELL="/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"
ALARM_SCHLUESSEL_DATEI="$ABH/schluessel"
ALARM_KNOWN_HOSTS="$HOME/.ssh/known_hosts"

meldung_log() { printf '%s sicherungsalarm: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }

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
      ALARM_NODE | ALARM_ERWARTET | ALARM_FENSTER | ALARM_FERN | ALARM_POWERSHELL | ALARM_SCHLUESSEL_DATEI | ALARM_KNOWN_HOSTS)
        printf -v "$name" '%s' "$wert" ;;
      *) meldung_log "Konfiguration: unbekannter Name $name" ;;
    esac
  done <"$KONFIG"
}

# Notfall ohne Werkzeug: fester Text, höchstens alle 6 Stunden (keine Fremdwerte, nichts aus Dateien).
notfall() {
  local grund="$1" marke="$A/notfall.marke" jetzt alt=0
  jetzt="$(date +%s)"
  [[ -r "$marke" ]] && read -r alt <"$marke"
  [[ "$alt" =~ ^[0-9]+$ ]] || alt=0
  printf '# Sicherungsalarm (Lenovo): Der Alarmlauf selbst ist gestört\n\nGrund: %s\n' "$grund" >"$A/OFFEN.md" 2>/dev/null
  ((jetzt - alt >= 21600)) || return 0
  printf '%s\n' "$jetzt" >"$marke" 2>/dev/null
  [[ "$ALARM_FENSTER" == aus || ! -x "$ALARM_POWERSHELL" ]] && return 0
  # shellcheck disable=SC2016 # PowerShell-Variablen, keine Shell-Ausdrücke
  CENTRIC_ALARM_TITEL="CENTRIC Sicherungsalarm" CENTRIC_ALARM_TEXT="Der Alarmlauf auf dem Lenovo ist gestoert: $grund" \
    WSLENV="CENTRIC_ALARM_TITEL/u:CENTRIC_ALARM_TEXT/u" timeout 30 "$ALARM_POWERSHELL" -NoProfile -NonInteractive -Command \
    '$ErrorActionPreference="Stop";[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null;$x=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02);$t=$x.GetElementsByTagName("text");$t.Item(0).AppendChild($x.CreateTextNode($env:CENTRIC_ALARM_TITEL)) > $null;$t.Item(1).AppendChild($x.CreateTextNode($env:CENTRIC_ALARM_TEXT)) > $null;[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe").Show([Windows.UI.Notifications.ToastNotification]::new($x))' \
    >/dev/null 2>&1 || true
}

fern_bestimmen() {
  [[ -n "$ALARM_FERN" ]] && return 0
  local z
  z="$(grep -m1 -E '^FERN="?[A-Za-z0-9_.-]+@[A-Za-z0-9.-]+:\./"?$' "$ABH/abholen.sh" 2>/dev/null)" || return 1
  z="${z#FERN=}"
  ALARM_FERN="${z//\"/}"
}

lagebericht_holen() { # setzt ABRUF: ok | fehler | keiner
  ABRUF="keiner"
  fern_bestimmen || return 0
  [[ "$ALARM_FERN" =~ ^[A-Za-z0-9_.-]+@[A-Za-z0-9.-]+:\./$ ]] || { meldung_log "ALARM_FERN hat nicht die erwartete Form"; return 0; }
  [[ "$ALARM_SCHLUESSEL_DATEI" =~ ^/[A-Za-z0-9._/-]+$ && "$ALARM_KNOWN_HOSTS" =~ ^/[A-Za-z0-9._/-]+$ ]] || { meldung_log "Pfad der Schlüssel- oder known_hosts-Datei ungültig"; return 0; }
  [[ -f "$ALARM_SCHLUESSEL_DATEI" ]] || { meldung_log "Schlüsseldatei der Abholung fehlt"; ABRUF="fehler"; return 0; }
  local tmp="$A/lagebericht.neu" rc=0
  rm -f -- "$tmp"
  rsync -t --max-size=256K --timeout=30 -e "ssh -F /dev/null -i $ALARM_SCHLUESSEL_DATEI -o IdentitiesOnly=yes -o IdentityAgent=none -o BatchMode=yes -o ConnectTimeout=20 -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$ALARM_KNOWN_HOSTS" \
    "${ALARM_FERN}lagebericht.json" "$tmp" >/dev/null 2>&1 || rc=$?
  if ((rc == 0)); then
    mv -f -- "$tmp" "$A/lagebericht.json" && ABRUF="ok" || ABRUF="fehler"
  elif ((rc == 23)); then
    ABRUF="ok" # Server erreichbar, Datei dort nicht vorhanden: das Werkzeug meldet „fehlt“ bzw. „ausgeblieben“
  else
    ABRUF="fehler"
  fi
  rm -f -- "$tmp"
}

timer_bestimmen() { # setzt TIMER
  local aus
  aus="$(systemctl --user is-active centric-abholung.timer 2>/dev/null)" || true
  case "$aus" in
    active) TIMER="aktiv" ;;
    inactive | failed | deactivating) TIMER="aus" ;;
    *) TIMER="unbekannt" ;;
  esac
}

haupt() {
  if ! mkdir -p "$A/zustand" || ! chmod 700 "$A" "$A/zustand"; then meldung_log "Arbeitsverzeichnis nicht anlegbar"; return 2; fi
  exec 9>"$A/lauf.sperre"
  flock -n 9 || { meldung_log "vorheriger Lauf läuft noch"; return 0; }
  konfig_lesen || { notfall "Konfiguration verworfen"; return 2; }
  [[ "$ALARM_ERWARTET" == ja || "$ALARM_ERWARTET" == nein ]] || { notfall "ALARM_ERWARTET ungueltig"; return 2; }
  [[ "$ALARM_FENSTER" == auto || "$ALARM_FENSTER" == aus ]] || { notfall "ALARM_FENSTER ungueltig"; return 2; }
  local node="${ALARM_NODE:-$(command -v node || true)}"
  if [[ -z "$node" || ! -x "$node" ]]; then notfall "Node.js nicht gefunden (ALARM_NODE)"; return 2; fi
  if [[ ! -f "$A/sicherung-alarm.mjs" ]]; then notfall "Werkzeug fehlt"; return 2; fi
  [[ -f "$ABH/status.json" ]] || meldung_log "Statusdatei der Abholung fehlt (wird gemeldet)"
  lagebericht_holen
  timer_bestimmen
  local -a erwartet=()
  [[ "$ALARM_ERWARTET" == ja ]] && erwartet=(--erwartet)
  export ALARM_POWERSHELL
  local rc=0
  "$node" "$A/sicherung-alarm.mjs" lenovo --abholung-status "$ABH/status.json" --lagebericht "$A/lagebericht.json" --zustand-verz "$A/zustand" \
    --abruf "$ABRUF" --timer "$TIMER" --fenster "$ALARM_FENSTER" "${erwartet[@]}" || rc=$?
  if ((rc != 0)); then
    meldung_log "Werkzeug endete mit Rückgabe $rc"
    ((rc == 2)) && notfall "Werkzeug meldet Aufruf- oder Einstellungsfehler"
  else
    rm -f -- "$A/notfall.marke"
  fi
  return "$rc"
}

haupt "$@"
