#!/bin/bash -p
# =====================================================================
#  inventur.sh [--wurzel DIR] — NUR LESEND. Zeigt dem Betreiber (als root, bei H4 und H6), was außerhalb von
#  Baum-Hash und Zugangsprüfung bestimmt, wer auf dem Server etwas ausführen kann (M-2a, M-3). Bewertet nichts.
#  Ausgabe: Zeilen „INVENTUR <art> …“ mit Pfad und Prüfsumme; Dateiinhalte erscheinen nie, ausgenommen die
#  zugangsrelevanten Anweisungen der sshd-Konfiguration. Die Ausgabe gehört nicht ins öffentliche Repository.
#  --wurzel: statt „/“ ein anderes Wurzelverzeichnis (Prüfungen; docker wird dann nicht gefragt).
#  Rückgabe: 0 vollständig · 2 Aufruf · 3 unvollständig (etwas nicht lesbar).
# =====================================================================
set -uo pipefail
export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin
W=""
if (($# == 2)) && [[ "$1" == --wurzel && -d "$2" ]]; then W="${2%/}"; elif (($# != 0)); then exit 2; fi
LUECKE=0
zeile() { printf 'INVENTUR %s\n' "$*"; }
luecke() { zeile "UNVOLLSTAENDIG $1"; LUECKE=1; }

datei() { # art pfad
  local s
  if [[ -L "$2" ]]; then zeile "$1 ${2#"$W"} verweis=$(readlink -- "$2")"; return; fi
  [[ -f "$2" ]] || return 0
  s="$(sha256sum -- "$2" 2>/dev/null | cut -d' ' -f1)"
  [[ -n "$s" ]] || { luecke "${2#"$W"}"; return; }
  zeile "$1 ${2#"$W"} sha256=$s $(stat -c 'rechte=%a eigner=%u geaendert=%y' -- "$2")"
}
baum() { # art verzeichnis
  local f
  [[ -e "$2" || -L "$2" ]] || return 0
  find "$2" -xdev ! -type d -print >/dev/null 2>&1 || luecke "${2#"$W"}"
  while IFS= read -r -d '' f; do datei "$1" "$f"; done < <(find "$2" -xdev ! -type d -print0 2>/dev/null | sort -z)
}

[[ -r "$W/etc/passwd" && -r "$W/etc/group" ]] || { luecke /etc/passwd; exit 3; }
# Konten mit uid 0 und Mitglieder der Gruppen mit weitreichenden Rechten (auch über die Hauptgruppe).
while IFS=: read -r name _ uid _; do [[ "$uid" != 0 || "$name" == root ]] || zeile "uid0 $name"; done <"$W/etc/passwd"
while IFS=: read -r g _ gid mitglieder; do
  case "$g" in root | sudo | wheel | admin | adm | docker | lxd | disk | shadow) ;; *) continue ;; esac
  for n in ${mitglieder//,/ }; do zeile "gruppe $g $n"; done
  while IFS=: read -r n _ _ pg _; do [[ "$pg" != "$gid" || "$n" == root ]] || zeile "gruppe $g $n (Hauptgruppe)"; done <"$W/etc/passwd"
done <"$W/etc/group"

# Je Heim: Zugänge und alles, was beim Anmelden oder von der Docker-CLI geladen wird.
while IFS=: read -r name _ _ _ _ heim _; do
  [[ "$heim" == /?* && -d "$W$heim" ]] || continue
  [[ -x "$W$heim" ]] || { luecke "$heim"; continue; }
  for f in .bashrc .bash_profile .bash_login .profile .bash_logout .ssh/authorized_keys .ssh/authorized_keys2 .ssh/rc .ssh/environment; do
    datei "anmeldung konto=$name" "$W$heim/$f"
  done
  [[ ! -d "$W$heim/.ssh" || -x "$W$heim/.ssh" ]] || luecke "$heim/.ssh"
  baum "docker konto=$name" "$W$heim/.docker"
  baum "config konto=$name" "$W$heim/.config"
done <"$W/etc/passwd"

# sshd: nur wirksame (nicht auskommentierte) zugangsrelevante Anweisungen.
for f in "$W/etc/ssh/sshd_config" "$W"/etc/ssh/sshd_config.d/*; do
  [[ -f "$f" ]] || continue
  datei sshd "$f"
  while IFS= read -r z; do zeile "sshd-anweisung ${f#"$W"}: $z"; done < <(grep -iE \
    '^[[:space:]]*(AuthorizedKeys(File|Command|CommandUser)|TrustedUserCAKeys|AuthorizedPrincipals(File|Command|CommandUser)|PermitRootLogin|PasswordAuthentication|PermitUserEnvironment|AllowUsers|AllowGroups|AcceptEnv|Include|Match)([[:space:]]|=)' -- "$f" 2>/dev/null)
done
datei sshd "$W/etc/ssh/sshrc"
datei anmeldung "$W/etc/environment"

datei sudo "$W/etc/sudoers"
baum sudo "$W/etc/sudoers.d"
datei cron "$W/etc/crontab"
baum cron "$W/etc/cron.d"
baum cron "$W/var/spool/cron"
baum systemd "$W/etc/systemd/system"
while IFS= read -r -d '' f; do zeile "setuid ${f#"$W"}"; done < <(find "$W/usr" "$W/opt" "$W/home" "$W/var" "$W/tmp" -xdev -type f -perm /6000 -print0 2>/dev/null | sort -z)

if [[ -z "$W" ]]; then
  if ids="$(docker ps -a -q 2>/dev/null)"; then
    for i in $ids; do
      zeile "container $(docker inspect -f '{{.Name}} privilegiert={{.HostConfig.Privileged}} neustart={{.HostConfig.RestartPolicy.Name}} mounts={{range .Mounts}}{{.Source}}:{{.Destination}};{{end}}' "$i" 2>/dev/null)" || luecke "container $i"
    done
  else
    luecke docker
  fi
fi
((LUECKE == 0)) || exit 3
