#!/bin/bash -p
# =====================================================================
#  sshd-stand.sh [--liste] — Fingerabdruck der Orte, aus denen sshd seine Konfiguration und seine Startoptionen
#  bezieht (E-DEPLOY-1a, M-2b). Ausgabe: sha256 (64 Hex) über die Zeilen; mit --liste die Zeilen selbst.
#  Zweck: Ist die Anmeldung als root gesperrt (PermitRootLogin no, von root mit sshd -T geprüft und vom Betreiber mit
#  einer abgewiesenen Anmeldung belegt), hält „installieren.sh root-anmeldung-binden“ diesen Wert in tor.conf fest
#  (SSHD_STAND). Das Tor rechnet ihn als Betriebskonto bei jeder Zugangsprüfung neu; jede Abweichung heißt
#  zugang=abweichung. Damit braucht das Tor die Schlüssel von root nicht zu lesen, und /root bleibt 0700.
#  Gelesen werden nur Metadaten (stat), keine Inhalte: Das geht auch bei Dateien, die nur root lesen darf (etwa
#  50-cloud-init.conf mit 0600). Jede Änderung, auch ein chmod oder ein Ersetzen, ändert ctime oder Inode; ctime
#  lässt sich ohne root nicht zurücksetzen. Grenze: Wer root oder Mitglied von docker ist (also auch das
#  Betriebskonto selbst), kann das fälschen (Uhr, Dateisystem) und auch sshd selbst ersetzen; das deckt diese Prüfung
#  nicht ab (Restrisiko D-2). Paketdateien unter /usr/lib zählen nicht dazu (dpkg --verify in der Prüfliste);
#  ebensowenig Erzeugtes und Laufzeit-Overrides unter /run und fremde sshd-Instanzen.
#  Rückgabe ungleich 0: nicht ermittelbar (fehlende Rechte, unerwarteter Name) — das Tor wertet das als Abweichung.
# =====================================================================
set -uo pipefail
export LC_ALL=C TZ=UTC0 PATH=/usr/bin:/bin
ETC=/etc
(($# == 0)) || { (($# == 1)) && [[ "$1" == --liste ]]; } || exit 2

eintrag() { # pfad: Art, Eigentümer, Gruppe, Rechte, Gerät, Inode, Größe, mtime, ctime (nie dem Verweis folgen)
  local a
  if [[ ! -e "$1" && ! -L "$1" ]]; then printf 'fehlt %s\n' "$1"; return 0; fi
  a="$(stat -c '%F|%u|%g|%a|%d|%i|%s|%y|%z' -- "$1")" && [[ -n "$a" ]] || return 1
  printf '%s %s\n' "$a" "$1"
}
verzeichnis() { # pfad: der Eintrag selbst und, wenn es ein Verzeichnis ist, jeder Eintrag darin (auch versteckte)
  local f n
  eintrag "$1" || return 1
  [[ -d "$1" && ! -L "$1" ]] || return 0
  [[ -r "$1" && -x "$1" ]] || return 1
  while IFS= read -r -d '' f; do
    n="${f##*/}"
    [[ "$n" =~ ^[A-Za-z0-9._@+-]+$ ]] || return 1
    eintrag "$f" || return 1
  done < <(find "$1" -mindepth 1 -maxdepth 1 -print0 | sort -z)
}

zeilen() {
  local s
  eintrag "$ETC/ssh/sshd_config" || return 1
  verzeichnis "$ETC/ssh/sshd_config.d" || return 1
  eintrag "$ETC/default/ssh" || return 1
  for s in ssh.service sshd.service ssh@.service ssh.socket; do
    eintrag "$ETC/systemd/system/$s" || return 1
    verzeichnis "$ETC/systemd/system/$s.d" || return 1
  done
  # Übergreifende Drop-ins (wirken auf jede Unit, auch auf ssh).
  verzeichnis "$ETC/systemd/system/service.d" || return 1
  verzeichnis "$ETC/systemd/system/socket.d" || return 1
  verzeichnis "$ETC/systemd/system.control" || return 1
}

z="$(zeilen)" || exit 1
if (($# == 1)); then printf '%s\n' "$z"; else printf '%s\n' "$z" | sha256sum | cut -d' ' -f1; fi
