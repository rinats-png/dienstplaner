"""website-tar.py <archiv.tgz> <leeres-ziel> — prüft und entpackt das Website-Archiv (E-DEPLOY-1a, AP4).

Erlaubt sind nur reguläre Dateien und Verzeichnisse mit schlichten Namen: keine Verweise, Hardlinks, Geräte oder
FIFOs, keine absoluten Pfade, kein „..“, nichts mit führendem Punkt, nichts doppelt; Anzahl und Größen begrenzt.
Zuerst wird alles geprüft, dann geschrieben (eigene Schreibroutine, nie extractall). Rückgabe 0 = entpackt.
"""

import gzip
import io
import os
import re
import stat
import sys
import tarfile

MAX_TAR = 100 * 1024 * 1024
MAX_DATEI = 20 * 1024 * 1024
MAX_EINTRAEGE = 2000
NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9._-]{0,99}(/[A-Za-z0-9_][A-Za-z0-9._-]{0,99}){0,7}")


def pruefen(tar):
    dateien, ordner = {}, set()
    for n, m in enumerate(tar):
        if n >= MAX_EINTRAEGE:
            raise ValueError("zu viele Einträge")
        name = m.name[2:] if m.name.startswith("./") else m.name
        if m.type == tarfile.DIRTYPE and name in (".", ""):
            continue
        if not NAME.fullmatch(name) or name in dateien or name in ordner:
            raise ValueError("Name")
        if m.type == tarfile.DIRTYPE:
            ordner.add(name)
        elif m.type in (tarfile.REGTYPE, tarfile.AREGTYPE) and 0 <= m.size <= MAX_DATEI:
            dateien[name] = m
        else:
            raise ValueError("Art oder Größe")
    for name in list(dateien) + list(ordner):
        teile = name.split("/")
        for i in range(1, len(teile)):
            eltern = "/".join(teile[:i])
            if eltern in dateien:
                raise ValueError("Datei als Verzeichnis")
            ordner.add(eltern)
    if "index.html" not in dateien or "404.html" not in dateien or not any(d.startswith("assets/") for d in dateien):
        raise ValueError("unvollständig")
    return dateien, ordner


def main(archiv, ziel):
    if os.path.islink(ziel) or not os.path.isdir(ziel):
        raise ValueError("Ziel")
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | getattr(os, "O_CLOEXEC", 0)
    afd = os.open(archiv, flags)
    with os.fdopen(afd, "rb") as af:
        if not stat.S_ISREG(os.fstat(af.fileno()).st_mode):
            raise ValueError("Archiv")
        with gzip.GzipFile(fileobj=af, mode="rb") as f:
            roh = f.read(MAX_TAR + 1)
    if len(roh) > MAX_TAR:
        raise ValueError("zu groß")
    with tarfile.open(fileobj=io.BytesIO(roh), mode="r:") as tar:
        dateien, ordner = pruefen(tar)
        # Lesbar für den Webserver (anderer Benutzer), unabhängig von den Rechten im Archiv und der umask.
        os.chmod(ziel, 0o755)
        for name in sorted(ordner):
            pfad = os.path.join(ziel, name)
            os.mkdir(pfad)
            os.chmod(pfad, 0o755)
        for name, m in dateien.items():
            inhalt = tar.extractfile(m).read()
            if len(inhalt) != m.size:
                raise ValueError("abgeschnitten")
            fd = os.open(os.path.join(ziel, name), os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644)
            with os.fdopen(fd, "wb") as aus:
                aus.write(inhalt)
                os.fchmod(aus.fileno(), 0o644)


if __name__ == "__main__":
    try:
        main(sys.argv[1], sys.argv[2])
    except Exception as fehler:  # jede Unklarheit lehnt ab
        print(f"abgelehnt: {type(fehler).__name__}: {fehler}", file=sys.stderr)
        sys.exit(1)
