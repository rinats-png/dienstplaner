#!/usr/bin/env python3
"""Verwalterschlüssel (Betreibercode) erneuern: neuen Schlüssel ausstellen, alte sperren.

ABGELÖST durch zugaenge-erneuern.py: In der Auslieferung (NODE_ENV=production) verlangt /einrichten
für jeden Aufruf außer /einrichten/zweifaktor einen eingerichteten Faktor – dieses Skript scheitert
dann beim ersten POST, wenn der Schlüssel noch keinen hat. Anleitung: docs/BETREIBER-ZUGAENGE-ERNEUERN.md

Aufruf auf dem VPS (interaktiv):  python3 ~/verwalter-erneuern.py
Optional: CENTRIC_APP=https://app.centric-dienstplanung.de (Vorgabe)

- Schlüssel werden verdeckt abgefragt (getpass) und nur im Speicher gehalten: nicht in der
  Prozessliste, nicht auf der Platte, nicht im Protokoll.
- Ist der zweite Faktor eingerichtet, verlangt jeder Aufruf einen frischen Code aus der App
  (je ein neuer 30-Sekunden-Schritt). Ohne eingerichteten Faktor bleibt die Eingabe leer.
- Der neue Schlüssel erscheint genau einmal. Erst nach ausdrücklicher Bestätigung, dass er
  sicher abgelegt ist, werden die alten Schlüssel gesperrt – mit dem NEUEN Schlüssel.
- Der eigene (neue) Schlüssel wird nie gesperrt; bei Fehlern bricht das Skript ab, ohne
  weitere Schlüssel zu sperren.
- W6d: nur https:// (sonst Abbruch, bevor ein Schlüssel abgefragt wird), und keine
  Weiterleitung wird verfolgt – urllib nähme den Authorization-Kopf sonst zu jedem Ziel mit.
"""
import datetime
import getpass
import json
import os
import sys
import urllib.error
import urllib.request

APP = os.environ.get("CENTRIC_APP", "https://app.centric-dienstplanung.de").rstrip("/")
URL = APP + "/einrichten/verwalter"


class _KeineWeiterleitung(urllib.request.HTTPRedirectHandler):
    """Jede Weiterleitung wird als Antwort zurückgegeben, nie verfolgt (der Schlüssel bleibt beim Ziel)."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_OEFFNER = urllib.request.build_opener(_KeineWeiterleitung)


def aufruf(methode, schluessel, code, rumpf=None):
    daten = json.dumps(rumpf).encode() if rumpf is not None else None
    req = urllib.request.Request(URL, data=daten, method=methode)
    req.add_header("authorization", "Bearer " + schluessel)
    req.add_header("origin", APP)
    if daten is not None:
        req.add_header("content-type", "application/json")
    if code:
        req.add_header("x-centric-zweifaktor", code)
    try:
        with _OEFFNER.open(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"{}")
        except ValueError:
            return e.code, {}


def code_abfragen(zweck):
    return input(f"Frischer Code aus der App für {zweck} (leer, falls kein Faktor eingerichtet): ").strip()


def abbruch(text, status=None, antwort=None):
    fehler = (antwort or {}).get("fehler") or (antwort or {}).get("hinweis") or ""
    print(f"\nABBRUCH: {text}" + (f" (HTTP {status}: {fehler})" if status else ""))
    sys.exit(1)


def main():
    if not APP.startswith("https://"):
        abbruch(f"CENTRIC_APP muss mit https:// beginnen (ist: {APP!r}) – der Schlüssel geht nie unverschlüsselt hinaus")
    print(f"Verwalterschlüssel erneuern für {APP}\n")
    alt = getpass.getpass("Bisheriger Verwalterschlüssel (Betreibercode, verdeckt): ").strip()
    if not alt:
        abbruch("kein Schlüssel eingegeben")

    name = "Betreiber " + datetime.date.today().isoformat()
    st, a = aufruf("POST", alt, code_abfragen("das Ausstellen"), {"neuerName": name, "tage": 365})
    if st != 200 or not a.get("schluessel"):
        abbruch("neuer Schlüssel wurde nicht ausgestellt", st, a)
    neu, neu_kennung = a["schluessel"], a.get("kennung")
    del alt

    print("\n" + "=" * 72)
    print(f"NEUER VERWALTERSCHLÜSSEL „{name}“ (gültig bis {a.get('laeuftAb') or 'unbefristet'}):\n")
    print("   " + neu)
    print("\nEr erscheint nur dieses eine Mal. Jetzt sicher ablegen (Passwortmanager).")
    print("=" * 72)
    while input("\nSicher abgelegt? Zum Fortfahren genau „ja“ eingeben: ").strip() != "ja":
        pass
    # Bildschirm von dem Schlüssel befreien, soweit das Terminal es zulässt
    print("\033[2J\033[H", end="")

    st, l = aufruf("GET", neu, code_abfragen("die Liste"))
    if st != 200:
        abbruch("Liste mit dem neuen Schlüssel nicht abrufbar – alte Schlüssel bleiben unverändert", st, l)
    alte = [v for v in l.get("verwalter", []) if not v.get("gesperrt") and v.get("kennung") != neu_kennung]
    if not alte:
        print("Keine weiteren aktiven Schlüssel. Fertig.")
        return
    print("\nNoch aktive alte Schlüssel:")
    for v in alte:
        print(f"  {v.get('kennung')}  {v.get('name')}  (angelegt {v.get('angelegt')})")
    if input("\nAlle diese sperren? Genau „sperren“ eingeben: ").strip() != "sperren":
        print("Nicht gesperrt. Der neue Schlüssel gilt, die alten ebenfalls.")
        return
    for v in alte:
        st, d = aufruf("DELETE", neu, code_abfragen(f"das Sperren von {v.get('name')}"), {"kennung": v.get("kennung")})
        if st != 200:
            abbruch(f"Sperren von {v.get('kennung')} fehlgeschlagen; weitere werden nicht angefasst", st, d)
        print(f"  gesperrt: {v.get('kennung')} {v.get('name')}")

    st, l = aufruf("GET", neu, code_abfragen("die Kontrolle"))
    if st == 200:
        aktiv = [v for v in l.get("verwalter", []) if not v.get("gesperrt")]
        print(f"\nKontrolle: {len(aktiv)} aktiver Schlüssel: " + ", ".join(v.get("name", "?") for v in aktiv))
    del neu
    print("Fertig. Ab jetzt nur noch den neuen Schlüssel als Betreibercode verwenden.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nAbgebrochen.")
        sys.exit(130)
