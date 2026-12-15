#!/usr/bin/env bash
# =====================================================================
#  CENTRIC Sicherungsalarm: Einrichtung auf dem Lenovo (WSL). Nur mit Betreiberfreigabe ausführen.
#  Aufruf:  installieren-lenovo.sh --pruefen                 nur prüfen und zeigen, nichts ändern
#           installieren-lenovo.sh --installieren            Dateien und Zeitgeber-Vorlagen ablegen (nichts aktivieren)
#           installieren-lenovo.sh --abholung-anpassen       vorhandenes Lenovo-Skript anpassen (mit Sicherung der Datei; Einzelheiten: vertrauliche Betriebsunterlagen)
#           installieren-lenovo.sh --aktivieren              Zeitgeber einschalten (centric-alarm.timer)
#  Voraussetzung: das Paket liegt im selben Verzeichnis wie dieses Skript. Es wird nichts zum Server geschrieben.
#  Rückbau:  systemctl --user disable --now centric-alarm.timer; ~/.config/systemd/user/centric-alarm.*; ~/.local/share/centric-alarm
#            und, falls angepasst, das angepasste Skript aus seiner Sicherung zurück.
# =====================================================================
set -uo pipefail
umask 077
export LC_ALL=C

QUELLE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
A="${ALARM_LENOVO_VERZ:-$HOME/.local/share/centric-alarm}"
ABH="${ALARM_ABHOLUNG_VERZ:-$HOME/.local/share/centric-abholung}"
EINHEITEN="${ALARM_EINHEITEN_VERZ:-$HOME/.config/systemd/user}"
SYSTEMCTL="${ALARM_SYSTEMCTL:-systemctl}"
POWERSHELL="${ALARM_POWERSHELL:-/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe}"

fehler=0
ok() { printf 'ok       %s\n' "$*"; }
mangel() { printf 'MANGEL   %s\n' "$*"; fehler=1; }
tat() { printf 'getan    %s\n' "$*"; }

pruefen() {
  local node v
  node="${ALARM_NODE:-$(command -v node || true)}"
  if [[ -n "$node" && -x "$node" ]]; then
    v="$("$node" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
    if [[ "$v" =~ ^[0-9]+$ ]] && ((v >= 22)); then ok "node $v ($node)"; else mangel "node 22 oder neuer nötig (gefunden: $v)"; fi
  else mangel "node nicht gefunden"; fi
  local b
  for b in rsync ssh flock systemctl; do
    if command -v "$b" >/dev/null 2>&1; then ok "$b vorhanden"; else mangel "$b fehlt"; fi
  done
  if [[ -x "$POWERSHELL" ]]; then ok "Windows-Benachrichtigung möglich ($POWERSHELL)"; else printf 'hinweis  powershell.exe nicht gefunden: nur Meldungsdatei und OFFEN.md (ALARM_FENSTER=aus setzen)\n'; fi
  if [[ -f "$ABH/abholen.sh" ]]; then
    ok "Abholung vorhanden"
    if grep -qE '^FERN="?[A-Za-z0-9_.-]+@[A-Za-z0-9.-]+:\./"?$' "$ABH/abholen.sh"; then ok "FERN in abholen.sh gefunden"; else mangel "FERN= in abholen.sh nicht in der erwarteten Form (ALARM_FERN in alarm.env eintragen)"; fi
    if grep -q "lagebericht.json" "$ABH/abholen.sh"; then ok "abholen.sh nimmt lagebericht.json aus dem Abgleich aus"; else printf 'offen    abholen.sh muss lagebericht.json ausnehmen (--abholung-anpassen), bevor der Server ihn veröffentlicht\n'; fi
  else mangel "Abholung nicht gefunden ($ABH)"; fi
  if [[ -f "$ABH/schluessel" ]]; then ok "Schlüssel der Abholung vorhanden (wird nur lesend verwendet)"; else mangel "Schlüssel der Abholung fehlt"; fi
  local d
  for d in sicherung-alarm.mjs lenovo-lauf.sh centric-alarm.service centric-alarm.timer alarm-lenovo.env.beispiel; do
    if [[ -f "$QUELLE/$d" ]]; then ok "Paketdatei $d"; else mangel "Paketdatei $d fehlt"; fi
  done
  if [[ -f "$QUELLE/SHA256SUMS" ]]; then
    if (cd "$QUELLE" && sha256sum -c --quiet SHA256SUMS >/dev/null 2>&1); then ok "SHA256SUMS stimmen"; else mangel "SHA256SUMS stimmen nicht"; fi
  fi
  return "$fehler"
}

installieren() {
  pruefen >/dev/null || { echo "Abbruch: Voraussetzungen nicht erfüllt (--pruefen)"; return 1; }
  mkdir -p "$A/zustand" "$EINHEITEN" || return 1
  chmod 700 "$A" "$A/zustand"
  install -m 600 "$QUELLE/sicherung-alarm.mjs" "$A/sicherung-alarm.mjs" && tat "$A/sicherung-alarm.mjs"
  install -m 700 "$QUELLE/lenovo-lauf.sh" "$A/lenovo-lauf.sh" && tat "$A/lenovo-lauf.sh"
  if [[ ! -e "$A/alarm.env" ]]; then
    local node
    node="${ALARM_NODE:-$(command -v node)}"
    { printf 'ALARM_NODE=%s\n' "$node"; grep -v '^ALARM_NODE=' "$QUELLE/alarm-lenovo.env.beispiel"; } >"$A/alarm.env"
    chmod 600 "$A/alarm.env" && tat "$A/alarm.env (neu, ALARM_ERWARTET=nein)"
  else ok "alarm.env bleibt unverändert"; fi
  install -m 644 "$QUELLE/centric-alarm.service" "$EINHEITEN/centric-alarm.service" && tat "$EINHEITEN/centric-alarm.service"
  install -m 644 "$QUELLE/centric-alarm.timer" "$EINHEITEN/centric-alarm.timer" && tat "$EINHEITEN/centric-alarm.timer"
  "$SYSTEMCTL" --user daemon-reload && tat "daemon-reload"
  echo "Nichts ist aktiviert. Weiter: Trockenlauf von Hand (lenovo-lauf.sh), dann --aktivieren."
}

abholung_anpassen() {
  [[ -f "$ABH/abholen.sh" ]] || { echo "abholen.sh nicht gefunden"; return 1; }
  if grep -q "lagebericht.json" "$ABH/abholen.sh"; then ok "abholen.sh ist schon angepasst"; return 0; fi
  local n
  n="$(grep -c -- "--exclude='/locks/\*\*'" "$ABH/abholen.sh")"
  [[ "$n" == 2 ]] || { echo "Abbruch: erwartet genau zwei rsync-Aufrufe mit --exclude='/locks/**', gefunden: $n (von Hand anpassen)"; return 1; }
  local sicherung neu
  sicherung="$ABH/abholen.sh.vor-$(date -u +%Y%m%dT%H%M%SZ)"
  neu="$ABH/abholen.sh.neu"
  cp -p -- "$ABH/abholen.sh" "$sicherung" || return 1
  sed "s#--exclude='/locks/\*\*'#--exclude='/locks/**' --exclude='/lagebericht.json*'#g" "$ABH/abholen.sh" >"$neu" || return 1
  if ! bash -n "$neu" || [[ "$(grep -c "lagebericht.json" "$neu")" != 2 ]]; then rm -f "$neu"; echo "Abbruch: Änderung nicht stimmig, nichts geändert"; return 1; fi
  chmod --reference="$ABH/abholen.sh" "$neu" && mv -f -- "$neu" "$ABH/abholen.sh" && tat "abholen.sh angepasst (Sicherung: $sicherung)"
}

aktivieren() {
  [[ -f "$EINHEITEN/centric-alarm.timer" ]] || { echo "Zeitgeber nicht installiert (--installieren)"; return 1; }
  "$SYSTEMCTL" --user enable --now centric-alarm.timer && tat "centric-alarm.timer aktiv"
}

case "${1:-}" in
  --pruefen) pruefen ;;
  --installieren) installieren ;;
  --abholung-anpassen) abholung_anpassen ;;
  --aktivieren) aktivieren ;;
  *) sed -n '3,12p' "${BASH_SOURCE[0]}" | sed 's/^#  \{0,1\}//' >&2; exit 2 ;;
esac
