#!/usr/bin/env python3
"""Betreiberzugänge erneuern – geführt, für das Telefon (Termius).

Aufruf auf dem VPS:  python3 ~/zugaenge-erneuern.py
Optional: CENTRIC_APP=https://app.centric-dienstplanung.de (Vorgabe)

Ablauf (jeder Schritt einzeln wiederaufnehmbar, Einstiegsfrage „Womit
beginnen?“):
  1 Faktor für den bisherigen Verwalterschlüssel (falls noch keiner)
  2 Neuen Verwalterschlüssel ausstellen
  3 Faktor für den neuen Verwalterschlüssel
  4 Alte Verwalterschlüssel sperren
  5 Neuen Betreibercode ausstellen
  6 Faktor für den neuen Betreibercode
  7 Alten Betreibercode sperren
  8 Kontrolle

Sicherheit:
- Nur https:// (sonst Abbruch, bevor etwas abgefragt wird); keine
  Weiterleitung wird verfolgt (der Schlüssel bleibt beim Ziel).
- Schlüssel und Codes verdeckt (getpass), nur im Speicher: nicht auf der
  Platte, nicht in der Prozessliste, nicht im Protokoll.
- Geheimnisse erscheinen genau einmal; nach „ja“ wird der Bildschirm
  geleert.
- Gesperrt wird nur, was nicht der eigene (neue) Zugang ist, und erst,
  wenn der neue Zugang seinen zweiten Faktor hat.
- W43: Neuer Schlüssel und neuer Code werden einmal aus dem
  Passwortmanager zurückgelesen (Probe), bevor etwas gesperrt wird.
  Raum des Betreibercodes ohne Eingabe (CENTRIC_BETREIBER_RAUM,
  Vorgabe demo-schau). Wiederaufnahme: verlorene
  Wiederherstellungscodes neu (Schritt 3/6); Schritt 7 geht weiter,
  wenn der alte Code schon gesperrt ist.
- In der Auslieferung verlangt /einrichten für jeden Aufruf außer
  /einrichten/zweifaktor einen eingerichteten Faktor – deshalb richtet
  Schritt 1 ihn für den bisherigen Schlüssel ein.
- W45 (Review): Bildschirm wird auch bei Strg-C/EOF geleert, wenn ein
  Geheimnis steht; Codes verdeckt. Netzfehler brechen sauber ab. Der
  eigene Zugang muss der zuletzt ausgestellte sein, sonst wird nichts
  gesperrt. Schritt 7 schickt den eingegebenen alten Code nie zum
  Sperren: gesperrt werden nur Betreibercodes im Betreiberraum (nach
  Kennung); der alte Code dient danach als Probe.
"""
import datetime
import getpass
import hashlib
import http.client
import json
import os
import re
import socket
import sys
import textwrap
import time
import urllib.error
import urllib.request

APP = os.environ.get("CENTRIC_APP", "https://app.centric-dienstplanung.de").rstrip("/")
# Raum des bisherigen Betreibercodes (geprüft 2026-12-03). Der neue Code entsteht im selben Raum; dort suchen
# Schritt 7 und die Kontrolle. Keine Eingabe am Telefon (W43: Enter führte vorher in einen neuen Raum „betreiber“).
RAUM = os.environ.get("CENTRIC_BETREIBER_RAUM", "demo-schau")
BREITE = 44
ZEITLIMIT = 30  # Sekunden je Anfrage

E_VA = "CENTRIC Verwalter alt"
E_VN = "CENTRIC Verwalter neu"
E_BN = "CENTRIC Betreiber neu"

SCHRITTE = [
    (1, "Faktor alter Verwalterschlüssel"),
    (2, "Neuer Verwalterschlüssel"),
    (3, "Faktor neuer Verwalterschlüssel"),
    (4, "Alte Verwalterschlüssel sperren"),
    (5, "Neuer Betreibercode"),
    (6, "Faktor neuer Betreibercode"),
    (7, "Alten Betreibercode sperren"),
    (8, "Kontrolle"),
]


class Abbruch(Exception):
    pass


class _KeineWeiterleitung(urllib.request.HTTPRedirectHandler):
    """Jede Weiterleitung wird als Antwort zurückgegeben, nie verfolgt."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_OEFFNER = urllib.request.build_opener(_KeineWeiterleitung)


# ------------------------------------------------------------ Ein-/Ausgabe
def aus(text=""):
    print(text, flush=True)


def absatz(text):
    for zeile in textwrap.wrap(text, BREITE) or [""]:
        aus(zeile)


def frage(text):
    return input(text).strip()


def verdeckt(text):
    return getpass.getpass(text).strip()


def leeren():
    """Bildschirm und Rücklauf leeren, soweit das Terminal es zulässt."""
    aus("\033[2J\033[3J\033[H")


def linie():
    aus("=" * BREITE)


def bestaetigen_ja(text):
    while frage(text + "\nGenau „ja“ eingeben: ") != "ja":
        pass


def code_holen(eintrag, zweck):
    """Ein Code aus der App (6 Ziffern) – je Aufruf ein NEUER Code. Notfalls ein Wiederherstellungscode.
    Verdeckt gelesen (W45): Ein Wiederherstellungscode gilt bis zur Benutzung und soll nicht auf dem Bildschirm stehen."""
    absatz(f"Code aus „{eintrag}“ für {zweck}.")
    absatz("Jeder Schritt braucht einen neuen Code; ggf. den Wechsel abwarten.")
    while True:
        c = re.sub(r"\s", "", verdeckt("Code (verdeckt): ")).upper()
        if re.fullmatch(r"\d{6}", c) or re.fullmatch(r"[A-Z0-9]{4}(-[A-Z0-9]{4}){3}", c):
            return c
        aus("Bitte 6 Ziffern.")


def geheimnis_zeigen(eintrag, geheimnis, otpauth):
    leeren()
    try:
        linie()
        absatz(f"Authenticator-App: NEUEN Eintrag „{eintrag}“ anlegen. Alte Einträge noch NICHT löschen.")
        aus("")
        aus("Geheimnis (manuell eingeben):")
        aus(geheimnis)
        aus("")
        aus("Oder diese Adresse kopieren:")
        aus(otpauth)
        linie()
        bestaetigen_ja("Eintrag in der App angelegt?")
    finally:
        # W45: auch bei Strg-C oder EOF, solange das Geheimnis auf dem Bildschirm steht.
        leeren()


def codes_zeigen(eintrag, codes):
    leeren()
    try:
        linie()
        absatz(f"Wiederherstellungscodes für „{eintrag}“. Sie erscheinen nur jetzt. Im Passwortmanager ablegen.")
        aus("")
        for c in codes or []:
            aus("  " + str(c))
        linie()
        bestaetigen_ja("Codes sicher abgelegt?")
    finally:
        leeren()


def schluessel_zeigen(titel, wert, zusatz=""):
    leeren()
    try:
        linie()
        absatz(titel)
        if zusatz:
            absatz(zusatz)
        aus("")
        aus(wert)
        aus("")
        absatz("Erscheint nur jetzt. Im Passwortmanager ablegen.")
        linie()
        bestaetigen_ja("Sicher abgelegt?")
    finally:
        leeren()


def ablage_probe(titel, wert, zusatz=""):
    """Der abgelegte Wert wird aus dem Passwortmanager zurückgelesen, bevor irgendetwas gesperrt wird (W43)."""
    for _ in range(3):
        w = verdeckt("Probe aus Passwortmanager (verdeckt): ")
        if norm(w) == norm(wert):
            absatz("Probe bestanden.")
            return
        absatz("Stimmt nicht mit dem neuen Wert überein. Er erscheint noch einmal.")
        schluessel_zeigen(titel, wert, zusatz)
    raise Abbruch("Probe dreimal ohne Erfolg – nichts gesperrt")


# ------------------------------------------------------------ Netz
def anfrage(methode, pfad, rumpf=None, kopf=None):
    """Wie _anfrage; bremst der Server (429, höchstens 15 Minuten), wartet das Skript sichtbar und fragt einmal neu.
    Ein mitgeschickter Code ist danach veraltet – mit_code fragt dann nach dem nächsten (W43: /einrichten zählt
    installationsweit 20 Aufrufe je 10 Minuten; ein Lauf braucht etwa 13, eine Wiederaufnahme mehr)."""
    st, d = _anfrage(methode, pfad, rumpf, kopf)
    w = (d or {}).get("wartet")
    if st == 429 and isinstance(w, (int, float)) and 0 < w <= 900:
        absatz(f"Der Server bremst. Bitte {int(w // 60) + 1} Minuten warten, nichts eingeben.")
        time.sleep(w + 2)
        absatz("Weiter.")
        st, d = _anfrage(methode, pfad, rumpf, kopf)
    return st, d


def _anfrage(methode, pfad, rumpf=None, kopf=None):
    """W45: Jeder Netz-, TLS- oder Zeitfehler und jede 2xx-Antwort ohne JSON-Objekt endet als Abbruch (mit
    Wiederaufnahmehinweis in main), nie als Traceback. Die Meldung nennt nur die Art des Fehlers, keine Werte."""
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
    except (socket.timeout, TimeoutError):
        raise Abbruch("Netz: keine Antwort (Zeitüberschreitung)") from None
    except urllib.error.URLError as e:
        zeit = isinstance(getattr(e, "reason", None), (socket.timeout, TimeoutError))
        raise Abbruch("Netz: keine Antwort (Zeitüberschreitung)" if zeit
                      else f"Netzfehler ({type(getattr(e, 'reason', e)).__name__})") from None
    except (OSError, http.client.HTTPException) as e:
        raise Abbruch(f"Netzfehler ({type(e).__name__})") from None
    try:
        d = json.loads(roh or b"{}")
    except ValueError:
        raise Abbruch(f"Antwort ohne JSON (HTTP {st}) – Netz/Proxy prüfen") from None
    if not isinstance(d, dict):
        raise Abbruch(f"Antwort ohne JSON-Objekt (HTTP {st})")
    return st, d


def verwaltung(methode, pfad, schluessel, rumpf=None, code=None, nachweis=None):
    kopf = {"authorization": "Bearer " + schluessel}
    if code:
        kopf["x-centric-zweifaktor"] = code
    if nachweis:
        kopf["x-centric-zweifaktor-nachweis"] = nachweis
    return anfrage(methode, pfad, rumpf, kopf)


def anmelden(rumpf):
    return anfrage("POST", "/api/anmelden", rumpf)


def fehlertext(st, d):
    f = (d or {}).get("fehler") or (d or {}).get("hinweis") or ""
    return f"HTTP {st}" + (f": {f}" if f else "")


def mit_code(eintrag, zweck, aufruf):
    """aufruf(code) -> (status, daten). Bei falschem/verbrauchtem Code neu fragen (höchstens 4 Versuche)."""
    for _ in range(4):
        st, d = aufruf(code_holen(eintrag, zweck))
        if st == 401 and (d or {}).get("zweifaktor") in ("falsch", "erforderlich"):
            absatz("Code nicht angenommen (falsch oder schon benutzt). Nächsten Code abwarten.")
            continue
        return st, d
    raise Abbruch("zu viele falsche Codes")


# ------------------------------------------------------------ Zustand
Z = {}


def schluessel(feld, text):
    if not Z.get(feld):
        w = verdeckt(text)
        if not w:
            raise Abbruch("nichts eingegeben")
        Z[feld] = w
    return Z[feld]


def eigene_kennung(s):
    return hashlib.sha256(s.encode()).hexdigest()[:8]


def zuletzt_ausgestellt(eintraege):
    """Der zuletzt angelegte Eintrag (nach Anlagezeit, gesperrte eingeschlossen), sonst None.
    W45 (L3): Der neue Zugang aus Schritt 2 bzw. 5 ist immer der jüngste. Ein eigener Zugang, der es nicht ist, war eine
    vertauschte Eingabe (alter statt neuer) – dann wird nichts gesperrt. Kein Geheimnis auf der Platte nötig.
    Einträge ohne Anlagezeit stammen aus der Zeit vor dem Feld und gelten als älter."""
    mit = [e for e in eintraege if e.get("angelegt")]
    return max(mit, key=lambda e: str(e.get("angelegt"))) if mit else None


def nicht_der_neue(art, n):
    zeile = f"{n.get('kennung')} {str(n.get('angelegt'))[:10]} {str(n.get('name'))[:20]}" if n else "?"
    absatz(f"Zuletzt ausgestellt ist: {zeile}")
    return Abbruch(f"eingegebener {art} ist nicht der zuletzt ausgestellte – nichts gesperrt. "
                   f"Mit dem neuesten wiederholen (fehlt er: Schritt {2 if 'Schl' in art else 5} neu)")


def nachweis_neu():
    """Nachweis für den neuen Verwalterschlüssel (15 Minuten gültig, nicht für Anlegen/Sperren von Verwaltern)."""
    vn = schluessel("vn", "Neuer Verwalterschlüssel (verdeckt): ")
    if Z.get("nw") and time.monotonic() - Z["nw_zeit"] < 12 * 60:
        return Z["nw"]
    st, d = mit_code(E_VN, "die Anmeldung", lambda c: verwaltung(
        "POST", "/einrichten/zweifaktor", vn, {"aktion": "nachweis"}, code=c))
    if st != 200 or not d.get("nachweis"):
        raise Abbruch("Nachweis nicht erhalten – " + fehlertext(st, d))
    Z["nw"], Z["nw_zeit"] = d["nachweis"], time.monotonic()
    return Z["nw"]


def codes_abgelegt(eintrag):
    """Wiederaufnahme nach einem Abbruch: Sind die Wiederherstellungscodes schon im Passwortmanager?"""
    absatz(f"Sind die Wiederherstellungscodes für „{eintrag}“ schon im Passwortmanager?")
    return frage("Wiederherstellungscodes abgelegt? ja/nein: ") == "ja"


def faktor_verwalter(key, eintrag, codes_anzeigen):
    # Direkt „beginnen“ (ein Aufruf weniger als Stand + Beginnen): Ist der Faktor schon aktiv, antwortet der Server
    # ohne Code 401 „erforderlich“ und ändert nichts.
    st, d = verwaltung("POST", "/einrichten/zweifaktor", key, {"aktion": "beginnen"})
    if st == 401 and d.get("zweifaktor") == "erforderlich":
        absatz(f"„{eintrag}“: Faktor ist schon eingerichtet.")
        if codes_anzeigen and not codes_abgelegt(eintrag):
            st, d = mit_code(eintrag, "neue Wiederherstellungscodes", lambda c: verwaltung(
                "POST", "/einrichten/zweifaktor", key, {"aktion": "wiederherstellung-neu"}, code=c))
            if st != 200:
                raise Abbruch("keine neuen Codes – " + fehlertext(st, d))
            codes_zeigen(eintrag, d.get("wiederherstellung"))
        return
    if st == 401:
        raise Abbruch("Schlüssel nicht angenommen – " + fehlertext(st, d))
    if st != 200 or not d.get("geheimnis"):
        raise Abbruch("Einrichtung nicht begonnen – " + fehlertext(st, d))
    geheimnis_zeigen(eintrag, d["geheimnis"], d.get("otpauth", ""))
    st, d = mit_code(eintrag, "die Bestätigung", lambda c: verwaltung(
        "POST", "/einrichten/zweifaktor", key, {"aktion": "bestaetigen", "zweifaktor": c}))
    if st != 200:
        raise Abbruch("Bestätigung fehlgeschlagen – " + fehlertext(st, d))
    absatz(f"„{eintrag}“: Faktor eingerichtet.")
    if codes_anzeigen:
        codes_zeigen(eintrag, d.get("wiederherstellung"))


# ------------------------------------------------------------ Schritte
def schritt1():
    va = schluessel("va", "Bisheriger Verwalterschlüssel (verdeckt): ")
    faktor_verwalter(va, E_VA, codes_anzeigen=False)


def schritt2():
    va = schluessel("va", "Bisheriger Verwalterschlüssel (verdeckt): ")
    name = "Verwalter " + datetime.date.today().isoformat()
    st, d = mit_code(E_VA, "das Ausstellen", lambda c: verwaltung(
        "POST", "/einrichten/verwalter", va, {"neuerName": name, "tage": 365}, code=c))
    if st == 403 and d.get("zweifaktor") == "einrichten":
        raise Abbruch("bisheriger Schlüssel hat noch keinen Faktor – erst Schritt 1")
    if st != 200 or not d.get("schluessel"):
        raise Abbruch("kein neuer Schlüssel – " + fehlertext(st, d))
    Z["vn"] = d["schluessel"]
    titel, zusatz = f"NEUER VERWALTERSCHLÜSSEL „{name}“", f"Gültig bis {(d.get('laeuftAb') or 'unbefristet')[:10]}."
    schluessel_zeigen(titel, d["schluessel"], zusatz)
    ablage_probe(titel, d["schluessel"], zusatz)


def schritt3():
    vn = schluessel("vn", "Neuer Verwalterschlüssel (verdeckt): ")
    faktor_verwalter(vn, E_VN, codes_anzeigen=True)


def verwalter_liste():
    vn = schluessel("vn", "Neuer Verwalterschlüssel (verdeckt): ")
    st, d = verwaltung("GET", "/einrichten/verwalter", vn, nachweis=nachweis_neu())
    if st != 200:
        raise Abbruch("Liste nicht abrufbar – " + fehlertext(st, d))
    return d.get("verwalter", [])


def schritt4():
    vn = schluessel("vn", "Neuer Verwalterschlüssel (verdeckt): ")
    eigen = eigene_kennung(vn)
    liste = verwalter_liste()
    ich = [v for v in liste if v.get("kennung") == eigen]
    if not ich or ich[0].get("gesperrt") or not ich[0].get("zweifaktor"):
        raise Abbruch("neuer Schlüssel ohne Faktor oder nicht aktiv – nichts gesperrt")
    n = zuletzt_ausgestellt(liste)
    if not n or n.get("kennung") != eigen:
        raise nicht_der_neue("Schlüssel", n)
    alte = [v for v in liste if v.get("kennung") != eigen and not v.get("gesperrt") and not v.get("abgelaufen")]
    if not alte:
        absatz("Keine weiteren aktiven Verwalterschlüssel.")
        return
    absatz("Noch aktiv (werden gesperrt):")
    for v in alte:
        aus(f"  {v.get('kennung')} {str(v.get('name'))[:30]}")
    if frage("Alle sperren? Genau „sperren“ eingeben: ") != "sperren":
        raise Abbruch("nicht gesperrt – Schritt 4 später wiederholen")
    for v in alte:
        if v.get("kennung") == eigen:
            continue
        st, d = mit_code(E_VN, f"das Sperren von {v.get('kennung')}", lambda c, v=v: verwaltung(
            "DELETE", "/einrichten/verwalter", vn, {"kennung": v.get("kennung")}, code=c))
        if st != 200:
            raise Abbruch(f"Sperren von {v.get('kennung')} fehlgeschlagen – " + fehlertext(st, d))
        aus(f"  gesperrt: {v.get('kennung')}")


def raum_fragen():
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{2,79}", RAUM, re.I):
        raise Abbruch("ungültiger Raumname in CENTRIC_BETREIBER_RAUM")
    return RAUM


def schritt5():
    vn = schluessel("vn", "Neuer Verwalterschlüssel (verdeckt): ")
    raum = raum_fragen()
    absatz(f"Raum: {raum}")
    name = "Betreiber " + datetime.date.today().isoformat()
    st, d = verwaltung("POST", "/einrichten", vn, {"name": name, "bestand": raum, "rolle": "betreiber"},
                       nachweis=nachweis_neu())
    if st != 200 or not d.get("zugangscode"):
        raise Abbruch("kein Betreibercode – " + fehlertext(st, d))
    Z["bn"] = d["zugangscode"]
    titel = f"NEUER BETREIBERCODE „{name}“"
    schluessel_zeigen(titel, d["zugangscode"])
    ablage_probe(titel, d["zugangscode"])


def schritt6():
    bn = schluessel("bn", "Neuer Betreibercode (verdeckt): ")
    st, d = anmelden({"zugangscode": bn, "zweifaktorAktion": "stand"})
    if st != 200:
        raise Abbruch("Code nicht angenommen – " + fehlertext(st, d))
    if d.get("aktiv"):
        absatz(f"„{E_BN}“: Faktor ist schon eingerichtet.")
        if not codes_abgelegt(E_BN):
            st, d = mit_code(E_BN, "neue Wiederherstellungscodes", lambda c: anmelden(
                {"zugangscode": bn, "zweifaktorAktion": "wiederherstellung-neu", "zweifaktor": c}))
            if st != 200:
                raise Abbruch("keine neuen Codes – " + fehlertext(st, d))
            codes_zeigen(E_BN, d.get("wiederherstellung"))
        return
    if d.get("ausstehend"):
        absatz("Einrichtung wurde schon begonnen (Abbruch?).")
        if frage("Eintrag in der App schon angelegt? ja/nein: ") != "ja":
            raise Abbruch("15 Minuten nach dem Beginn Schritt 6 neu starten")
    else:
        st, d = anmelden({"zugangscode": bn, "zweifaktorAktion": "beginnen"})
        if st != 200 or not d.get("geheimnis"):
            raise Abbruch("Einrichtung nicht begonnen – " + fehlertext(st, d))
        geheimnis_zeigen(E_BN, d["geheimnis"], d.get("otpauth", ""))
    st, d = mit_code(E_BN, "die Bestätigung", lambda c: anmelden(
        {"zugangscode": bn, "zweifaktorAktion": "bestaetigen", "zweifaktor": c}))
    if st != 200:
        raise Abbruch("Bestätigung fehlgeschlagen – " + fehlertext(st, d))
    absatz(f"„{E_BN}“: Faktor eingerichtet.")
    codes_zeigen(E_BN, d.get("wiederherstellung"))


def norm(c):
    return re.sub(r"[\s-]", "", c).upper()


def schritt7():
    bn = schluessel("bn", "Neuer Betreibercode (verdeckt): ")
    st, d = mit_code(E_BN, "die Anmeldung", lambda c: anmelden({"zugangscode": bn, "zweifaktor": c}))
    if st != 200 or not d.get("token"):
        raise Abbruch("Anmeldung mit dem neuen Code fehlgeschlagen – " + fehlertext(st, d))
    token = d["token"]
    try:
        raum = raum_fragen()
        zugaenge = raum_zugaenge(token, raum)
        # L3: Der angemeldete Code muss der zuletzt ausgestellte Betreibercode des Raums sein.
        ich = [z for z in zugaenge if z.get("eigen")]
        n = zuletzt_ausgestellt([z for z in zugaenge if z.get("rolle") == "betreiber" and not z.get("demo")])
        if len(ich) != 1 or not n or n.get("kennung") != ich[0].get("kennung"):
            raise nicht_der_neue("Betreibercode", n)
        alt = verdeckt("Bisheriger Betreibercode (verdeckt): ")
        if not alt:
            raise Abbruch("nichts eingegeben")
        if norm(alt) == norm(bn):
            raise Abbruch("das ist der NEUE Code – wird nicht gesperrt")
        # L4: Rolle und Raum eines Codes lassen sich ohne Serveränderung nicht lesen (die Übersicht kennt nur gekürzte
        # Prüfsummen mit Pfeffer). Deshalb geht der eingegebene Code NIE an /api/zugang-sperren (dort sperrt ein
        # Betreiber jeden Code in jedem Raum). Gesperrt werden nach Kennung nur aktive Betreibercodes im Betreiberraum
        # (ohne Demozugänge, nie der eigene); der eingegebene Code dient vorher und nachher als Probe („stand“ legt
        # keine Sitzung an).
        st, d = anmelden({"zugangscode": alt, "zweifaktorAktion": "stand"})
        if st == 400:
            raise Abbruch("das ist kein Betreibercode – nichts gesperrt")
        aktiv_vorher = st == 200 or code_aktiv(st, d)
        if not aktiv_vorher and st != 403:
            # 401 ohne Faktorhinweis: unbekannter Code. Nichts gesperrt, nichts verändert.
            raise Abbruch("kein Zugang mit diesem Code gefunden (Tippfehler?)")
        kandidaten = [z for z in zugaenge if ist_betreibercode(z) and not z.get("eigen")]
        if aktiv_vorher and not kandidaten:
            raise Abbruch(f"alter Code ist kein Betreibercode in „{raum}“ – nichts gesperrt")
        betreiber_sperren(token, raum, alt, kandidaten, aktiv_vorher)
    finally:
        try:
            anfrage("POST", "/api/abmelden", {}, {"authorization": "Bearer " + token})
        except Abbruch:
            pass  # Sitzung endet ohnehin nach kurzer Zeit


def raum_zugaenge(token, raum):
    st, d = anfrage("GET", "/api/zugaenge-uebersicht?bestand=" + raum, None, {"authorization": "Bearer " + token})
    if st != 200:
        raise Abbruch("Übersicht nicht abrufbar – " + fehlertext(st, d))
    return d.get("zugaenge", [])


def code_aktiv(st, d):
    """Meldet sich der Code noch an? Auch 401/403 mit Faktorhinweis heißt: Code gilt, nur der zweite Faktor fehlt."""
    return st == 200 or bool((d or {}).get("token")) or (d or {}).get("zweifaktor") in ("erforderlich", "einrichten", "falsch")


def ist_betreibercode(z):
    """Aktiver Betreibercode – kein Demozugang (der Raum kann ein Demoraum wie demo-schau sein, dessen Demozugänge
    bleiben unberührt, auch einer mit der Rolle betreiber)."""
    return z.get("rolle") == "betreiber" and not z.get("demo") and not z.get("gesperrt")


def betreiber_sperren(token, raum, alt, kandidaten, aktiv_vorher):
    """Alle aktiven Betreibercodes im Raum außer dem eigenen (der alte, dazu etwa ein bei einem Abbruch verlorener
    neuer) – nach Kennung, nie per eingegebenem Code. Danach muss der alte Code abgewiesen werden (403)."""
    if kandidaten:
        absatz(f"Aktive Betreibercodes in „{raum}“ (werden gesperrt):")
        for z in kandidaten:
            aus(f"  {z.get('kennung')} {str(z.get('angelegt'))[:10]} {str(z.get('name'))[:20]}")
        if frage("Sperren? Genau „sperren“ eingeben: ") != "sperren":
            if aktiv_vorher:
                raise Abbruch("nicht gesperrt – Schritt 7 später wiederholen")
            absatz("Nicht gesperrt. Die Kontrolle meldet sie.")
            kandidaten = []
    for z in kandidaten:
        st, r = anfrage("POST", "/api/zugang-sperren", {"kennung": z.get("kennung")},
                        {"authorization": "Bearer " + token})
        if st != 200:
            raise Abbruch(f"Sperren von {z.get('kennung')} fehlgeschlagen – " + fehlertext(st, r))
        aus(f"  gesperrt: {z.get('kennung')}")
    st, d = anmelden({"zugangscode": alt, "zweifaktorAktion": "stand"})
    if st != 403 or code_aktiv(st, d):
        raise Abbruch(f"alter Code gilt noch – er ist kein Betreibercode in „{raum}“")
    absatz("Alter Betreibercode gesperrt." if aktiv_vorher else "Alter Betreibercode war schon gesperrt.")


def schritt8():
    vn = schluessel("vn", "Neuer Verwalterschlüssel (verdeckt): ")
    bn = schluessel("bn", "Neuer Betreibercode (verdeckt): ")
    eigen = eigene_kennung(vn)
    liste = verwalter_liste()
    aktiv = [v for v in liste if not v.get("gesperrt") and not v.get("abgelaufen")]
    # L3: JA nur, wenn der verbleibende Schlüssel der eigene UND der zuletzt ausgestellte ist.
    nv = zuletzt_ausgestellt(liste)
    ok_v = (len(aktiv) == 1 and aktiv[0].get("kennung") == eigen and bool(aktiv[0].get("zweifaktor"))
            and bool(nv) and nv.get("kennung") == eigen)
    raum = raum_fragen()
    st, d = verwaltung("GET", "/einrichten/uebersicht?bestand=" + raum, vn, nachweis=nachweis_neu())
    if st != 200:
        raise Abbruch("Übersicht nicht abrufbar – " + fehlertext(st, d))
    betr = [z for z in d.get("zugaenge", []) if ist_betreibercode(z)]
    nb = zuletzt_ausgestellt([z for z in d.get("zugaenge", []) if z.get("rolle") == "betreiber" and not z.get("demo")])
    st, s = anmelden({"zugangscode": bn, "zweifaktorAktion": "stand"})
    # L3: der verbleibende Betreibercode muss der zuletzt ausgestellte sein (sonst blieb der alte stehen).
    ok_b = (len(betr) == 1 and st == 200 and bool(s.get("aktiv"))
            and bool(nb) and nb.get("kennung") == betr[0].get("kennung"))
    # Ursprungsschlüssel (CENTRIC_ADMIN in der .env): nur ja/nein, nie ein Wert. Entfernen kann ihn nur der
    # Koordinator (Container neu erzeugen) – daher kein NEIN der Kontrolle, sondern ein offener Punkt.
    st, u = verwaltung("GET", "/einrichten/umgebung", vn, nachweis=nachweis_neu())
    urs = (u or {}).get("umgebung", {}).get("ursprungsschluessel") if st == 200 else None
    bis = (aktiv[0].get("laeuftAb") or "unbefristet")[:10] if aktiv else "?"
    linie()
    absatz(("JA  " if ok_v else "NEIN") + f" Verwalter: {len(aktiv)} aktiv, mit Faktor")
    absatz(("JA  " if ok_b else "NEIN") + f" Betreiber ({raum}): {len(betr)} aktiv")
    absatz({False: "JA   Ursprungsschlüssel nicht gesetzt", True: "OFFEN Ursprungsschlüssel gesetzt"}
           .get(urs, "?    Ursprungsschlüssel unbekannt"))
    absatz(f"Verwalterschlüssel gültig bis {bis}")
    linie()
    if not (ok_v and ok_b):
        raise Abbruch("Kontrolle nicht bestanden")
    absatz("Fertig. Jetzt die alten Einträge in der Authenticator-App löschen (siehe Anleitung).")


AUSFUEHREN = {1: schritt1, 2: schritt2, 3: schritt3, 4: schritt4, 5: schritt5, 6: schritt6, 7: schritt7, 8: schritt8}


def ablauf(start=None):
    absatz(f"Zugänge erneuern: {APP}")
    aus("")
    for n, t in SCHRITTE:
        aus(f" {n} {t}")
    if start is None:
        w = frage("Womit beginnen? [1]: ") or "1"
        if not re.fullmatch(r"[1-8]", w):
            raise Abbruch("bitte 1 bis 8")
        start = int(w)
    for n, t in SCHRITTE:
        if n < start:
            continue
        Z["schritt"] = n
        if n != start:
            leeren()
        linie()
        aus(f"Schritt {n}: {t}")
        linie()
        AUSFUEHREN[n]()
    Z.clear()


def main():
    if not APP.startswith("https://"):
        aus("ABBRUCH: CENTRIC_APP muss mit https:// beginnen.")
        sys.exit(1)
    try:
        ablauf()
    except Abbruch as e:
        aus("")
        absatz(f"ABBRUCH in Schritt {Z.get('schritt', '?')}: {e}")
        absatz(f"Später mit Schritt {Z.get('schritt', 1)} weitermachen.")
        Z.clear()
        sys.exit(1)
    except (KeyboardInterrupt, EOFError):
        aus("")
        absatz(f"Unterbrochen. Später mit Schritt {Z.get('schritt', 1)} weitermachen.")
        Z.clear()
        sys.exit(130)


if __name__ == "__main__":
    main()
