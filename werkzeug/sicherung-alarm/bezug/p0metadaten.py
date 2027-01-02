import json
import os
import re
import shutil
import stat
from datetime import datetime, timezone


def zeit(wert):
    if not isinstance(wert, str) or not re.fullmatch(
            r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)", wert):
        raise ValueError()
    return datetime.fromisoformat(wert.replace("Z", "+00:00")).astimezone(timezone.utc)


def eindeutig(paare):
    obj = dict(paare)
    if len(obj) != len(paare):
        raise ValueError()
    return obj


def privat(p):
    s = p.lstat()
    if (p.resolve(strict=True) != p or not stat.S_ISDIR(s.st_mode)
            or s.st_uid != os.getuid() or s.st_mode & 0o077):
        raise ValueError()


def lese(p):
    privat(p.parent)
    fd = os.open(p, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as f:
        s = os.fstat(fd)
        if (not stat.S_ISREG(s.st_mode) or s.st_uid != os.getuid() or s.st_nlink != 1
                or stat.S_IMODE(s.st_mode) not in (0o400, 0o600) or not 0 < s.st_size <= 65536):
            raise ValueError()
        raw = f.read(65537)
        if (len(raw) != s.st_size or os.fstat(fd).st_ctime_ns != s.st_ctime_ns
                or not os.path.samestat(s, p.lstat())):
            raise ValueError()
    d = json.loads(raw.decode("utf-8"), object_pairs_hook=eindeutig)
    if type(d) is not dict:
        raise ValueError()
    return d


def zielnamen(base):
    ziel = base / "haupt-aktuell"
    privat(base)
    privat(ziel)
    p = ziel / "snapshots"
    if not stat.S_ISDIR(p.lstat().st_mode):
        raise ValueError()
    namen = set()
    for eintrag in p.iterdir():
        s = eintrag.lstat()
        if (not re.fullmatch("[0-9a-f]{64}", eintrag.name)
                or not stat.S_ISREG(s.st_mode) or s.st_size < 1):
            raise ValueError()
        namen.add(eintrag.name)
    return namen


FEHLER = (OSError, ValueError, TypeError, KeyError, RuntimeError, OverflowError)


def befund(state, base, now):
    lage = []
    zeiten = {}
    try:
        if shutil.disk_usage(base).free < 2 * 1024**3:
            lage.append(("speicher", "Speicherreserve auf dem Lenovo unterschritten"))
    except OSError:
        lage.append(("platz", "Speicherreserve nicht bestimmbar"))
    try:
        d = lese(state / "status.json")
        for feld in ("versuch", "letzter_abgleich", "letzte_uebertragung", "quellzeit", "zielzeit"):
            t = zeit(d[feld])
            if t > now:
                raise ValueError()
            zeiten[feld] = t
        for feld in ("quellsnapshot", "zielgeneration"):
            if not isinstance(d[feld], str) or not re.fullmatch("[0-9a-f]{64}", d[feld]) or d[feld] == "0"*64:
                raise ValueError()
        if any(type(d[k]) is not int or d[k] < 0 for k in ("fehlend", "zielanzahl", "nur_im_ziel")):
            raise ValueError()
        if not (zeiten["zielzeit"] <= zeiten["letzte_uebertragung"] <= zeiten["letzter_abgleich"]):
            raise ValueError()
        if d["ergebnis"] == "ok":
            if (d.get("fehler") is not None or d["quellsnapshot"] != d["zielgeneration"]
                    or zeiten["zielzeit"] != zeiten["quellzeit"]
                    or zeiten["versuch"] > zeiten["letzter_abgleich"]
                    or d["nur_im_ziel"] >= d["zielanzahl"] or d["fehlend"]):
                lage.append(("differenz", "Quell- und Zielstand widersprechen sich"))
        elif d["ergebnis"] == "wartet":
            if (d["fehlend"] < 1 or d.get("fehler") is not None
                    or zeiten["versuch"] < zeiten["letzter_abgleich"]):
                raise ValueError()
        else:
            lage.append(("fehler", "Hauptübertragung oder Quellenabgleich fehlgeschlagen"))
            if d["fehlend"]:
                lage.append(("differenz", "Quellgenerationen fehlen auf dem Ziel"))
    except FEHLER:
        return {}, {}, [("status", "Hauptstatus fehlt, ist unlesbar oder widersprüchlich"), *lage]

    if (now - zeiten["versuch"]).total_seconds() > 7200:
        lage.append(("ausgeblieben", "Der geplante Hauptabgleich ist ausgeblieben"))
    alter = (now - zeiten["zielzeit"]).total_seconds()/3600
    if alter > 48:
        lage.append(("kritisch", "Unabhängige Hauptkopie älter als 48 Stunden"))
    elif alter > 24:
        lage.append(("warnung", "Unabhängige Hauptkopie älter als 24 Stunden"))
    try:
        namen = zielnamen(base)
        if d["zielgeneration"] not in namen or len(namen) != d["zielanzahl"]:
            lage.append(("inventar", "Zielgeneration fehlt oder Zielanzahl weicht ab"))
    except FEHLER:
        lage.append(("ziel", "Zielmetadaten fehlen oder sind unlesbar"))
    return d, zeiten, lage
