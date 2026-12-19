#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
MAILPROBE FUNKTIONEN — Mailbestätigung und Benachrichtigung Ende zu Ende (W5, 2026-12-03)

Für einen ISOLIERTEN Probecontainer (frische Daten), nicht für die Produktion. Erwartete Schalter im Probecontainer:
  CENTRIC_PUBLIC_REGISTRATION=true, CENTRIC_MAILBESTAETIGUNG=angebot,
  CENTRIC_TESTRAUM_MAIL=ja  (der selbst angelegte Testbetrieb ist ein Testraum; ohne Freigabe geht aus ihm keine
                             Mail hinaus — die Probe meldet dann „NEIN … grund testraum“),
  SMTP wie in der Produktion (CENTRIC_MAIL_WEG=smtp, CENTRIC_SMTP_*).

Ablauf (nur über die HTTP-Schnittstelle, Origin = Basisadresse):
  1. Registrierung mit info@centric-dienstplanung.de (IONOS lehnt Plus-Adressen ab)
  2. Bestätigungslink aus dem Postfach (IMAP) → Adresse bestätigen → Passwort setzen (zufällig, nur im Speicher)
  3. Konto-Anmeldung → Testbetrieb anlegen (unter Rollenpflicht: zweiter Faktor am Konto, TOTP im Skript)
     → Betrieb öffnen
  4. Kontaktadresse der Leitungsperson setzen und eine Mitteilung „Antrag entschieden“ an sie anlegen (PUT /api/bestand)
  5. Mailbestätigung anfordern → Code aus dem Postfach → einlösen → Stand „bestätigt“
  6. Benachrichtigung anstoßen (/zustellung/senden) → Mail im Postfach
  7. Keine Personendaten (Vor-/Nachname) und kein Code/Token in fremden Mails

Ausgabe: nur Zeilen „JA …“ / „NEIN …“ und am Ende „GESAMT JA|NEIN“ (Exit 0|1). Nie Passwort, Token, Code, Geheimnis.
Das IMAP-Passwort wird NUR zur Laufzeit aus der .env gelesen (CENTRIC_SMTP_PASSWORT), nie ausgegeben.

Schutz vor der Produktion (Review W14 M-1, 2026-12-03) — „nur localhost“ reicht nicht, die Produktion ist auf dem VPS
auch unter 127.0.0.1 erreichbar:
  - Der Probecontainer muss CENTRIC_PROBECONTAINER=ja gesetzt haben; der Server meldet das in /gesund
    ("probecontainer": true). Ohne diese Meldung bricht die Probe ab, bevor sie irgendetwas anlegt.
  - Der bekannte Produktionsport (3000) und Adressen ohne Port werden verweigert.
  - Es gibt keine Vorgabe für --env; die Produktions-.env (/opt/apps/centric-dienstplanung/.env) wird verweigert.
    Für IMAP eine eigene .env des Probecontainers angeben (nur CENTRIC_SMTP_BENUTZER/CENTRIC_SMTP_PASSWORT nötig).
  Hinweis (L-1): Die Probe meldet sich mit dem Passwort des Postfachs info@ am IMAP-Server an — dasselbe Passwort, mit
  dem die Produktion Mail versendet (BETRIEBSHANDBUCH, Abschnitt Mailprobe).

Aufruf auf dem VPS:
  python3 werkzeug/mailprobe-funktionen.py --basis http://127.0.0.1:3999 --env /pfad/zur/probe.env
Lokaler Trockenlauf (keine echte Mail; Mails liegen als .eml in einem Verzeichnis, z. B. von einem lokalen
SMTP-Empfänger):
  python3 werkzeug/mailprobe-funktionen.py --basis http://127.0.0.1:PORT --postfach /pfad/zum/verzeichnis

Nur Standardbibliothek (Python >= 3.8). Den Probecontainer je Lauf frisch anlegen: Ein zweiter Lauf gegen denselben
Datenbestand findet das Konto schon vor (gleichförmige Antwort, keine neue Bestätigungsmail).
"""
import argparse
import base64
import email
import email.policy
import hashlib
import hmac
import imaplib
import json
import os
import re
import secrets
import ssl
import struct
import sys
import time
import urllib.error
import urllib.request

EMPFAENGER = "info@centric-dienstplanung.de"
IMAP_HOST = "imap.ionos.de"
IMAP_PORT = 993
COOKIE = "__Host-centric_konto"

ergebnisse = []


def zeile(ok, text):
    """Eine JA/NEIN-Zeile. text darf nie Geheimnisse enthalten (nur feste Texte, Statuscodes, Fehlerkennungen)."""
    ergebnisse.append(bool(ok))
    print(("JA   " if ok else "NEIN ") + text, flush=True)
    return bool(ok)


def kurz(r):
    """Status und Fehlerkennung einer Antwort — ohne Rumpfinhalte, die Token tragen könnten."""
    d = r.get("d") or {}
    teile = ["HTTP %s" % r.get("status")]
    for k in ("fehler", "grund", "code"):
        v = d.get(k)
        if isinstance(v, str) and re.fullmatch(r"[A-Za-z0-9 _.,:;!?()\-äöüÄÖÜß„“]{1,120}", v) and k != "code":
            teile.append("%s=%s" % (k, v))
        elif k == "code" and isinstance(v, str) and re.fullmatch(r"[A-Z_]{2,40}", v):
            teile.append("code=%s" % v)
    return ", ".join(teile)


# ----------------------------------------------------------------- HTTP

class Klient:
    def __init__(self, basis):
        self.basis = basis.rstrip("/")
        self.keks = None
        self.token = None

    def rufe(self, pfad, methode="POST", rumpf=None, mit_token=False):
        kopf = {"origin": self.basis, "accept": "application/json", "user-agent": "centric-mailprobe"}
        daten = None
        if methode != "GET":
            kopf["content-type"] = "application/json"
            daten = json.dumps(rumpf or {}).encode("utf-8")
        if self.keks:
            kopf["cookie"] = "%s=%s" % (COOKIE, self.keks)
        if mit_token and self.token:
            kopf["authorization"] = "Bearer " + self.token
        anf = urllib.request.Request(self.basis + pfad, data=daten, method=methode, headers=kopf)
        try:
            antwort = urllib.request.urlopen(anf, timeout=30)
            status, roh, kopfzeilen = antwort.status, antwort.read(), antwort.headers
        except urllib.error.HTTPError as e:
            status, roh, kopfzeilen = e.code, e.read(), e.headers
        except Exception as e:  # Netz: nur die Art, keine Inhalte
            return {"status": 0, "d": {"fehler": type(e).__name__}}
        for sc in kopfzeilen.get_all("set-cookie") or []:
            m = re.match(r"\s*%s=([^;]*)" % re.escape(COOKIE), sc)
            if m:
                self.keks = m.group(1) or None
        try:
            d = json.loads(roh.decode("utf-8")) if roh else {}
        except ValueError:
            d = {}
        return {"status": status, "d": d if isinstance(d, dict) else {}}


# ----------------------------------------------------------------- TOTP

def totp(geheimnis_b32, versatz=0):
    s = geheimnis_b32.strip().replace(" ", "").upper()
    s += "=" * (-len(s) % 8)
    schluessel = base64.b32decode(s)
    zaehler = int(time.time() // 30) + versatz
    h = hmac.new(schluessel, struct.pack(">Q", zaehler), hashlib.sha1).digest()
    o = h[-1] & 0x0F
    return "%06d" % ((struct.unpack(">I", h[o:o + 4])[0] & 0x7FFFFFFF) % 1000000)


# ----------------------------------------------------------------- Postfach

def env_lesen(pfad):
    werte = {}
    with open(pfad, encoding="utf-8") as f:
        for z in f:
            z = z.strip()
            if not z or z.startswith("#") or "=" not in z:
                continue
            k, v = z.split("=", 1)
            k = k.strip()
            if k.startswith("export "):
                k = k[7:].strip()
            v = v.strip()
            if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
                v = v[1:-1]
            werte[k] = v
    return werte


def zerlegen(roh):
    m = email.message_from_bytes(roh, policy=email.policy.default)
    teil = m.get_body(preferencelist=("plain", "html")) if m.is_multipart() else m
    try:
        text = teil.get_content() if teil is not None else ""
    except Exception:
        text = ""
    return {"betreff": str(m.get("subject", "")), "an": str(m.get("to", "")), "text": text}


class Imap:
    """Liest nur Nachrichten, die nach dem Start der Probe eingegangen sind (UID über dem Ausgangsstand)."""

    def __init__(self, benutzer, passwort):
        self.c = imaplib.IMAP4_SSL(IMAP_HOST, IMAP_PORT, ssl_context=ssl.create_default_context())
        self.c.login(benutzer, passwort)
        self.ordner = ["INBOX"]
        typ, liste = self.c.list()
        for z in liste or []:
            z = z.decode("utf-8", "replace") if isinstance(z, bytes) else str(z)
            if "\\Junk" in z or re.search(r'"(Spam|Junk|Spamverdacht)"\s*$', z, re.I):
                name = re.search(r'"([^"]+)"\s*$', z) or re.search(r"(\S+)\s*$", z)
                if name and name.group(1) not in self.ordner:
                    self.ordner.append(name.group(1))
        self.basis = {o: self._max_uid(o) for o in self.ordner}

    def _waehlen(self, o):
        typ, _ = self.c.select('"%s"' % o if " " in o else o, readonly=True)
        return typ == "OK"

    def _max_uid(self, o):
        if not self._waehlen(o):
            return None
        typ, d = self.c.uid("search", None, "ALL")
        uids = [int(x) for x in (d[0] or b"").split()] if typ == "OK" else []
        return max(uids) if uids else 0

    def neue(self):
        aus = []
        for o in self.ordner:
            if self.basis.get(o) is None or not self._waehlen(o):
                continue
            typ, d = self.c.uid("search", None, "UID %d:*" % (self.basis[o] + 1))
            for u in [int(x) for x in (d[0] or b"").split()] if typ == "OK" else []:
                if u <= self.basis[o]:
                    continue
                typ, f = self.c.uid("fetch", str(u), "(BODY.PEEK[])")
                for teil in f or []:
                    if isinstance(teil, tuple):
                        n = zerlegen(teil[1])
                        n["ordner"] = "Posteingang" if o == "INBOX" else "Spam-Ordner"
                        n["schluessel"] = "%s:%d" % (o, u)
                        aus.append(n)
        return aus

    def zu(self):
        try:
            self.c.logout()
        except Exception:
            pass


class Verzeichnis:
    """Trockenlauf: .eml-Dateien eines lokalen SMTP-Empfängers, nur die nach dem Start."""

    def __init__(self, pfad):
        self.pfad = pfad
        self.vorher = set(os.listdir(pfad))

    def neue(self):
        aus = []
        for n in sorted(os.listdir(self.pfad)):
            if n in self.vorher or not n.endswith(".eml"):
                continue
            with open(os.path.join(self.pfad, n), "rb") as f:
                m = zerlegen(f.read())
            m["ordner"] = "Posteingang"
            m["schluessel"] = n
            aus.append(m)
        return aus

    def zu(self):
        pass


def warte_auf(postfach, gesehen, passt, frist):
    ende = time.time() + frist
    while time.time() < ende:
        try:
            for m in postfach.neue():
                if m["schluessel"] in gesehen:
                    continue
                if passt(m):
                    gesehen.add(m["schluessel"])
                    return m
        except Exception:
            pass
        time.sleep(3)
    return None


# ----------------------------------------------------------------- Schutz vor der Produktion (W14 M-1)

PRODUKTIONSPORTS = {3000}
PRODUKTIONS_ENV = "/opt/apps/centric-dienstplanung/.env"


def basis_pruefen(basis):
    """Grund der Ablehnung oder None. Nur 127.0.0.1/localhost mit ausdrücklichem Port, nie der Produktionsport."""
    m = re.match(r"^http://(127\.0\.0\.1|localhost):(\d+)/?$", basis or "")
    if not m:
        return "Basisadresse ist lokal mit Port (nur http://127.0.0.1:PORT oder http://localhost:PORT)"
    if int(m.group(2)) in PRODUKTIONSPORTS:
        return "Basisadresse ist nicht der Produktionsport (%s)" % ", ".join(str(p) for p in sorted(PRODUKTIONSPORTS))
    return None


def env_pruefen(pfad, postfach):
    """Grund der Ablehnung oder None. Ohne Trockenlauf ist --env Pflicht und nie die Produktions-.env."""
    if postfach:
        return None
    if not pfad:
        return "--env angegeben (eigene .env des Probecontainers; keine Vorgabe)"
    if os.path.realpath(pfad) == os.path.realpath(PRODUKTIONS_ENV):
        return "--env ist nicht die Produktions-.env (%s)" % PRODUKTIONS_ENV
    return None


def gesund(basis):
    """(HTTP-Status, probecontainer) von /gesund. probecontainer nur bei ausdrücklichem true."""
    try:
        r = urllib.request.urlopen(basis.rstrip("/") + "/gesund", timeout=10)
        status, roh = r.status, r.read()
    except urllib.error.HTTPError as e:
        status, roh = e.code, b""
    except Exception:
        return 0, False
    try:
        d = json.loads(roh.decode("utf-8")) if roh else {}
    except ValueError:
        d = {}
    return status, isinstance(d, dict) and d.get("probecontainer") is True


# ----------------------------------------------------------------- Probe

def probe(a):
    k = Klient(a.basis)
    gesehen = set()
    vorname, nachname = "Probevorn" + secrets.token_hex(3), "Probenach" + secrets.token_hex(3)
    betrieb = "Mailprobe " + time.strftime("%Y%m%d-%H%M")
    passwort = "Mp-" + secrets.token_urlsafe(18)
    an_uns = lambda m: EMPFAENGER in m["an"].lower()
    geheim = []  # Werte, die in keiner Ausgabe und in keiner Benachrichtigungsmail stehen dürfen

    g, probecontainer = gesund(a.basis)
    if not zeile(g == 200, "Server erreichbar (%s/gesund)" % a.basis.rstrip("/")):
        return
    if not zeile(probecontainer, "Server ist ein Probecontainer (/gesund meldet probecontainer; CENTRIC_PROBECONTAINER=ja)"):
        return

    # Postfach öffnen (vor der ersten Mail, damit nur Neues zählt)
    try:
        if a.postfach:
            postfach = Verzeichnis(a.postfach)
        else:
            env = env_lesen(a.env)
            pw = env.get("CENTRIC_SMTP_PASSWORT", "")
            benutzer = env.get("CENTRIC_SMTP_BENUTZER", "") or EMPFAENGER
            if not pw:
                zeile(False, "IMAP-Passwort in der .env gefunden (CENTRIC_SMTP_PASSWORT)")
                return
            postfach = Imap(benutzer, pw)
            del pw, env
        zeile(True, "Postfach geöffnet (%s)" % ("Verzeichnis, Trockenlauf" if a.postfach else "IMAP %s" % IMAP_HOST))
    except Exception as e:
        zeile(False, "Postfach geöffnet (%s)" % type(e).__name__)
        return

    try:
        # 1. Registrierung
        r = k.rufe("/api/registrierung", rumpf={"email": EMPFAENGER, "vorname": vorname, "nachname": nachname,
                                                 "betriebsname": betrieb})
        if not zeile(r["status"] == 200, "Registrierung angenommen (%s)" % kurz(r)):
            return
        m = warte_auf(postfach, gesehen, lambda m: an_uns(m) and "bestätige deine E-Mail-Adresse" in m["betreff"], a.frist)
        if not zeile(m is not None, "Bestätigungsmail der Registrierung zugestellt%s" % (" (%s)" % m["ordner"] if m else "")):
            return
        t = re.search(r"/verifizieren#token=([A-Za-z0-9_-]+)", m["text"])
        if not zeile(t is not None, "Bestätigungslink in der Mail"):
            return
        geheim.append(t.group(1))
        v = k.rufe("/api/registrierung/verifizieren", rumpf={"token": t.group(1)})
        fort = (v["d"] or {}).get("fortsetzung")
        if not zeile(v["status"] == 200 and fort, "Adresse bestätigt (%s)" % kurz(v)):
            return
        p = k.rufe("/api/registrierung/passwort", rumpf={"fortsetzung": fort, "passwort": passwort})
        if not zeile(p["status"] == 200, "Passwort gesetzt (%s)" % kurz(p)):
            return

        # 2. Konto, Testbetrieb, Betrieb öffnen
        an = k.rufe("/api/account/anmelden", rumpf={"email": EMPFAENGER, "passwort": passwort})
        if not zeile(an["status"] == 200 and k.keks, "Konto-Anmeldung (%s)" % kurz(an)):
            return
        tb = k.rufe("/api/account/testbetrieb")
        raum = (tb["d"] or {}).get("raum")
        if not zeile(tb["status"] in (200, 201) and raum, "Testbetrieb angelegt (%s)" % kurz(tb)):
            return
        ers = (tb["d"] or {}).get("ersteinrichtung")
        if ers and ers.get("code"):
            # Rollenpflicht: zweiter Faktor am Konto (Ausweis: Adresse, Passwort, Ersteinrichtungscode)
            code = ers["code"]
            b = k.rufe("/api/account/anmelden", rumpf={"email": EMPFAENGER, "passwort": passwort,
                                                         "zweifaktorAktion": "beginnen", "ersteinrichtungscode": code})
            gh = (b["d"] or {}).get("geheimnis")
            ok = b["status"] == 200 and gh
            if ok:
                f = k.rufe("/api/account/anmelden", rumpf={"email": EMPFAENGER, "passwort": passwort,
                                                             "zweifaktorAktion": "bestaetigen", "ersteinrichtungscode": code,
                                                             "zweifaktor": totp(gh)})
                ok = f["status"] == 200
                b = f
            if not zeile(ok, "Zweiter Faktor am Konto eingerichtet (Rollenpflicht; %s)" % kurz(b)):
                return
            # derselbe Zeitschritt gilt nie zweimal: auf den nächsten warten
            time.sleep(31 - (time.time() % 30))
            k.keks = None
            an = k.rufe("/api/account/anmelden", rumpf={"email": EMPFAENGER, "passwort": passwort, "zweifaktor": totp(gh)})
            if not zeile(an["status"] == 200 and k.keks, "Konto-Anmeldung mit zweitem Faktor (%s)" % kurz(an)):
                return
        bo = k.rufe("/api/account/betrieb", rumpf={"raum": raum})
        k.token = (bo["d"] or {}).get("token")
        if not zeile(bo["status"] == 200 and k.token, "Betrieb geöffnet (%s)" % kurz(bo)):
            return

        sch = k.rufe("/zustellung/schluessel", methode="GET", mit_token=True)
        zeile(sch["status"] == 200 and (sch["d"] or {}).get("mail") is True, "Mailweg am Server eingerichtet")
        if not zeile((sch["d"] or {}).get("mailbestaetigung") is True, "Mailbestätigung angeboten (CENTRIC_MAILBESTAETIGUNG)"):
            return

        # 3. Kontaktadresse der Leitungsperson und eine Mitteilung an sie
        gb = k.rufe("/api/bestand", methode="GET", mit_token=True)
        bestand, etag = (gb["d"] or {}).get("bestand"), (gb["d"] or {}).get("etag")
        if not zeile(gb["status"] == 200 and isinstance(bestand, dict), "Bestand gelesen (%s)" % kurz(gb)):
            return
        mand = [x for x in bestand.get("mandanten") or [] if isinstance(x, dict)]
        person = None
        for md in mand:
            for pp in md.get("personen") or []:
                if isinstance(pp, dict) and pp.get("vorname") == vorname and pp.get("nachname") == nachname:
                    person, mandant = pp, md
        if not zeile(person is not None, "Leitungsperson des Testbetriebs gefunden"):
            return
        person["email"] = EMPFAENGER
        nid = "n-mailprobe-" + secrets.token_hex(4)
        mandant.setdefault("nachrichten", [])
        mandant["nachrichten"].append({"id": nid, "personId": person["id"], "art": "antragEntschieden",
                                       "erstellt": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime()),
                                       "titel": "Mailprobe: Antrag von %s %s entschieden" % (vorname, nachname),
                                       "text": "Gespeicherter Text der Mailprobe %s — nie in einer Mail" % nachname})
        pu = k.rufe("/api/bestand", methode="PUT", rumpf={"bestand": bestand, "etag": etag, "durch": "Mailprobe"},
                    mit_token=True)
        if not zeile(pu["status"] == 200, "Kontaktadresse und Mitteilung gespeichert (%s)" % kurz(pu)):
            return

        # 4. Mailbestätigung
        mb = k.rufe("/zustellung/mailbestaetigung/anfordern", mit_token=True)
        hinweis = " — Probecontainer braucht CENTRIC_TESTRAUM_MAIL=ja" if (mb["d"] or {}).get("grund") == "testraum" else ""
        if not zeile(mb["status"] == 200, "Bestätigungscode angefordert (%s)%s" % (kurz(mb), hinweis)):
            return
        m = warte_auf(postfach, gesehen, lambda m: an_uns(m) and "E-Mail-Adresse bestätigen" in m["betreff"]
                      and "Bestätigungscode" in m["text"], a.frist)
        if not zeile(m is not None, "Mail mit Bestätigungscode zugestellt%s" % (" (%s)" % m["ordner"] if m else "")):
            return
        c = re.search(r"Bestätigungscode: ([A-Z0-9-]+)", m["text"])
        if not zeile(c is not None, "Bestätigungscode in der Mail"):
            return
        geheim.append(c.group(1))
        zeile(not any(x in m["text"] or x in m["betreff"] for x in (vorname, nachname)),
              "Mail der Mailbestätigung ohne Namen")
        eb = k.rufe("/zustellung/mailbestaetigung/bestaetigen", rumpf={"code": c.group(1)}, mit_token=True)
        zeile(eb["status"] == 200, "Code eingelöst (%s)" % kurz(eb))
        nochmal = k.rufe("/zustellung/mailbestaetigung/bestaetigen", rumpf={"code": c.group(1)}, mit_token=True)
        zeile(nochmal["status"] == 400, "Code nur einmal gültig (%s)" % kurz(nochmal))
        st = k.rufe("/zustellung/mailbestaetigung", methode="GET", mit_token=True)
        zeile(st["status"] == 200 and "bestaetigt" in json.dumps(st["d"]), "Stand der Adresse: bestätigt")

        # 5. Benachrichtigung
        se = k.rufe("/zustellung/senden", rumpf={"nachrichten": [nid]}, mit_token=True)
        zeile(se["status"] == 200, "Benachrichtigung angestoßen (%s)" % kurz(se))
        m = warte_auf(postfach, gesehen, lambda m: an_uns(m) and m["betreff"].startswith("Antrag entschieden"), a.frist)
        if not zeile(m is not None, "Benachrichtigungsmail zugestellt%s" % (" (%s)" % m["ordner"] if m else "")):
            return
        zeile(not any(x in m["text"] or x in m["betreff"] for x in (vorname, nachname, "Gespeicherter Text")),
              "Benachrichtigung ohne Namen und ohne gespeicherten Text")
        zeile(not any(x in m["text"] for x in geheim), "Benachrichtigung ohne Code oder Token")
        zst = k.rufe("/zustellung/status", methode="GET", mit_token=True)
        zeile(zst["status"] == 200 and "zugestellt" in json.dumps(zst["d"]), "Zustellstatus der Mitteilung: zugestellt")
    finally:
        postfach.zu()


def main():
    ap = argparse.ArgumentParser(description="Mailprobe Mailbestätigung und Benachrichtigung (nur Probecontainer).")
    ap.add_argument("--basis", default="http://127.0.0.1:3999")
    ap.add_argument("--env", help="eigene .env des Probecontainers mit CENTRIC_SMTP_* (Pflicht ohne --postfach; nie die Produktions-.env)")
    ap.add_argument("--postfach", help="Trockenlauf: Verzeichnis mit .eml-Dateien statt IMAP")
    ap.add_argument("--frist", type=int, default=180, help="Sekunden je Mail")
    a = ap.parse_args()
    for grund in (basis_pruefen(a.basis), env_pruefen(a.env, a.postfach)):
        if grund:
            print("NEIN " + grund)
            print("GESAMT NEIN")
            sys.exit(1)
    try:
        probe(a)
    except Exception as e:
        zeile(False, "Probe ohne unerwarteten Fehler (%s)" % type(e).__name__)
    ok = bool(ergebnisse) and all(ergebnisse)
    print("GESAMT " + ("JA" if ok else "NEIN"))
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
