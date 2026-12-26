#!/usr/bin/env bash
# W247: Führt einen Befehl in eigenem Netz-, PID- und Mount-Namensraum aus. Darin gibt es nur loopback und eine Dummy-Schnittstelle; mit dem Ende des
# Namensraums sterben alle Prozesse, auch Enkel und setsid-Ausreißer. Dazu eine Dummy-Schnittstelle ohne Strecke und Gegenstelle,
# damit Chromium nicht „offline“ meldet (kein externes Netz erreichbar).
#
#   werkzeug/isoliert.sh [--zeit SEKUNDEN] [--env NAME]… -- befehl [argumente …]      (Vorgabe 900 s)
#
# W247b: Windows-Interop, Pfad-Sockets und Heimatverzeichnis sind verdeckt (tmpfs über /mnt, /run, /home, /tmp …; /init
# und binfmt_misc unbenutzbar; AF_VSOCK und io_uring per seccomp gesperrt). Sichtbar bleiben aus dem Heimatverzeichnis
# nur das Repository, die Node-Installation und (nur lesbar) die Playwright-Browser. Die Umgebung ist eine Positivliste;
# weitere Variablen nur mit --env und nur CENTRIC_*/E2E_*/PLAYWRIGHT_* ohne Geheimnisnamen. Grenzen: BETRIEBSHANDBUCH.
#
# Exitcode: der des Befehls · 124 Zeitgrenze · 97 Isolation nicht herstellbar (der Befehl lief NICHT) ·
#           2 Aufruffehler · 129/130/143 HUP/INT/TERM an dieses Skript.
# Es gibt keinen Rückfall ohne Isolation. Der Befehl läuft mit UID/GID des Aufrufers und ohne Fähigkeiten: Nur der
# Vorlauf (PID 1) ist abgebildeter Benutzer 0, um loopback einzuschalten; der Befehl bekommt darunter einen eigenen
# Benutzernamensraum, der über Netz und Einhängungen nichts vermag.
set -u
OHNE_ISOLATION=97
RAUM=(unshare --user --map-root-user --net --mount --pid --fork --kill-child --mount-proc)
DURCHLASS=(LANG LC_ALL TERM TZ CI E2E_WORKERS CENTRIC_LAUSCHADRESSE ISOLIERT_MARKE)
HEIM=/tmp/heim

# Läuft unmittelbar vor dem Befehl: seccomp sperrt AF_VSOCK (Weg zum Windows-Host, nicht vom Netz-Namensraum erfasst)
# und io_uring (legt Sockets an seccomp vorbei an).
FILTER='
import ctypes, errno, os, platform, signal, struct, sys
def ab(t):
    sys.stderr.write("isoliert.sh: Isolation nicht herstellbar (%s) — Befehl nicht ausgeführt.\n" % t); sys.exit(97)
arten = {"x86_64": (0xC000003E, 41), "aarch64": (0xC00000B7, 198)}
if platform.machine() not in arten: ab("seccomp: Architektur unbekannt")
arch, sock = arten[platform.machine()]
def z(code, k, jt=0, jf=0): return struct.pack("HBBI", code, jt, jf, k)
nein = lambda e: z(0x06, 0x00050000 | e)
p = [z(0x20, 4), z(0x15, arch, 1, 0), nein(errno.EPERM), z(0x20, 0)]
p += [z(0x35, 0x40000000, 0, 1), nein(errno.EPERM)]
p += [z(0x15, 425, 0, 1), nein(errno.ENOSYS)]
p += [z(0x15, sock, 0, 3), z(0x20, 16), z(0x15, 40, 0, 1), nein(errno.EPERM), z(0x06, 0x7FFF0000)]
puffer = ctypes.create_string_buffer(b"".join(p))
class Prog(ctypes.Structure): _fields_ = [("len", ctypes.c_ushort), ("filter", ctypes.c_void_p)]
prog = Prog(len(p), ctypes.addressof(puffer))
libc = ctypes.CDLL(None, use_errno=True)
ul = ctypes.c_ulong
if libc.prctl(38, ul(1), ul(0), ul(0), ul(0)) or libc.prctl(22, ul(2), ctypes.byref(prog), ul(0), ul(0)): ab("seccomp nicht setzbar")
for s in (signal.SIGPIPE, signal.SIGXFSZ): signal.signal(s, signal.SIG_DFL)
try: os.execvp(sys.argv[1], sys.argv[1:])
except FileNotFoundError: sys.stderr.write("isoliert.sh: %s nicht gefunden\n" % sys.argv[1]); sys.exit(127)
except OSError as e: sys.stderr.write("isoliert.sh: %s: %s\n" % (sys.argv[1], e.strerror)); sys.exit(126)
'

ohne() { echo "isoliert.sh: Isolation nicht herstellbar ($1) — Befehl nicht ausgeführt." >&2; exit "$OHNE_ISOLATION"; }
aufruf() { echo "Aufruf: werkzeug/isoliert.sh [--zeit SEKUNDEN] [--env NAME]… -- befehl [argumente …]" >&2; exit 2; }

unter() { [[ $1 == "$2" || $1 == "$2"/* ]]; }
decke() { mount -t tmpfs -o "mode=${2:-755},nosuid,nodev" isoliert "$1" || ohne "$1 nicht überdeckbar"; }

# Überdeckt alle Wege nach außen im eigenen Mount-Namensraum. $1 WSL (0/1), $2 echtes HOME,
# $3 nur lesbarer Ordner (oder leer), danach die zurückzuholenden Ordner. Jede Überdeckung wird nachgeprüft.
verdecken() {
  local wsl=$1 heim=$2 nurlesen=$3; shift 3
  local halten=("$@") i p fremd zeile
  cd / || ohne "/ nicht erreichbar"
  # Windows-Freigaben (9p/drvfs) an beliebiger Stelle.
  fremd=$(awk '{ for (i = 7; i <= NF; i++) if ($i == "-") { if ($(i+1) ~ /^(9p|drvfs)$/) print $5; break } }' /proc/self/mountinfo) \
    || ohne "Einhängungen nicht lesbar"
  decke /mnt
  for i in "${!halten[@]}"; do
    mkdir -p "/mnt/halt/$i" && mount --rbind "${halten[i]}" "/mnt/halt/$i" || ohne "${halten[i]} nicht haltbar"
  done
  for p in /home /root "$heim" /run /usr/lib/wsl; do
    if [[ -d $p ]]; then decke "$p"; fi
  done
  decke /tmp 1777
  decke /var/tmp 1777
  decke /dev/shm 1777
  while IFS= read -r zeile; do
    [[ -n $zeile ]] || continue
    printf -v p '%b' "$zeile"
    if [[ -d $p ]]; then decke "$p"; fi
  done <<<"$fremd"
  for i in "${!halten[@]}"; do
    p=${halten[i]}
    mkdir -p "$p" && mount --rbind "/mnt/halt/$i" "$p" && umount -R -l "/mnt/halt/$i" && rmdir "/mnt/halt/$i" \
      || ohne "$p nicht zurückholbar"
  done
  if [[ ${#halten[@]} -gt 0 ]]; then rmdir /mnt/halt || ohne "Zwischenablage nicht leer"; fi
  if [[ -n $nurlesen ]]; then mount -o remount,bind,ro "$nurlesen" || ohne "$nurlesen nicht schreibschützbar"; fi
  # Windows-Interop: /init ist Client und binfmt-Interpreter; die eigene binfmt_misc-Instanz ist leer.
  if [[ -e /init ]]; then mount --bind /dev/null /init || ohne "/init nicht überdeckbar"; fi
  if [[ $wsl == 1 ]]; then
    mount -t binfmt_misc isoliert /proc/sys/fs/binfmt_misc || ohne "binfmt_misc nicht ersetzbar"
    for p in /proc/sys/fs/binfmt_misc/*; do
      [[ ${p##*/} == register || ${p##*/} == status ]] || ohne "binfmt-Eintrag ${p##*/} sichtbar"
    done
    [[ -e /proc/sys/fs/binfmt_misc/register ]] || ohne "eigene binfmt_misc-Instanz fehlt"
  fi
  # Nachprüfung: Ein „erfolgreiches“ Einhängen ohne Wirkung zählt nicht.
  for p in /mnt /run /var/tmp /dev/shm /tmp; do
    [[ $(stat -f -c %T "$p") == tmpfs ]] || ohne "$p nicht verdeckt"
  done
  # /run/mount legt mount(8) selbst an.
  [[ $(ls -A /run) == @(|mount) && -z $(ls -A /mnt) && -z $(ls -A /tmp) ]] || ohne "verdeckte Ordner nicht leer"
  for p in .ssh .config .claude .claude.json .gitconfig .git-credentials .netrc .npmrc .docker .local/share; do
    for i in "${halten[@]}"; do unter "$heim/$p" "$i" && ohne "$p läge im zurückgeholten Ordner"; done
    [[ ! -e $heim/$p ]] || ohne "\$HOME/$p sichtbar"
  done
  [[ ! -f /init ]] || ohne "/init noch ausführbar"
  mkdir -m 700 "$HEIM" || ohne "Wegwerf-HOME nicht anlegbar"
}

# Innen: dieses Skript ist PID 1 des neuen Namensraums. Sein Ende beendet alles darin.
if [[ ${1:-} == --innen ]]; then
  zeit=$2; uid=$3; gid=$4; wsl=$5; heim=$6; nurlesen=$7; befehlspfad=$8; anzahl=$9; shift 9
  halten=("${@:1:anzahl}"); shift "$anzahl"
  als_aufrufer=(unshare --user "--map-user=$uid" "--map-group=$gid" --)
  [[ $$ == 1 ]] || ohne "kein eigener PID-Namensraum"
  ip link set lo up || ohne "loopback nicht einschaltbar"
  # Chromium meldet unter reinem loopback „offline“ (navigator.onLine false, Browsertests rot). Dagegen eine Dummy-
  # Schnittstelle ohne Gegenstelle: Adresse aus TEST-NET-2 (/32, daher keine Strecke), kein Gateway, keine Standardroute;
  # Pakete dorthin verlassen den Namensraum nicht. Alles Weitere wird unten nachgeprüft.
  ip link add offline0 type dummy || ohne "Dummy-Schnittstelle nicht anlegbar"
  ip addr add 198.51.100.1/32 dev offline0 || ohne "Dummy-Adresse nicht setzbar"
  ip link set offline0 up || ohne "Dummy-Schnittstelle nicht einschaltbar"
  oben=$(ip -o link show up) || ohne "Schnittstellen nicht lesbar"
  [[ $(grep -c . <<<"$oben") == 2 && $(grep -c LOOPBACK <<<"$oben") == 1 && $(grep -c ' offline0: ' <<<"$oben") == 1 ]] \
    || ohne "mehr als loopback und die Dummy-Schnittstelle aktiv"
  [[ $(ip -d -o link show offline0) == *" dummy "* ]] || ohne "offline0 ist keine Dummy-Schnittstelle"
  strecken=$(ip route show && ip -6 route show) || ohne "Strecken nicht lesbar"
  [[ $strecken != *default* && $strecken != *" via "* ]] || ohne "Standardroute oder Gateway vorhanden"
  [[ $("${als_aufrufer[@]}" id -u) == "$uid" ]] || ohne "Rückkehr zur Aufrufer-UID nicht möglich"
  if [[ $uid != 0 ]]; then
    faehig=$("${als_aufrufer[@]}" grep -cE '^Cap(Prm|Eff|Amb):[[:space:]]*0+$' /proc/self/status)
    [[ $faehig == 3 ]] || ohne "Befehl behielte Fähigkeiten"
  fi
  wo=$(pwd -P) || ohne "Arbeitsverzeichnis unbekannt"
  verdecken "$wsl" "$heim" "$nurlesen" "${halten[@]}"
  # Neu betreten: Das geerbte Arbeitsverzeichnis zeigte sonst am Deckel vorbei in den alten Baum.
  cd "$wo" 2>/dev/null || ohne "Arbeitsverzeichnis ist in der Isolation nicht sichtbar"
  # Geerbte Dateideskriptoren könnten ebenso an den Deckeln vorbeizeigen (255 gehört der Shell, close-on-exec).
  for fd in /proc/$$/fd/*; do
    fd=${fd##*/}
    if ((fd > 2 && fd != 255)); then eval "exec $fd>&-"; fi
  done
  # Hintergrundbefehle einer Shell ignorieren INT/QUIT; env stellt die Vorgabe wieder her.
  PATH=$befehlspfad
  python=$(command -v python3) || ohne "python3 fehlt"
  "${als_aufrufer[@]}" env --default-signal=INT,QUIT -- "$python" -I -c "$FILTER" "$@" <&0 &
  befehl=$!
  sleep "$zeit" &
  uhr=$!
  wait -n -p fertig "$befehl" "$uhr"
  code=$?
  if [[ ${fertig:-} == "$uhr" ]]; then
    echo "isoliert.sh: Zeitgrenze von ${zeit} s erreicht." >&2
    exit 124
  fi
  exit "$code"
fi

zeit=900
mit=()
while [[ ${1:-} == --zeit || ${1:-} == --env ]]; do
  [[ $# -ge 2 ]] || aufruf
  if [[ $1 == --zeit ]]; then zeit=$2
  else
    [[ $2 =~ ^(CENTRIC|E2E|PLAYWRIGHT)_[A-Z0-9_]+$ && ! $2 =~ (PASSWORT|PASSWORD|TOKEN|SECRET|GEHEIM|SCHLUESSEL|KEY|PFEFFER|ADMIN|CODE) ]] \
      || { echo "isoliert.sh: --env $2 nicht zulässig." >&2; aufruf; }
    mit+=("$2")
  fi
  shift 2
done
[[ $zeit =~ ^[1-9][0-9]*$ && ${1:-} == -- && $# -ge 2 ]] || aufruf
shift

for w in unshare setpriv ip env id grep mount umount mkdir rmdir stat awk ls python3; do
  command -v "$w" >/dev/null 2>&1 || ohne "$w fehlt"
done
uid=$(id -u) && gid=$(id -g) || ohne "eigene UID unbekannt"
"${RAUM[@]}" -- unshare --user "--map-user=$uid" "--map-group=$gid" -- true >/dev/null 2>&1 \
  || ohne "unprivilegierte (verschachtelte) Namensräume fehlen"
wsl=0
[[ $(uname -r 2>/dev/null) == *[Mm]icrosoft* || -e /proc/sys/fs/binfmt_misc/WSLInterop ]] && wsl=1

selbst=$(readlink -f -- "${BASH_SOURCE[0]}") || ohne "eigener Pfad unbekannt"

# Was aus den verdeckten Bereichen zurückkommt: Repository (samt Hauptbaum eines Worktrees), Node, Playwright-Browser.
heim=$(readlink -f -- "${HOME:-/nonexistent}") || ohne "HOME unbekannt"
wurzel=${selbst%/*/*}
halten=()
nurlesen=
halte() {
  local p h
  p=$(readlink -f -- "$1") && [[ -d $p ]] || return 0
  unter "$p" /home || unter "$p" /root || unter "$p" "$heim" || unter "$p" /mnt || unter "$p" /run || unter "$p" /tmp || return 0
  if unter "$p" /mnt || unter "$p" /run || unter "$p" /tmp; then ohne "$p liegt in einem verdeckten Bereich"; fi
  if unter "$heim" "$p"; then ohne "$p würde das Heimatverzeichnis freigeben"; fi
  for h in "${halten[@]}"; do unter "$p" "$h" && return 0; done
  halten+=("$p")
}
if gemeinsam=$(git -C "$wurzel" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) && [[ $gemeinsam == */.git ]]; then
  halte "${gemeinsam%/.git}"
fi
halte "$wurzel"
if node=$(command -v node); then node=$(readlink -f -- "$node") && halte "${node%/bin/*}"; fi
browser=${PLAYWRIGHT_BROWSERS_PATH:-$heim/.cache/ms-playwright}
if [[ -d $browser ]]; then
  browser=$(readlink -f -- "$browser")
  vorher=${#halten[@]}
  halte "$browser"
  [[ ${#halten[@]} -gt $vorher ]] && nurlesen=$browser
fi

# PATH des Befehls: ohne Windows- und verdeckte Einträge.
befehlspfad=
IFS=: read -r -a eintraege <<<"$PATH"
for e in "${eintraege[@]}"; do
  [[ $e == /* ]] || continue
  if unter "$e" /mnt || unter "$e" /run || unter "$e" /usr/lib/wsl || unter "$e" /tmp; then continue; fi
  if unter "$e" /home || unter "$e" /root || unter "$e" "$heim"; then
    da=0; for h in "${halten[@]}"; do unter "$e" "$h" && da=1; done
    [[ $da == 1 ]] || continue
  fi
  befehlspfad+=${befehlspfad:+:}$e
done

# Positivliste; auch PID 1 und alles darunter kennen nichts anderes.
umgebung=("PATH=$PATH" "HOME=$HEIM" TMPDIR=/tmp)
[[ -d $browser ]] && umgebung+=("PLAYWRIGHT_BROWSERS_PATH=$browser")
for n in "${DURCHLASS[@]}" "${mit[@]}"; do
  [[ -n ${!n+x} && $n != PLAYWRIGHT_BROWSERS_PATH ]] && umgebung+=("$n=${!n}")
done
kind=
abbruch() { [[ -n $kind ]] && kill -KILL "$kind" 2>/dev/null; wait "$kind" 2>/dev/null; exit "$1"; }
trap 'abbruch 129' HUP
trap 'abbruch 130' INT
trap 'abbruch 143' TERM
# unshare ignoriert INT/TERM, solange es wartet: Beenden deshalb mit KILL; --kill-child räumt den Namensraum ab.
# pdeathsig: Stirbt dieses Skript selbst (auch mit SIGKILL), stirbt unshare mit.
setpriv --pdeathsig KILL -- env -i "${umgebung[@]}" "$(command -v unshare)" "${RAUM[@]:1}" -- "$BASH" "$selbst" \
  --innen "$zeit" "$uid" "$gid" "$wsl" "$heim" "$nurlesen" "$befehlspfad" "${#halten[@]}" "${halten[@]}" "$@" <&0 &
kind=$!
wait "$kind"
exit $?
