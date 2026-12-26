# Tor (E-DEPLOY-1, U5): Abhängigkeiten nur aus registry.npmjs.org. Aufruf: python3 -I -S lockfile.py <kontext>
# Läuft ohne root: Ausführer-Modus als Betriebskonto, geparkter Modus als nobody (setpriv). package-lock.json (Version 2 oder 3) und package.json werden
# mit O_NOFOLLOW gelesen. Abgelehnt: jedes "resolved" außerhalb https://registry.npmjs.org/, fehlende sha512-Integrität,
# verlinkte oder gebündelte Pakete, git/http/file/npm-Alias-Angaben in package.json. Keine Ausgabe.
import json, os, re, stat, sys

PRAEFIX = "https://registry.npmjs.org/"
BEREICH = re.compile(r"^[0-9A-Za-z.^~<>=* |-]{1,100}$")

def lies(verz, name):
    d = os.open(verz, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        f = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=d)
        st = os.fstat(f)
        if not stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or st.st_size > 32 * 1024 * 1024:
            os.close(f)
            raise ValueError
        with os.fdopen(f, "rb") as h:
            return json.loads(h.read().decode("utf-8"))
    finally:
        os.close(d)

def resolved_ok(x):
    if isinstance(x, dict):
        for k, v in x.items():
            if k == "resolved" and not (isinstance(v, str) and v.startswith(PRAEFIX) and "/../" not in v):
                return False
            if k == "version" and isinstance(v, str) and ":" in v:
                return False
            if not resolved_ok(v):
                return False
    elif isinstance(x, list):
        return all(resolved_ok(v) for v in x)
    return True

def main():
    k = sys.argv[1]
    lock, pkg = lies(k, "package-lock.json"), lies(k, "package.json")
    if lock.get("lockfileVersion") not in (2, 3) or not isinstance(lock.get("packages"), dict):
        return 1
    for name, p in lock["packages"].items():
        if name == "":
            continue
        if not isinstance(p, dict) or p.get("link") or p.get("inBundle"):
            return 1
        if not (isinstance(p.get("resolved"), str) and p["resolved"].startswith(PRAEFIX)):
            return 1
        if not (isinstance(p.get("integrity"), str) and p["integrity"].startswith("sha512-")):
            return 1
    if not resolved_ok(lock):
        return 1
    for feld in ("dependencies", "devDependencies", "optionalDependencies", "peerDependencies"):
        for v in (pkg.get(feld) or {}).values():
            if not (isinstance(v, str) and BEREICH.match(v)):
                return 1
    for feld in ("overrides", "bundleDependencies", "bundledDependencies", "workspaces"):
        if pkg.get(feld):
            return 1
    return 0

try:
    sys.exit(main())
except Exception:
    sys.exit(1)
