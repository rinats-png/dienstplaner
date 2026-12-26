# Tor (E-DEPLOY-1): kopiert genau eine Eingabedatei sicher. Aufruf: python3 -I -S einlesen.py <verz> <name> <ziel> <max>
# Verzeichnis und Datei mit O_NOFOLLOW, Datei mit O_NONBLOCK (FIFO blockiert nicht); nur reguläre Dateien mit genau
# einem Link (kein harter Link auf fremde Dateien), höchstens <max> Bytes; Ziel wird neu angelegt (O_EXCL).
# Keine Ausgabe; Rückgabe 0 nur bei vollständiger Kopie.
import os, stat, sys

def main():
    verz, name, ziel, grenze = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
    if "/" in name or name in (".", ".."):
        return 1
    d = os.open(verz, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
    f = None
    aus = None
    try:
        f = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_NOCTTY | os.O_CLOEXEC, dir_fd=d)
        st = os.fstat(f)
        if not stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or st.st_size > grenze:
            return 1
        aus = os.open(ziel, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600)
        n = 0
        while True:
            b = os.read(f, 1 << 20)
            if not b:
                break
            n += len(b)
            if n > grenze:
                return 1
            mv = memoryview(b)
            while mv:
                mv = mv[os.write(aus, mv):]
        return 0 if n == st.st_size else 1
    finally:
        for fd in (aus, f, d):
            if fd is not None:
                os.close(fd)

try:
    sys.exit(main())
except Exception:
    sys.exit(1)
