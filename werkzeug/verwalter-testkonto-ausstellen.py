#!/usr/bin/env python3
"""Benanntes, befristetes und widerrufbares Verwalterkonto für Testbetriebe ausstellen – ohne den neuen Schlüssel anzuzeigen.

Der bestehende Verwalterschlüssel (und, wenn eingerichtet, ein frischer Code der Authenticator-App) werden verdeckt abgefragt
(getpass): nicht in der Shell-Historie, nicht in der Prozessliste, nicht auf der Platte. Der NEUE Schlüssel wird nie
ausgegeben, sondern mit Rechten 0600 in eine Datei geschrieben (Vorgabe ~/.config/centric-geheim/verwalter-test). Er gilt
höchstens 90 Tage (Server-Obergrenze), ist einzeln widerrufbar (DELETE /einrichten/verwalter) und trägt den Namen im Protokoll.

Aufruf (lokal, WSL):  python3 -I werkzeug/verwalter-testkonto-ausstellen.py [--tage 14] [--name claude-testbetriebe]
Optional: CENTRIC_APP=https://app.centric-dienstplanung.de (Vorgabe), CENTRIC_TESTKONTO_DATEI=<Pfad>

Nur https:// ; Weiterleitungen werden nie verfolgt. Eine vorhandene Zieldatei wird nie überschrieben.
"""
import argparse
import getpass
import json
import os
import stat
import sys
import urllib.error
import urllib.request

APP = os.environ.get("CENTRIC_APP", "https://app.centric-dienstplanung.de").rstrip("/")
URL = APP + "/einrichten/verwalter"


class _KeineWeiterleitung(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_OEFFNER = urllib.request.build_opener(_KeineWeiterleitung)


def aufruf(schluessel, code, rumpf):
    req = urllib.request.Request(URL, data=json.dumps(rumpf).encode(), method="POST")
    req.add_header("authorization", "Bearer " + schluessel)
    req.add_header("origin", APP)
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


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--tage", type=int, default=14)
    p.add_argument("--name", default="claude-testbetriebe")
    a = p.parse_args()
    if not APP.startswith("https://"):
        print("ABBRUCH: CENTRIC_APP muss mit https:// beginnen.")
        sys.exit(1)
    ziel = os.path.expanduser(os.environ.get("CENTRIC_TESTKONTO_DATEI", "~/.config/centric-geheim/verwalter-test"))
    if os.path.exists(ziel):
        print(f"ABBRUCH: {ziel} existiert schon (wird nie überschrieben).")
        sys.exit(1)
    os.makedirs(os.path.dirname(ziel), mode=0o700, exist_ok=True)
    print(f"Testkonto „{a.name}“ ({a.tage} Tage) auf {APP} ausstellen.")
    alt = getpass.getpass("Bestehender Verwalterschlüssel (verdeckt): ").strip()
    if not alt:
        print("ABBRUCH: kein Schlüssel eingegeben.")
        sys.exit(1)
    code = getpass.getpass("Frischer Code der Authenticator-App (leer, falls kein Faktor eingerichtet): ").strip()
    st, d = aufruf(alt, code, {"neuerName": a.name, "tage": a.tage})
    del alt
    if st != 200 or not d.get("schluessel"):
        print(f"ABBRUCH: nicht ausgestellt (HTTP {st}: {d.get('fehler') or d.get('hinweis') or ''}).")
        sys.exit(1)
    fd = os.open(ziel, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(d["schluessel"] + "\n")
    os.chmod(ziel, stat.S_IRUSR | stat.S_IWUSR)
    print(f"Fertig. Kennung {d.get('kennung')}, gültig bis {d.get('laeuftAb')}. Schlüssel liegt in {ziel} (Rechte 600), wurde nicht angezeigt.")
    print("Widerruf jederzeit: Betreiberkonsole oder DELETE /einrichten/verwalter mit dieser Kennung.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nAbgebrochen.")
        sys.exit(130)
