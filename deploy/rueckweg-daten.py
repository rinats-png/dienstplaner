#!/usr/bin/env python3
# =====================================================================
#  rueckweg-daten.py — Erklärung zur Datenverträglichkeit des Rückwegs (E-DEPLOY-1a, ED-7 A)
#
#  Ein automatischer Rückweg setzt nur das Bild zurück (compose.override.yml), nie data/ oder zustand/. Er ist nur
#  dann sicher, wenn das alte Bild mit den Daten umgehen kann, die das neue schon angefasst haben könnte. Das weist
#  die Auslieferung selbst aus: Datei deploy/rueckweg-datenstand im ausgelieferten Commit, genau fünf Zeilen:
#
#    CENTRIC-RUECKWEG-DATEN 1
#    gegenueber=<40 Hex>                         laufende Revision, gegen die die Aussage getroffen wurde
#    datenumstellung=keine|ja
#    rueckweg-datenvertraeglich=ja|nein           das alte Bild kann nach dem neuen mit den Daten arbeiten
#    nachweis=<Pfad im Baum>                      Dokument oder Prüfbericht zur Aussage (muss im Commit liegen)
#
#  Gelesen wird die Datei aus dem geprüften Quellarchiv (Prüfsumme) durch den Schalter vps-deploy.sh auf dem Server,
#  nicht aus einer Eingabe des Workflows. Fail-closed: Fehlt die Datei, ist sie nicht genau so geformt, widerspricht
#  sie sich (datenumstellung=keine, aber rueckweg-datenvertraeglich=nein), nennt sie eine andere laufende Revision
#  oder ist die laufende Revision unbekannt, gibt es KEINEN automatischen Rückweg. Dann bleibt der Dienst nach einem
#  Fehlschlag, wie er ist, und der Betreiber entscheidet. Nie werden Daten zurückgespielt oder gelöscht.
#
#  Aufruf (Eingabe auf stdin, höchstens 1024 Byte):
#    rueckweg-daten.py pruefen --gegen <laufende Revision 7..40 Hex>   → „RUECKWEG-AUTO ja …“ (0) / „… nein <Grund>“ (1)
#    rueckweg-daten.py pruefen                                         → „RUECKWEG-ERKLAERUNG gueltig …“ (0) / „… <Grund>“ (1)
#    rueckweg-daten.py schreiben --gegen <40 Hex> --datenumstellung keine|ja --vertraeglich ja|nein --nachweis <Pfad>
#                                                                      → die Datei auf stdout (0)
#  Rückgabe 2: Aufruf ungültig. Gründe: fehlt, ungueltig, widerspruch, nicht-vertraeglich, andere-basis, basis-unbekannt.
# =====================================================================
import re
import sys

KOPF = b"CENTRIC-RUECKWEG-DATEN 1\n"
MAX = 1024
HEX40 = re.compile(r"[0-9a-f]{40}")
HEX_KURZ = re.compile(r"[0-9a-f]{7,40}")
PFAD = re.compile(r"(?!/)(?!.*(^|/)\.\.?(/|\Z))[A-Za-z0-9._/-]{1,120}")


def kanonisch(gegen, umstellung, vertraeglich, nachweis):
    return (
        KOPF
        + b"gegenueber=" + gegen.encode() + b"\n"
        + b"datenumstellung=" + umstellung.encode() + b"\n"
        + b"rueckweg-datenvertraeglich=" + vertraeglich.encode() + b"\n"
        + b"nachweis=" + nachweis.encode() + b"\n"
    )


def lesen(daten):
    """Gibt (gegen, umstellung, vertraeglich, nachweis) zurück oder None, wenn die Datei nicht genau so geformt ist."""
    if not daten.startswith(KOPF) or len(daten) > MAX:
        return None
    z = daten.split(b"\n")
    if len(z) != 6 or z[5] != b"":
        return None
    try:
        t = [x.decode("ascii") for x in z[1:5]]
    except UnicodeDecodeError:
        return None
    m = [re.fullmatch(r"([a-z-]+)=(.*)", x) for x in t]
    if not all(m) or [x.group(1) for x in m] != ["gegenueber", "datenumstellung", "rueckweg-datenvertraeglich", "nachweis"]:
        return None
    gegen, umstellung, vertraeglich, nachweis = (x.group(2) for x in m)
    if not HEX40.fullmatch(gegen) or umstellung not in ("keine", "ja") or vertraeglich not in ("ja", "nein") or not PFAD.fullmatch(nachweis):
        return None
    # Nur diese Form gilt: wieder zusammengesetzt muss sie Byte für Byte gleich sein (kein CR, keine NUL, kein Rest).
    if kanonisch(gegen, umstellung, vertraeglich, nachweis) != daten:
        return None
    return gegen, umstellung, vertraeglich, nachweis


def bewerten(daten, laufend):
    """(erlaubt, Text). laufend=None: nur die Erklärung beurteilen, nicht die Basis."""
    pruefen_basis = laufend is not None
    pre = "RUECKWEG-AUTO" if pruefen_basis else "RUECKWEG-ERKLAERUNG"
    nein = "nein" if pruefen_basis else None

    def aus(grund):
        return False, f"{pre} {nein + ' ' if nein else ''}{grund}"

    if not daten:
        return aus("fehlt")
    e = lesen(daten)
    if e is None:
        return aus("ungueltig")
    gegen, umstellung, vertraeglich, nachweis = e
    if umstellung == "keine" and vertraeglich != "ja":
        return aus("widerspruch")
    if vertraeglich != "ja":
        return aus("nicht-vertraeglich")
    if pruefen_basis:
        if not HEX_KURZ.fullmatch(laufend):
            return aus("basis-unbekannt")
        if not gegen.startswith(laufend):
            return aus("andere-basis")
        return True, f"RUECKWEG-AUTO ja datenumstellung={umstellung} nachweis={nachweis}"
    return True, f"RUECKWEG-ERKLAERUNG gueltig gegenueber={gegen} datenumstellung={umstellung} nachweis={nachweis}"


def main(argv):
    if len(argv) < 2:
        return 2
    modus, rest = argv[1], argv[2:]
    opt = {}
    while rest:
        if len(rest) < 2 or not rest[0].startswith("--") or rest[0] in opt:
            return 2
        opt[rest[0]], rest = rest[1], rest[2:]
    if modus == "pruefen":
        if set(opt) - {"--gegen"}:
            return 2
        daten = sys.stdin.buffer.read(MAX + 1)
        ok, text = bewerten(daten, opt.get("--gegen"))
        print(text)
        return 0 if ok else 1
    if modus == "schreiben":
        if set(opt) != {"--gegen", "--datenumstellung", "--vertraeglich", "--nachweis"}:
            return 2
        g, u, v, n = opt["--gegen"], opt["--datenumstellung"], opt["--vertraeglich"], opt["--nachweis"]
        if not (HEX40.fullmatch(g) and u in ("keine", "ja") and v in ("ja", "nein") and PFAD.fullmatch(n)):
            return 2
        sys.stdout.buffer.write(kanonisch(g, u, v, n))
        return 0
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
