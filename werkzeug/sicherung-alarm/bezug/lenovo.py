"""V3 mit Generationsbezug 02. Nur Lesefunktionen, keine Übernahme oder CLI."""
import hashlib
import json
import os
import re
import stat
from datetime import datetime, timezone
from pathlib import Path

# Voreinstellungen der Abholskripte, getrennt von der Hauptlaufwarnung nach 30 h.
ERLAUBT = {"haupt": 2160, "wb": 150}


def _verlange(bedingung, meldung):
    if not bedingung:
        raise ValueError(meldung)


def _pfad(p):
    p = Path(p)
    _verlange(p.is_absolute() and p.resolve(strict=True) == p, "Pfad muss absolut und ohne Links sein")
    return p


def _privat(p, ordner=False):
    p = _pfad(p)
    s = p.lstat()
    _verlange(s.st_uid == os.getuid() and stat.S_IMODE(s.st_mode) in ((0o700,) if ordner else (0o400, 0o600)),
               "Eigentümer oder private Rechte fehlen")
    _verlange(stat.S_ISDIR(s.st_mode) if ordner else stat.S_ISREG(s.st_mode) and s.st_nlink == 1, "Unzulässiger Dateityp")
    return p


def _eindeutig(paare):
    ergebnis = {}
    for feld, wert in paare:
        if feld in ergebnis:
            raise ValueError("Mehrdeutige Metadaten")
        ergebnis[feld] = wert
    return ergebnis


def _metadata(p, limit=65536):
    p = _privat(p)
    with os.fdopen(os.open(p, os.O_RDONLY | os.O_NOFOLLOW), "rb") as f:
        raw = f.read(limit + 1)
    _verlange(len(raw) <= limit, "Status zu groß")
    obj = json.loads(raw, object_pairs_hook=_eindeutig)
    _verlange(type(obj) is dict, "Status unlesbar")
    return obj


def _zeit(t):
    _verlange(isinstance(t, str), "UTC fehlt")
    d = datetime.fromisoformat(t.replace("Z", "+00:00"))
    _verlange(d.tzinfo is not None, "Zeitzone fehlt")
    return d.timestamp()


def passiv(art, repo, status=None, jetzt=None, grenze=None):
    """Nur reguläre Snapshot-Dateien zählen und Zeitstempel lesen. Kein restic, kein Netz."""
    grenze = ERLAUBT[art] if grenze is None else grenze
    _verlange(type(grenze) is int and 60 <= grenze <= 10080, "Altersparameter unzulässig")
    jetzt = datetime.now(timezone.utc).timestamp() if jetzt is None else _zeit(jetzt)
    fehler = []
    aus = {"art": art, "grenzeMin": grenze, "fehler": fehler, "ruecklesebeleg": False}
    try:
        ziel = _privat(repo, True)
        schnitt = _pfad(ziel / "snapshots")
        anzahl, neu = 0, None
        namen = []
        juengste = []
        with os.scandir(schnitt) as dateien:
            for d in dateien:
                if not d.is_file(follow_symlinks=False) or not re.fullmatch("[0-9a-f]{64}", d.name):
                    fehler.append("Fremdeintrag")
                    continue
                info = d.stat(follow_symlinks=False)
                if info.st_nlink != 1 or info.st_size < 1:
                    fehler.append("Ungültige Snapshot-Metadaten")
                    continue
                mt = info.st_mtime
                namen.append(d.name)
                if neu is None or mt > neu:
                    juengste = [d.name]
                elif mt == neu:
                    juengste.append(d.name)
                anzahl += 1
                neu = max(neu, mt) if neu is not None else mt
        aus["anzahl"] = anzahl
        aus["juengste"] = sorted(juengste)
        aus["snapshotListeSha256"] = hashlib.sha256(
            "".join(name + "\n" for name in sorted(namen)).encode("ascii")).hexdigest()
        if neu is None:
            fehler.append("Keine Snapshot-Metadaten")
        else:
            aus["mtimeUtc"] = datetime.fromtimestamp(neu, timezone.utc).isoformat()
            aus["alterMin"] = int((jetzt - neu) // 60)
            if neu > jetzt or jetzt - neu > 60 * grenze:
                fehler.append("Dateizeit zukünftig oder veraltet")
    except (OSError, ValueError, RuntimeError, OverflowError):
        fehler.append("Metadaten nicht sicher lesbar")
    try:
        _verlange(status is not None, "Status fehlt")
        d = _metadata(status)
        typ = d.get("art")
        if (art == "haupt" and typ != "abholung-haupt") or (art == "wb" and (
                typ is not None or Path(status) != Path.home() / ".local/share/centric-abholung/status.json"
                or Path(repo) != Path.home() / "centric-sicherung-extern/widerrufbuch")):
            fehler.append("Status gehört zu anderer Quelle")
        erfolg, versuch = _zeit(d.get("letzte_erfolgreiche")), _zeit(d.get("zeit"))
        if not (erfolg <= versuch <= jetzt and jetzt - erfolg <= grenze * 60):
            fehler.append("Letzter Erfolg zu alt oder Zeitfolge unklar")
        if d.get("ergebnis") != "ok":
            fehler.append("Letzter Versuch fehlgeschlagen")
        if type(d.get("sicherungen")) is not int or d["sicherungen"] != aus.get("anzahl"):
            fehler.append("Statuszahl weicht ab")
        aus.update(letzterErfolg=d["letzte_erfolgreiche"], letzterVersuch=d["zeit"])
    except (OSError, ValueError, TypeError, RuntimeError, OverflowError):
        fehler.append("Status fehlt oder unlesbar")
    aus["lage"] = "offen" if fehler else "Metadaten zeitgerecht"
    return aus
