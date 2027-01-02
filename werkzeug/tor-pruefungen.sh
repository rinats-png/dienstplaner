#!/usr/bin/env bash
# Prüfungen des Freigabetors (pruefungen/edeploy1*.test.js) lokal ausführen, wie im CI-Schritt „Tor gegen Attrappen“
# (.github/workflows/betrieb-deploy.yml): nicht als root, ohne übersprungene Prüfungen.
#
#   werkzeug/tor-pruefungen.sh
#
# Warum nicht werkzeug/isoliert.sh: Das Tor verlangt, dass Systemwerkzeuge und alle übergeordneten Ordner root (oder dem
# Ausführenden) gehören. Ein unprivilegierter Benutzernamensraum bildet nur die eigene UID ab, alles von root erscheint
# darin als „nobody“ (65534); das Tor bricht dann zu Recht mit „FEHLER wurzel“ ab. Hier wird deshalb ohne Namensraum
# gearbeitet und das Netz per seccomp gesperrt: socket() nur für AF_UNIX, io_uring aus.
#
# Grenzen: Kein Ersatz für isoliert.sh. Dateisystem, Prozesse und Pfad-Sockets (auch die der Windows-Interop) bleiben
# erreichbar; die Umgebung ist geleert, HOME ist ein Wegwerf-Ordner. Nur für diese Prüfdateien, die CI ebenso ohne
# Abschottung ausführt.
#
# Exitcode: 0 alles grün und nichts übersprungen · 1 sonst · 97 Voraussetzung fehlt (nichts ausgeführt).
set -euo pipefail

ohne() { echo "tor-pruefungen.sh: $1 — nichts ausgeführt." >&2; exit 97; }
[[ $# == 0 ]] || ohne "keine Argumente vorgesehen"
[[ "$(id -u)" != 0 ]] || ohne "nicht als root ausführen"
[[ "$(stat -c %u /)" == 0 ]] || ohne "/ gehört hier nicht root (Benutzernamensraum?)"
for w in /usr/bin/git /usr/bin/ssh-keygen /usr/bin/python3; do [[ -x "$w" ]] || ohne "$w fehlt"; done

repo="$(cd "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
node="$(command -v node || true)"
for n in "$HOME"/.nvm/versions/node/v22.*/bin/node; do [[ -x "$n" ]] && node="$n"; done
[[ -n "$node" && "$("$node" -p 'process.versions.node.split(".")[0]')" == 22 ]] || ohne "Node 22 fehlt (CI-Stand)"
[[ -f "$repo/node_modules/vitest/vitest.mjs" ]] || ohne "node_modules fehlt"

tmp="$(mktemp -d /tmp/tor-pruefungen.XXXXXX)"
trap 'rm -rf -- "$tmp"' EXIT
mkdir -m 700 "$tmp/heim"

# shellcheck disable=SC2016 # Python-Quelltext, keine Shell-Ersetzung.
SPERRE='
import ctypes, errno, os, platform, socket, struct, sys
def ab(t):
    sys.stderr.write("tor-pruefungen.sh: Netzsperre nicht herstellbar (%s) — nichts ausgeführt.\n" % t); sys.exit(97)
arten = {"x86_64": (0xC000003E, 41), "aarch64": (0xC00000B7, 198)}
if platform.machine() not in arten: ab("Architektur unbekannt")
arch, sock = arten[platform.machine()]
def z(code, k, jt=0, jf=0): return struct.pack("HBBI", code, jt, jf, k)
nein = lambda e: z(0x06, 0x00050000 | e)
p = [z(0x20, 4), z(0x15, arch, 1, 0), nein(errno.EPERM), z(0x20, 0)]
p += [z(0x35, 0x40000000, 0, 1), nein(errno.EPERM)]
p += [z(0x15, 425, 0, 1), nein(errno.ENOSYS)]
p += [z(0x15, sock, 0, 3), z(0x20, 16), z(0x15, 1, 1, 0), nein(errno.EPERM), z(0x06, 0x7FFF0000)]
puffer = ctypes.create_string_buffer(b"".join(p))
class Prog(ctypes.Structure): _fields_ = [("len", ctypes.c_ushort), ("filter", ctypes.c_void_p)]
prog = Prog(len(p), ctypes.addressof(puffer))
libc = ctypes.CDLL(None, use_errno=True)
ul = ctypes.c_ulong
if libc.prctl(38, ul(1), ul(0), ul(0), ul(0)) or libc.prctl(22, ul(2), ctypes.byref(prog), ul(0), ul(0)): ab("seccomp")
for art in (socket.AF_INET, socket.AF_INET6):
    try: socket.socket(art, socket.SOCK_STREAM).close()
    except PermissionError: continue
    ab("Netz-Socket weiter möglich")
os.execv(sys.argv[1], sys.argv[1:])
'

cd "$repo"
umask 022
env -i PATH="${node%/*}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" HOME="$tmp/heim" LANG=C.UTF-8 CI=true \
  /usr/bin/python3 -I -c "$SPERRE" "$node" node_modules/vitest/vitest.mjs run \
  pruefungen/edeploy1-freigabetor.test.js pruefungen/edeploy1a-ausfuehrer.test.js \
  pruefungen/edeploy1a-installieren.test.js pruefungen/edeploy1a-tor-ssh.test.js pruefungen/edeploy1a-workflows.test.js \
  pruefungen/edeploy1a-rueckweg-daten.test.js pruefungen/edeploy1a-codeowners.test.js \
  --testTimeout=60000 --reporter=default --reporter=json --outputFile.json="$tmp/tor-tests.json"

"$node" -e '
const r = require(process.argv[1]);
console.log(`Tor-Prüfungen: ${r.numTotalTests} gesamt, ${r.numPassedTests} grün, ${r.numFailedTests} rot, ${r.numPendingTests} übersprungen, ${r.numTodoTests} offen`);
if (!(r.numTotalTests > 0) || r.numFailedTests !== 0 || r.numPendingTests !== 0 || r.numTodoTests !== 0) process.exit(1);
' "$tmp/tor-tests.json"
