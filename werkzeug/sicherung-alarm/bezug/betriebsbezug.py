"""Anschluss an lenovo.passiv (mit 02) für bereits vorliegende Metadaten.
Keine Abholung, kein Archivzugriff, kein Versand und keine Statusänderung.
"""
import json
import re
import sys
from datetime import datetime, timezone
from math import ceil

BILD = {
    "0c1a0ea8213d9442798b83be6c019bc0aff6e59d":
        "sha256:9080e7e36372c3e102999f5893b80e6cca7f0592a67ada9e805edf72e4f885d8",
    "ca46082e7ea9cfa83f0de58b2f5941791394cdf7":
        "sha256:a837105de5d3934be404e6f69e94f4b796e874026d6cdab8461af07826a2fe12",
}
KATEGORIEN = frozenset(("loeschungen", "anonymisierungen", "geloeschteKonten",
    "widerrufeneMitgliedschaften", "gesperrteZugangscodes", "widerrufeneZweifaktoren",
    "entzogeneBerechtigungen", "sperrenVertragsstaende", "aufbewahrungsregeln", "op09Nebenablagen"))


def zeit(t):
    if not isinstance(t, str) or "T" not in t:
        raise ValueError()
    v = datetime.fromisoformat(t.replace("Z", "+00:00"))
    if v.tzinfo is None:
        raise ValueError()
    return v.astimezone(timezone.utc)


def id_ok(s):
    return isinstance(s, str) and s != "0"*64 and bool(re.fullmatch("[a-f0-9]{64}", s))


def abgleich(d):
    # Quelle aus status_schreiben im jeweiligen Sicherungsskript, ohne Inhalte.
    q, z, b = d["quelle"], d["ziel"], d["bindung"]
    typ = {"sicherung": "haupt", "widerrufbuch": "wb"}[q["art"]]
    fehler = []
    jetzt = zeit(d["stand"])
    stichtag = zeit(q["zeit"])
    ende = zeit(z["letzterErfolg"])
    snapshot = q["snapshot_id"]
    if q["ergebnis"] != "ok" or q["schritt"] != "fertig":
        fehler.append("Quelllauf unbestätigt oder Warnung")
    if not id_ok(snapshot) or b["generation"] != snapshot or z["juengste"] != [snapshot]:
        fehler.append("Aktuelle Generation nicht eindeutig zuordenbar")
    if not b.get("quellbeleg") or not b.get("zielbeleg"):
        fehler.append("Belegverweis fehlt")
    if b["release"] not in BILD or q["bild"] != BILD.get(b["release"]):
        fehler.append("Werkzeugbild nicht zugeordnet")
    if z["art"] != typ or z["fehler"] != [] or type(z["anzahl"]) is not int or z["anzahl"] < 1:
        fehler.append("Zielstatus unvollständig")
    # Alter pro Quelle und pro Ziel getrennt, kein Vergleich der Aufbewahrungsanzahlen.
    grenze = z["grenzeMin"]
    if type(grenze) is not int or not 60 <= grenze <= 10080:
        raise ValueError()
    mt = zeit(z["mtimeUtc"])
    if (not stichtag <= mt <= ende <= jetzt or ende != zeit(z["letzterVersuch"])
            or (jetzt - stichtag).total_seconds() > (1800 if typ == "haupt" else 150)*60
            or (jetzt - mt).total_seconds() > grenze*60):
        fehler.append("Zeitfolge oder Alter")
    if typ == "wb":
        if (q["nachweis"] != "check+liste+rueckholung+siegel" or q["code"] != 0
                or not re.fullmatch("[0-9a-f]{16}", q["repo"]) or q["repo"] != b["repo"]):
            fehler.append("WB-Nachweis oder Repositorykennung")
    else:
        u = d["uebernahme"]
        if (u["generation"] != snapshot or u["release"] != b["release"] or u["image"] != q["bild"]
                or not id_ok(b["konfigSha256"]) or u["konfigSha256"] != b["konfigSha256"]
                or not id_ok(z["snapshotListeSha256"]) or u["snapshotListeSha256"] != z["snapshotListeSha256"]
                or d["ergebnis"]["status"] != "separat übernommen" or d["ergebnis"]["code"] != 0
                or d["ergebnis"]["lage"].get("snapshotListeSha256") != z["snapshotListeSha256"]):
            fehler.append("Repositorybezug oder Übernahme unbestätigt")
    return {"art": typ, "metadatenZugeordnet": not fehler, "offen": fehler,
            "zielBytegleich": None, "restoreFreigabe": False, "automatischWiederholen": False}


def verlauf(d):
    # Ausfall- oder Übungsprotokoll. Niemals aus einer lokalen Teilprobe extrapolieren.
    art = d["art"]
    if art not in ("Hostverlust", "Korruption", "Erpressungssoftware"):
        raise ValueError()
    start, alt, fertig = (zeit(d[k]) for k in ("ausfall", "konsistenzstand", "fachlichFreigegeben"))
    if not alt <= start <= fertig <= zeit(d["stand"]):
        raise ValueError()
    if not id_ok(d["generation"]) or d["release"] not in BILD or d["bild"] != BILD[d["release"]]:
        raise ValueError()
    for k in ("unabhaengigeGeneration", "saubereUmgebung", "aktuellerAnkerabgleich",
              "rollenfreigabe", "betriebsprotokoll"):
        if not id_ok(d[k]):
            raise ValueError()
    kategorien = d["kategorien"]
    if set(kategorien) != KATEGORIEN:
        raise ValueError()
    for eintrag in kategorien.values():
        if (eintrag["generation"] != d["generation"] or not id_ok(eintrag["beleg"])
                or eintrag["status"] not in ("angewandt", "geprueft", "geschuetzt")
                or not start <= zeit(eintrag["zeit"]) <= fertig):
            raise ValueError()
    return {"art": art, "datenlueckeSek": ceil((start-alt).total_seconds()),
            "unterbrechungSek": ceil((fertig-start).total_seconds()),
            "garantierteZiele": None, "restoreFreigabe": False}


def eindeutig(paare):
    ergebnis = dict(paare)
    if len(ergebnis) != len(paare):
        raise ValueError()
    return ergebnis


if __name__ == "__main__":
    try:
        raw = sys.stdin.buffer.read(1048577)
        if len(raw) > 1048576:
            raise ValueError()
        d = json.loads(raw.decode("utf-8"), object_pairs_hook=eindeutig)
        bild = {"abgleich": abgleich, "verlauf": verlauf}[d["modus"]](d)
        rc = 1 if bild.get("offen") else 0
    except (OSError, KeyError, ValueError, TypeError, AttributeError, OverflowError, RecursionError):
        bild = {"offen": ["Keine belastbare Zuordnung"], "restoreFreigabe": False}
        rc = 2
    print(json.dumps(bild, ensure_ascii=False))
    raise SystemExit(rc)
