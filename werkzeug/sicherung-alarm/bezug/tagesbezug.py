"""Nur lokaler Unterprozess des Tagesberichts. Kein Abruf, Versand oder Archivinhalt."""
from pathlib import Path
import json
import os
import stat
import sys
import pwd

# Die beiden Bibliotheken stammen aus demselben, fest zugeordneten Paket.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from betriebsbezug import abgleich, eindeutig, zeit
from lenovo import passiv
from p0metadaten import befund


def fordere(ok):
    if not ok:
        raise ValueError()


def daten(p, limit=262144, optional=False):
    """Privater, begrenzter Snapshot vorhandener Statusdateien. Keine Pipes oder Links."""
    try:
        fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except FileNotFoundError:
        if optional:
            return {}
        raise
    with os.fdopen(fd, "rb") as f:
        s = os.fstat(fd)
        fordere(stat.S_ISREG(s.st_mode) and s.st_uid == os.getuid() and s.st_nlink == 1
                and stat.S_IMODE(s.st_mode) in (0o400, 0o600) and 0 < s.st_size <= limit)
        raw = f.read(limit+1)
        neu = os.fstat(fd)
        fordere(len(raw) == s.st_size and neu.st_ctime_ns == s.st_ctime_ns
                and os.path.samestat(neu, p.lstat()))
    d = json.loads(raw.decode("utf-8"), object_pairs_hook=eindeutig,
                   parse_constant=lambda _: fordere(False))
    fordere(type(d) is dict)
    return d


def hauptstand(haus, stand, lage, eingabe):
    # Die frühere freiwillige Projektion gehört zu einem anderen Verfahren.
    if "haupt" in eingabe:
        return 2, "  Hauptsicherung – veraltete Einzelprojektion nicht mit der P0-Kopie vermischen."
    jetzt = zeit(stand)
    d, zeiten, meldungen = befund(haus / ".local/share/centric-hauptabholung",
                                  haus / "centric-sicherung-extern", jetzt)
    if meldungen:
        gruende = ", ".join(sorted({code for code, _ in meldungen}))
        return 1, f"  Hauptsicherung – Abweichung ({gruende}). Vorhandenen Hauptbericht heranziehen."
    if d["ergebnis"] == "wartet":
        return 1, "  Hauptsicherung – Schutzfenster, nächste reguläre Übernahme steht aus."
    eingang = haus / "centric-sicherung-extern/.haupt-eingang"
    if eingang.resolve(strict=True) != eingang:
        raise ValueError()
    e = eingang.stat()
    fordere(stat.S_ISDIR(e.st_mode) and e.st_uid == os.getuid() and not e.st_mode & 0o077)
    if next(eingang.iterdir(), None) is not None:
        return 1, "  Hauptsicherung – Eingang belegt. Laufenden oder unterbrochenen Transport getrennt zuordnen."
    klasse = lage["stand"]["sicherung"]
    if (klasse["ergebnis"] != "ok" or zeit(klasse["zeit"]) != zeiten["quellzeit"]
            or zeiten["quellzeit"] > zeit(lage["zeit"])):
        return 1, "  Hauptsicherung – Quellmeldung und Hauptabgleich zeitlich oder fachlich abweichend."
    minuten = int((jetzt - zeiten["zielzeit"]).total_seconds() // 60)
    transport = ("Abgleich ohne neuen Transport" if zeiten["letzte_uebertragung"] < zeiten["versuch"]
                 else "Übertragung im letzten Lauf")
    return 0, (f"  Hauptsicherung – P0-Ziel {d['zielanzahl']} Einträge, davon {d['nur_im_ziel']} "
               f"nur im Ziel. Alter {minuten} min. {transport}. "
               "Nur Metadaten, kein Byte- oder Wiederanlaufbeleg.")


def punkt(art, haus, stand, lage, eingabe):
    if art == "haupt":
        return hauptstand(haus, stand, lage, eingabe)
    titel = "Widerrufbuch" if art == "wb" else "Hauptsicherung"
    typ = "widerrufbuch" if art == "wb" else "sicherung"
    jetzt = zeit(stand)
    quellstatus = lage["stand"][typ]
    qzeit = zeit(quellstatus["zeit"])
    fordere(qzeit <= zeit(lage["zeit"]))
    if quellstatus["ergebnis"] != "ok" or (jetzt-qzeit).total_seconds() > (150 if art == "wb" else 1800)*60:
        return 1, f"  {titel} – Quellstatus gestört oder veraltet. Letzten Erfolg getrennt klären."
    paket = eingabe.get(art)
    if art == "wb":
        z = passiv("wb", haus / "centric-sicherung-extern/widerrufbuch",
                   haus / ".local/share/centric-abholung/status.json", jetzt=stand)
        if z["fehler"]:
            return 1, "  Widerrufbuch – Abholung oder Snapshot-Metadaten auffällig. Keine Entwarnung."
        fordere(z["grenzeMin"] == 150 and len(z["juengste"]) == 1)
        fordere(zeit(z["mtimeUtc"]) <= zeit(z["letzterErfolg"]) ==
                zeit(z["letzterVersuch"]) <= jetzt)
        if zeit(z["mtimeUtc"]) < qzeit:
            return 1, "  Widerrufbuch – neuere Quellmeldung als der lokale Stand. Nächste reguläre Übergabe abwarten."
    if paket is None:
        return 1, f"  {titel} – Zielmetadaten zeitgerecht ({z['anzahl']} Einträge). Vollständiger Quellbeleg fehlt."
    quelle = paket["quelle"]
    fordere(quelle["art"] == typ and zeit(quelle["zeit"]) == qzeit
            and quelle["ergebnis"] == quellstatus["ergebnis"])
    fordere(type(quelle["code"]) is int)
    wb_befund = abgleich({**paket, "ziel": z, "stand": stand})
    if not wb_befund["metadatenZugeordnet"]:
        return 1, f"  {titel} – Generation, Zeit oder Werkzeugbezug abweichend. Unabhängigen Stand klären."
    return 0, f"  {titel} – Metadaten zugeordnet. Bytegleichheit am Ziel und Wiederanlauf bleiben unbelegt."


def bericht(verz, stand):
    uid = os.getuid()
    haus = Path(pwd.getpwuid(uid).pw_dir)
    fordere(uid != 0 and haus == Path.home() and verz == haus / ".local/share/centric-alarm/zustand"
            and verz.resolve(strict=True) == verz)
    for p in (verz, verz.parent):
        s = p.stat()
        fordere(s.st_uid == uid and stat.S_ISDIR(s.st_mode) and stat.S_IMODE(s.st_mode) == 0o700)
    eingabe = daten(verz / "betriebsbezug.json", 8388608, optional=True)
    fordere(set(eingabe) <= {"wb", "haupt", "monitoring"})
    erg = {"code": 0, "zeilen": []}
    # Nur die interne Pipe des Aufrufers erhält das optionale Monitoringobjekt.
    # Der Tagesbericht stellt ausschließlich die dort freigegebenen Zeilen dar.
    if "monitoring" in eingabe:
        erg["monitoring"] = eingabe["monitoring"]
    try:
        lage = daten(verz.parent / "lagebericht.json")
        lokal = daten(verz / "betriebsstatus.json")
        fordere(type(lage["version"]) is int and lage["version"] == 1
                and lage["art"] == "sicherung-lagebericht" and lokal["rolle"] == "lenovo")
        for b in (lage, lokal):
            fordere(b["modus"] == "scharf" and 0 <= (zeit(stand)-zeit(b["zeit"])).total_seconds() <= 2700)
    except (OSError, KeyError, TypeError, ValueError, OverflowError):
        return {**erg, "code": 2, "zeilen": ["  Quell- oder Lenovo-Bericht fehlt, ist veraltet oder nicht zuordenbar.",
                                            "  Keine Generation aus einer älteren Statusmeldung ableiten."]}
    for art, titel in (("wb", "Widerrufbuch"), ("haupt", "Hauptsicherung")):
        try:
            code, zeile = punkt(art, haus, stand, lage, eingabe)
        except (OSError, KeyError, TypeError, ValueError, OverflowError, RuntimeError, AttributeError):
            code, zeile = 2, f"  {titel} – unvollständiger oder widersprüchlicher Beleg."
        erg["code"] = max(erg["code"], code)
        erg["zeilen"].append(zeile)
    return erg


if __name__ == "__main__":
    try:
        ziel = os.fstat(1).st_mode
        fordere(len(sys.argv) == 3 and (stat.S_ISFIFO(ziel) or stat.S_ISSOCK(ziel)))
        aus = bericht(Path(sys.argv[1]), sys.argv[2])
        print(json.dumps(aus, ensure_ascii=True, allow_nan=False, separators=(",", ":")))
    except (OSError, ValueError, KeyError, TypeError, RuntimeError, AttributeError, OverflowError):
        raise SystemExit(2)
