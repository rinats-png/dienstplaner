#!/usr/bin/env python3
"""Die drei Demozugänge im Raum demo-schau an ihren Betrieb binden (W237) – für das Telefon (Termius).

Aufruf auf dem VPS, NACH der Auslieferung von W225:  python3 ~/demo-bindung.py
Keine Argumente, keine Umgebungsvariablen. Beliebig wiederholbar.

Ablauf: Verwalterschlüssel und ein Code der App (verdeckt) -> Trockenlauf mit Tabelle -> Bestätigung durch Eingabe
„binden“ -> POST /einrichten/bindung -> Kontrolle über /api/demos und /api/demo -> Demositzungen abgemeldet.

Sicherheit (wie deploy/betreiber/zugaenge-erneuern.py):
- Ziel und Raum stehen fest im Skript; nur https://; keine Weiterleitung wird verfolgt.
- Schlüssel und Code verdeckt (getpass), nur im Speicher: nicht auf der Platte, nicht in der Prozessliste, nicht in
  der Ausgabe. Der Code wird einmal gegen einen Nachweis getauscht (15 Minuten, ebenfalls nur im Speicher).
- Geändert werden nur Zugänge mit demo=true in demo-schau, nur nach der festen Zuordnung. Passt der Bestand nicht
  dazu, endet das Skript ohne Änderung.
"""
import getpass
import http.client
import json
import re
import sys
import time
import urllib.error
import urllib.request
import warnings

APP = "https://app.centric-dienstplanung.de"
RAUM = "demo-schau"
# Feste Zuordnung für den Produktionsraum (Betreiberangabe und Bestand, 07.12.2026). Der Raum trägt eigene Kennungen,
# nicht die der Vorlage. Je Zeile: Wort im Namen des Demozugangs, Betriebskennung, exakter Betriebsname, Zugangskennung.
# Alle vier müssen zusammenpassen, sonst endet das Skript ohne Änderung.
ZUORDNUNG = (("nordwacht", "m_f8bqn8d", "Nordwacht Sicherheitsdienste GmbH", "04a545d6"),
             ("lindenhof", "m_sifilei", "Seniorenzentrum Lindenhof", "26b9d0c8"),
             ("steinbach", "m_79ns414", "Steinbach Fertigung GmbH", "f58e95b5"))
ZEITLIMIT = 30


class Abbruch(Exception):
    pass


class _KeineWeiterleitung(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_OEFFNER = urllib.request.build_opener(_KeineWeiterleitung)


def aus(text=""):
    print(text, flush=True)


def verdeckt(text):
    # Ohne Terminal würde getpass die Eingabe sichtbar lesen – dann lieber abbrechen.
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            return getpass.getpass(text).strip()
        except getpass.GetPassWarning:
            raise Abbruch("verdeckte Eingabe nicht möglich (kein Terminal)") from None


def anfrage(methode, pfad, rumpf=None, kopf=None):
    daten = json.dumps(rumpf).encode() if rumpf is not None else None
    req = urllib.request.Request(APP + pfad, data=daten, method=methode)
    req.add_header("origin", APP)
    if daten is not None:
        req.add_header("content-type", "application/json")
    for k, v in (kopf or {}).items():
        req.add_header(k, v)
    try:
        with _OEFFNER.open(req, timeout=ZEITLIMIT) as r:
            st, roh = r.status, r.read()
    except urllib.error.HTTPError as e:
        try:
            d = json.loads(e.read() or b"{}")
        except (ValueError, OSError, http.client.HTTPException):
            d = {}
        return e.code, d if isinstance(d, dict) else {}
    except (OSError, http.client.HTTPException) as e:
        # Nur die Art des Fehlers, nie Werte.
        raise Abbruch(f"Netzfehler ({type(e).__name__})") from None
    try:
        d = json.loads(roh or b"{}")
    except ValueError:
        raise Abbruch(f"Antwort ohne JSON (HTTP {st})") from None
    if not isinstance(d, dict):
        raise Abbruch(f"Antwort ohne JSON-Objekt (HTTP {st})")
    return st, d


def fehlertext(st, d):
    f = (d or {}).get("fehler") or ""
    zusatz = f": {f}" if f else ""
    w = (d or {}).get("wartet")
    if st == 429 and isinstance(w, (int, float)):
        zusatz += f" (in {int(w // 60) + 1} Minuten erneut)"
    return f"HTTP {st}{zusatz}"


def anmelden_verwaltung():
    """Schlüssel + frischer Code -> Kopfzeilen mit Nachweis. Ändert nichts."""
    s = verdeckt("Verwalterschlüssel (verdeckt): ")
    if not s:
        raise Abbruch("nichts eingegeben")
    try:
        s.encode("latin-1")
    except UnicodeError:
        raise Abbruch("Schlüssel enthält unerlaubte Zeichen (falsch eingefügt?)") from None
    if re.search(r"\s", s):
        raise Abbruch("Schlüssel enthält Leerzeichen (falsch eingefügt?)")
    for _ in range(3):
        c = re.sub(r"\s", "", verdeckt("Code aus der App (verdeckt): ")).upper()
        if not re.fullmatch(r"\d{6}|[A-Z0-9]{4}(-[A-Z0-9]{4}){3}", c):
            aus("Bitte 6 Ziffern.")
            continue
        st, d = anfrage("POST", "/einrichten/zweifaktor", {"aktion": "nachweis"},
                        {"authorization": "Bearer " + s, "x-centric-zweifaktor": c})
        if st == 200 and d.get("nachweis"):
            return {"authorization": "Bearer " + s, "x-centric-zweifaktor-nachweis": d["nachweis"]}
        if st == 401 and d.get("zweifaktor") in ("falsch", "erforderlich"):
            aus("Code nicht angenommen. Nächsten Code abwarten.")
            continue
        raise Abbruch("Anmeldung abgewiesen – " + fehlertext(st, d))
    raise Abbruch("zu viele falsche Codes")


def kurz(wert):
    """Nur druckbare Zeichen aus Serverdaten."""
    return "".join(z for z in str(wert) if z.isprintable())[:40]


def trockenlauf(kopf):
    """Liest Bestand und Zugänge und liefert (plan, betriebe). Wirft Abbruch, sobald etwas nicht passt."""
    st, b = anfrage("GET", "/einrichten/bindung?bestand=" + RAUM, None, kopf)
    if st != 200 or b.get("bestand") != RAUM or b.get("trockenlauf") is not True:
        raise Abbruch("Trockenlauf nicht abrufbar – " + fehlertext(st, b))
    st, u = anfrage("GET", "/einrichten/uebersicht?bestand=" + RAUM, None, kopf)
    if st != 200 or u.get("bestand") != RAUM:
        raise Abbruch("Übersicht nicht abrufbar – " + fehlertext(st, u))
    betriebe = b.get("betriebe") or []
    alle = u.get("zugaenge") or []
    vorschau = {z.get("kennung"): z for z in b.get("zugaenge") or []}

    aus()
    aus(f"Betriebe im Raum {RAUM}:")
    for m in betriebe:
        aus(f"  Stelle {m.get('stelle')}: {kurz(m.get('id'))}  {kurz(m.get('name'))}")

    demos = [z for z in alle if z.get("demo") is True and z.get("rolle") != "betreiber" and not z.get("gesperrt")]
    aus()
    aus("Aktive Demozugänge (heute):")
    for z in demos:
        v = vorschau.get(z.get("kennung")) or {}
        akt = v.get("aktuell") or {}
        aus(f"  {kurz(z.get('name'))}  [{kurz(z.get('kennung'))}, {kurz(z.get('rolle'))}]")
        aus(f"     Stelle {z.get('betrieb')} zeigt: {kurz(akt.get('id') or '-')}")
        aus(f"     gebunden: {kurz(z.get('mandantId') or 'nein')}")

    if len(demos) != len(ZUORDNUNG):
        raise Abbruch(f"erwartet {len(ZUORDNUNG)} aktive Demozugänge, gefunden {len(demos)}")
    plan = []
    if len(betriebe) != len(ZUORDNUNG):
        raise Abbruch(f"Bestand passt nicht: erwartet {len(ZUORDNUNG)} Betriebe, gefunden {len(betriebe)}")
    for wort, kennung_m, betriebsname, zugang in ZUORDNUNG:
        # Betrieb aus dem Bestand prüfen, nicht annehmen: Kennung genau einmal, Name passt, Name nur dort.
        mit_id = [m for m in betriebe if m.get("id") == kennung_m]
        mit_name = [m for m in betriebe if wort in str(m.get("name") or "").lower()]
        if len(mit_id) != 1 or len(mit_name) != 1 or mit_id[0] != mit_name[0] or mit_id[0].get("name") != betriebsname:
            raise Abbruch(f"Bestand passt nicht: „{wort}“ ist nicht eindeutig der Betrieb {kennung_m}")
        zg = [z for z in demos if wort in str(z.get("name") or "").lower()]
        if len(zg) != 1:
            raise Abbruch(f"nicht genau ein Demozugang „{wort}“ (gefunden {len(zg)})")
        z = zg[0]
        if z.get("kennung") != zugang:
            raise Abbruch(f"Demozugang „{wort}“ hat nicht die erwartete Zugangskennung {zugang}")
        if not z.get("id") or z.get("kennung") not in vorschau or sum(
                1 for x in alle if x.get("kennung") == z.get("kennung")) != 1:
            raise Abbruch(f"Demozugang „{wort}“ ist nicht eindeutig bestimmbar")
        if z.get("mandantId") and z.get("mandantId") != kennung_m:
            raise Abbruch(f"„{wort}“ ist schon an {kurz(z.get('mandantId'))} gebunden – nicht über dieses Skript änderbar")
        plan.append({"wort": wort, "mandantId": kennung_m, "stelle": mit_id[0].get("stelle"), "kennung": z["kennung"],
                     "id": z["id"], "name": z.get("name"), "alt": z.get("betrieb"),
                     "fertig": z.get("mandantId") == kennung_m})

    aus()
    aus("Plan:")
    for p in plan:
        tun = "schon richtig, nichts zu tun" if p["fertig"] else (
            "binden" if p["alt"] == p["stelle"] else f"UMbinden (Stelle {p['alt']} -> {p['stelle']})")
        aus(f"  {p['wort']} -> {p['mandantId']}: {tun}")

    # Der Server verweigert eine Umbindung, wenn der Raum auch andere als Demo- und Betreiberzugänge trägt.
    fremd = [z for z in alle if z.get("demo") is not True and z.get("rolle") != "betreiber"]
    if fremd and any(not p["fertig"] and p["alt"] != p["stelle"] for p in plan):
        raise Abbruch(f"{len(fremd)} Nicht-Demozugänge im Raum – der Server würde nicht umbinden")
    return plan


def binden(kopf, plan):
    offen = [p for p in plan if not p["fertig"]]
    if not offen:
        aus()
        aus("Alle drei sind schon richtig gebunden. Keine Änderung.")
        return
    aus()
    try:
        antwort = input(f"{len(offen)} Zugänge ändern? Genau „binden“ eingeben: ").strip()
    except EOFError:
        antwort = ""
    if antwort != "binden":
        raise Abbruch("nicht bestätigt – nichts geändert")
    zuordnung = []
    for p in offen:
        z = {"kennung": p["kennung"], "mandantId": p["mandantId"]}
        if p["alt"] != p["stelle"]:
            z["abweichend"] = True
        zuordnung.append(z)
    try:
        st, d = anfrage("POST", "/einrichten/bindung", {"bestand": RAUM, "zuordnung": zuordnung}, kopf)
    except Abbruch as e:
        raise Abbruch(f"{e} – Stand unklar: Skript einfach neu starten, es prüft zuerst") from None
    if st != 200:
        raise Abbruch("Bindung abgewiesen – " + fehlertext(st, d))
    ergebnis = {e.get("kennung"): e for e in d.get("ergebnis") or []}
    fehler = 0
    for p in offen:
        e = ergebnis.get(p["kennung"]) or {}
        if e.get("gebunden") is True and e.get("mandantId") == p["mandantId"]:
            aus(f"  gebunden: {p['wort']} -> {p['mandantId']}")
        else:
            fehler += 1
            aus(f"  NICHT gebunden: {p['wort']} ({kurz(e.get('grund') or 'ohne Angabe')})")
    if fehler:
        raise Abbruch(f"{fehler} Zugang/Zugänge nicht gebunden – Gründe oben, dann erneut starten")


def demo_pruefen(p, liste):
    """Öffnet den Demozugang wie ein Besucher, prüft den gezeigten Betrieb und meldet wieder ab."""
    eintrag = [x for x in liste if x.get("id") == p["id"] and x.get("bestand") == RAUM]
    if len(eintrag) != 1 or eintrag[0].get("betrieb") != p["stelle"]:
        return "nicht richtig in /api/demos"
    st, d = anfrage("POST", "/api/demo", {"id": p["id"]})
    if st != 200 or not d.get("token"):
        return "Demo öffnet nicht – " + fehlertext(st, d)
    kopf = {"authorization": "Bearer " + d["token"]}
    problem = None
    try:
        st, g = anfrage("GET", "/api/bestand", None, kopf)
        ms = ((g.get("bestand") or {}).get("mandanten")) or []
        i = g.get("betrieb")
        m = ms[0] if len(ms) == 1 else (ms[i] if isinstance(i, int) and 0 <= i < len(ms) else {})
        if st != 200:
            problem = "Bestand nicht lesbar – " + fehlertext(st, g)
        elif d.get("betrieb") != p["stelle"] or (m or {}).get("id") != p["mandantId"]:
            problem = f"zeigt {kurz((m or {}).get('id') or '-')} statt {p['mandantId']}"
    finally:
        st, _ = anfrage("POST", "/api/abmelden", {}, kopf)
        if st != 200:
            aus(f"  Hinweis: Abmelden {p['wort']} HTTP {st} (Demositzung läuft von selbst ab)")
    return problem


def kontrolle(plan):
    aus()
    aus("Kontrolle:")
    for versuch in (1, 2):
        st, d = anfrage("GET", "/api/demos")
        if st != 429 or versuch == 2:
            break
        time.sleep(min(float(d.get("wartet") or 60), 300) + 2)
    liste = d.get("demos") or []
    if st != 200 or not liste:
        raise Abbruch("/api/demos leer oder nicht abrufbar (Demoschalter aus?) – Kontrolle nicht möglich")
    fehler = 0
    for p in plan:
        problem = demo_pruefen(p, liste)
        fehler += 1 if problem else 0
        aus(f"  {'NEIN' if problem else 'JA  '} {p['wort']}: {problem or 'zeigt ' + p['mandantId']}")
    if fehler:
        raise Abbruch("Kontrolle nicht bestanden – Zeilen oben an den Koordinator melden")


def lauf():
    """Der ganze Ablauf; Rückgabe ist der Exit-Code. Nie ein Traceback (er könnte Werte zeigen)."""
    try:
        aus(f"Demobindung: {APP}, Raum {RAUM}")
        kopf = anmelden_verwaltung()
        plan = trockenlauf(kopf)
        binden(kopf, plan)
        kontrolle(plan)
        aus()
        aus("Fertig. Jede Demo zeigt ihren eigenen Betrieb.")
        return 0
    except Abbruch as e:
        aus()
        aus(f"ABBRUCH: {e}")
        return 1
    except (KeyboardInterrupt, EOFError):
        aus()
        aus("Unterbrochen. Skript neu starten – es prüft zuerst den Stand.")
        return 130
    except Exception as e:  # noqa: BLE001
        aus()
        aus(f"ABBRUCH: unerwarteter Fehler ({type(e).__name__})")
        return 1


def main():
    if len(sys.argv) > 1:
        aus("ABBRUCH: keine Argumente. Der Schlüssel wird verdeckt abgefragt.")
        sys.exit(1)
    if not APP.startswith("https://"):
        aus("ABBRUCH: Ziel muss mit https:// beginnen.")
        sys.exit(1)
    sys.exit(lauf())


if __name__ == "__main__":
    main()
