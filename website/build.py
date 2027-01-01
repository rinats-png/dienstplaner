#!/usr/bin/env python3
"""
CENTRIC — Website-Generator.

Erzeugt die vollständige statische Website nach dist/.
Aufruf:  python3 build.py
"""
import datetime, json, math, os, re, shutil, sys

# Quelle und Ergebnis liegen getrennt: Hier neben build.py stehen nur die
# Eingaben (Schrift Geist, Marken-SVGs, Icons, horizont.svg), unter dist/ entsteht alles, was
# ausgeliefert wird — ein für sich vollständiger Ordner, der ohne dieses
# Skript auskommt. CENTRIC_OUT setzt ein anderes Ziel.
QUELLE = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get("CENTRIC_OUT", os.path.join(QUELLE, "dist"))

# Die Anwendung selbst. Der Knopf „Anmelden" führt auf ihre Startadresse
# (APP_EINSTIEG, siehe dort: die Anwendung wertet keinen Anker aus, ihre
# Anmeldung läuft über den Zugangscode). Einen Knopf „Testen" gibt es nicht,
# solange Selbststart und Demozugang der Anwendung aus sind; „Vorführung
# anfragen" und „Angebot anfragen" gehen über das Kontaktformular.
# Die Anwendung liegt
# als eigene Auslieferung unter eigener Adresse (app.), die Website unter
# der Hauptadresse. Getrennt, weil die Anwendung alles, was keine
# Funktion ist, auf ihre index.html lenkt: Eine statische Website davor
# hieße, gegen diese Regel zu arbeiten, und jede neue Funktion wäre eine
# neue Gelegenheit, eine Seite hier zu verschatten.
# Die Umgebungsvariable CENTRIC_APP übersteuert die Vorgabe.
APP = os.environ.get("CENTRIC_APP", "https://app.centric-dienstplanung.de").rstrip("/")

# Unter welcher Adresse die Website selbst steht. Geht nur in sitemap.xml,
# robots.txt, canonical, og:url und die Datenauszeichnung ein — im Seiteninhalt sind alle Verweise relativ, die
# Website läuft also unter jeder Adresse. Die Umgebungsvariable
# CENTRIC_WEBSITE übersteuert die Vorgabe, ohne den Quelltext anzufassen.
WEBSITE = os.environ.get("CENTRIC_WEBSITE", "https://centric-dienstplanung.de").rstrip("/")

# Optionale Google-Ads-Conversion-Konfiguration (fail-closed, Vorgabe deaktiviert).
ADS_ID_MUSTER = re.compile(r"^AW-\d{6,14}$")
ADS_LABEL_MUSTER = re.compile(r"^[A-Za-z0-9_-]{8,40}$")
ADS_LABEL_VARS = (
    ("vorfuehrung", "GOOGLE_ADS_LABEL_DEMO"),
    ("testzugang", "GOOGLE_ADS_LABEL_TEST"),
    ("angebot", "GOOGLE_ADS_LABEL_ANGEBOT"),
    ("kontakt", "GOOGLE_ADS_LABEL_KONTAKT"),
    ("av", "GOOGLE_ADS_LABEL_AV"),
)


def ads_konfig_aus_env():
    """Liest Google-Ads-Einstellungen aus env; bei Abweichung oder Luecken strikt fail-closed."""
    leer = {
        "enabled": False,
        "id": "",
        "labels": {k: "" for k, _ in ADS_LABEL_VARS},
    }
    if os.environ.get("GOOGLE_ADS_ENABLED", "false").strip().lower() != "true":
        return leer
    ads_id = os.environ.get("GOOGLE_ADS_ID", "").strip()
    if not ADS_ID_MUSTER.fullmatch(ads_id):
        return leer
    labels = {}
    for key, env_name in ADS_LABEL_VARS:
        val = os.environ.get(env_name, "").strip()
        if not ADS_LABEL_MUSTER.fullmatch(val):
            return leer
        labels[key] = val
    return {"enabled": True, "id": ads_id, "labels": labels}


def ads_config_js():
    """Erzeugt assets/ads-config.js als eingefrorenes Objekt ohne Inline-Skript."""
    cfg = ads_konfig_aus_env()
    labels_json = json.dumps(cfg["labels"], ensure_ascii=True, separators=(",", ":"))
    id_json = json.dumps(cfg["id"], ensure_ascii=True)
    enabled_json = "true" if cfg["enabled"] else "false"
    return (
        "window.CENTRIC_ADS_CONFIG=Object.freeze({"
        f'"enabled":{enabled_json},"id":{id_json},"labels":Object.freeze({labels_json})'
        "});\n"
    )

# Gelesen wird aus der Quelle, geschrieben ins Ergebnis. Schrift und
# Marken-SVGs werden beim Bau nach dist/assets/ kopiert.
ASSETS_QUELLE = os.path.join(QUELLE, "assets")
ASSETS = os.path.join(OUT, "assets")


def schreibe(pfad, text):
    """Eine Textdatei, überall gleich.

    Python übersetzt beim Schreiben im Textmodus „\\n" in das Zeilenende des
    Betriebssystems — unter Windows also in CRLF. Dann unterscheiden sich
    dieselben Seiten je nachdem, wer sie gebaut hat, und ein Vergleich zweier
    Bauten sagt nichts mehr. `newline="\\n"` schaltet die Übersetzung ab: das
    Ergebnis trägt LF, gleich auf welchem System.
    """
    with open(pfad, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    return pfad

# ════════════════════════════════════════════════════════════════════════════
# PRODUKTDATEN — aus der EINEN Preisquelle der Anwendung (website/preise.json)
#
# Die Zahlen stehen nur in server/lib/preise.mjs (versionierte Preisquelle,
# Betreiberentscheidung P-1 … P-7, Freigabestand FREIGABE_STAND).
# `node werkzeug/website-preise.mjs` legt deren Ableitung websitePreise() hier
# als preise.json ab — mit Stufe, `alsPreis` und Hinweis je Block, dem
# Paketzustand und den Leistungszeilen der Anwendung. Hier steht keine eigene
# Zahl; pruefungen/website-quelle.test.js hält Datei und Quelle gleich.
#
# Regel (Koordinator 03.12.2026, ENTSCHEIDUNG-PREISE-INTELLIGENCE-2026-12-03,
# Quelle“): Die Website zeigt die Beträge der Quelle mit ihrem Stufenhinweis.
# Solange ein Block nicht „buchbar“ ist, trägt jeder Betrag sichtbar die
# Kennzeichnung „<Stufe> – noch nicht buchbar“ und den Hinweis der Quelle, damit
# nichts wie ein buchbares Angebot wirkt. In PREISARCHITEKTUR 2027 werden die
# öffentlichen Intelligence-Tarife und Nachbuchungen freiwillig gezeigt; interne
# Budgets, Individual-Staffeln und Rabattauslegungen stehen nicht in preise.json.
# Fail-closed (W14): Fehlt ein Block oder trägt er eine unbekannte Stufe, bricht
# der Bau mit Fehler ab (rc ≠ 0) — eine Seite mit erratener Stufe geht nicht
# hinaus. Ein fehlender oder ungültiger Betrag erscheint nicht.
# ════════════════════════════════════════════════════════════════════════════
with open(os.path.join(QUELLE, "preise.json"), encoding="utf-8") as _datei:
    PREISQUELLE = json.load(_datei)
BUCHUNG_FREIGABE = os.environ.get("CENTRIC_WEBSITE_BUCHUNG_FREIGABE") == "1"
_BUCHUNG_AKTIV_ROH = os.environ.get("CENTRIC_WEBSITE_BUCHUNG_AKTIV")
_BUCHUNG_AKTIV_NOTAUS = (
    _BUCHUNG_AKTIV_ROH is not None
    and _BUCHUNG_AKTIV_ROH.strip().lower() in ("false", "0", "aus", "off", "nein")
)
BUCHUNG_AKTIV = (not _BUCHUNG_AKTIV_NOTAUS) and (
    _BUCHUNG_AKTIV_ROH == "true" or BUCHUNG_FREIGABE
)
if not BUCHUNG_AKTIV and any(k in PREISQUELLE and PREISQUELLE[k] is not False for k in ("buchungAktiv", "buchung_aktiv")):
    raise SystemExit("preise.json: buchungAktiv/buchung_aktiv muss false bleiben (kostenpflichtige Online-Buchung ist deaktiviert)")

STUFEN_NAMEN = ("geplant", "technisch verfügbar", "freigegeben", "buchbar")


def block(name):
    """Ein Block der Ableitung; fehlt er oder hat er keine bekannte Stufe, bricht der Bau ab (fail-closed)."""
    b = PREISQUELLE.get(name)
    if not isinstance(b, dict):
        raise SystemExit(f"preise.json: Block {name!r} fehlt — node werkzeug/website-preise.mjs")
    stufe_von(b, name)
    return b


def stufe_von(b, wo="Block"):
    """Stufe eines Blocks; eine unbekannte Stufe bricht den Bau ab, „buchbar“ ohne echtes alsPreis gilt als „geplant“."""
    st = b.get("stufe") if isinstance(b, dict) else None
    if st not in STUFEN_NAMEN:
        raise SystemExit(f"preise.json: {wo}: unbekannte Stufe {st!r} — erlaubt {', '.join(STUFEN_NAMEN)}")
    if st == "buchbar" and b.get("alsPreis") is not True:
        return "geplant"
    return st


def buchbar(b):
    return stufe_von(b) == "buchbar" and b.get("alsPreis") is True


def kennzeichnung(b):
    """„Technisch verfügbar – noch nicht buchbar“ usw.; leer nur bei freigegebener Online-Buchung und buchbarem Block."""
    if buchbar(b):
        return "" if BUCHUNG_AKTIV else "Noch nicht online buchbar"
    st = stufe_von(b)
    return f"{st[0].upper()}{st[1:]} – noch nicht buchbar"


def hinweis(b):
    """Hinweistext der Quelle (nur, solange der Block nicht buchbar ist)."""
    if buchbar(b):
        return ""
    h = b.get("hinweis")
    return h if isinstance(h, str) and h else "Noch nicht buchbar."


def kennz_html(b, klasse="stufen-kennz"):
    """Die sichtbare Kennzeichnung eines Betrags — leer nur bei freigegebener Online-Buchung und buchbarem Block. Der Hinweistext der Quelle steht
    nicht an jedem Betrag, sondern einmal je Seite (hinweis_satz), damit der Stand nicht doppelt dasteht."""
    if buchbar(b) and BUCHUNG_AKTIV:
        return ""
    return f'<p class="{klasse}">{kennzeichnung(b)}</p>'


def hinweis_satz(*bloecke, vorne="Stand der Beträge:"):
    """Die Hinweistexte der genannten Blöcke einmal, ohne Wiederholung (leer, wenn alle buchbar sind)."""
    h = " ".join(dict.fromkeys(hinweis(b) for b in bloecke if isinstance(b, dict) and hinweis(b)))
    return f'<p class="stand-satz"><strong>{vorne}</strong> {h}</p>' if h else ""


def zahl(x):
    """Ein Betrag oder eine Schwelle aus der Quelle — nur eine echte Zahl, sonst None."""
    return x if isinstance(x, (int, float)) and not isinstance(x, bool) else None


def euro(n):
    return f"{n:g} {chr(8364)}"


def euro_de(n):
    if isinstance(n, (int, float)) and not isinstance(n, bool) and float(n).is_integer() and abs(n) >= 1000:
        return f"{int(n):,}".replace(",", ".") + f" {chr(8364)}"
    return euro(n)


TARIFE = block("tarife")
STAFFEL = block("standortStaffel")
PLANER_BLOCK = block("zusatzPlaner")
ZUSATZ_STANDORT_BLOCK = block("zusatzStandort")
ZUSATZ_BL_BLOCK = block("zusatzBetriebsleiter")
INDIVIDUELL = block("individuellAb")
INDIVIDUAL = PREISQUELLE.get("individual") if isinstance(PREISQUELLE.get("individual"), dict) else None
WACHSTUM_BLOCK = block("wachstumsschutz")
ADDONS_BLOCK = block("addons")
SUPPORT_BLOCK = block("support")
INTEL_BLOCK = block("intelligence")
ZUSATZ_PAKET_BLOCK = block("creditZusatzpaket")
NACHBUCH_BLOCK = block("creditNachbuchungen")
SERVICES_BLOCK = block("services")
INTEL_WARN = PREISQUELLE.get("intelligenceWarnstufen") or []
TARIF_KENNZ = kennzeichnung(TARIFE)

# Kurztext je Stufe (Werbung, keine Zahl); Kontingente und Leistungen aus der Quelle.
CLAIMS = {
    "basis": "Standortübergreifend ab dem ersten Betrieb. Fester Preis bis zur vollen Tarifgrenze.",
    "pro": "Mehr Planende, Qualifikationen, Lohnübergabe — ohne Standort-Cap.",
    "enterprise": "Verteilte Betriebe, Inklusivpakete mit Anrechnung, Auftraggeber-Nachweise.",
    "corporate": "Große Organisationen, zentrale Mehrstandortverwaltung, konsolidierte Berichte.",
}


def leistungszeile(z):
    if isinstance(z, dict):
        t = z.get("text", "")
        return f"{t} – in Vorbereitung" if z.get("inVorbereitung") is True else t
    return str(z)


STUFEN = [
    dict(id=t["id"], name=t["name"], grund=zahl(t.get("grund")),
         planer_inkl=t["planerInklusive"], standorte_inkl=t["standorteInklusive"],
         pakete_frei=t.get("paketeInklusive", 0),
         max_ma=zahl(t.get("maxMitarbeiter")),
         max_ma_pro_standort=zahl(t.get("maxMitarbeiterProStandort")),
         wachstumsschutz_max=zahl(t.get("wachstumsschutzMaxMitarbeiter")),
         wachstumsschutz_tage=zahl(t.get("wachstumsschutzTage")),
         standortuebergreifend=bool(t.get("standortuebergreifend")),
         bl_inkl=zahl(t.get("kostenloseBetriebsleiter")) or 0,
         claim=CLAIMS.get(t["id"], ""),
         leistungen=[leistungszeile(z) for z in PREISQUELLE.get("leistungen", {}).get(t["id"], [])])
    for t in TARIFE.get("liste", [])
]

# Zusätzliche Standorte, gestaffelt nach ihrer eigenen Größe (Altversionen) oder flach (2026-12-21).
STANDORT_BAENDER = [(z.get("bis"), zahl(z.get("zuschlag")), z["label"]) for z in STAFFEL.get("liste", [])]

# Zusatzposten aus der Quelle (keine festen Zahlen im Quelltext).
ZUSATZ_PLANER = zahl(PLANER_BLOCK.get("preis"))
ZUSATZ_STANDORT = zahl(ZUSATZ_STANDORT_BLOCK.get("preis"))
ZUSATZ_BL = zahl(ZUSATZ_BL_BLOCK.get("preis"))
INDIVIDUAL_AB = zahl(INDIVIDUAL.get("grund")) if INDIVIDUAL else None
WACHSTUM_TAGE = zahl(WACHSTUM_BLOCK.get("tage"))
WACHSTUM_TOL = zahl(WACHSTUM_BLOCK.get("toleranzProzent"))
WACHSTUM_MON = zahl(WACHSTUM_BLOCK.get("rollierendeMonate"))
WACHSTUM_HINWEIS_TAGE = [int(x) for x in (WACHSTUM_BLOCK.get("hinweisTage") or []) if zahl(x) is not None]

# Ab hier individuelles Angebot, „ab“ heißt ≥. Schwellen, keine Beträge.
KONTAKT_AB_PLANER = zahl(INDIVIDUELL.get("planer"))
KONTAKT_AB_STANDORTE = zahl(INDIVIDUELL.get("standorte"))
KONTAKT_AB_MITARBEITER = zahl(INDIVIDUELL.get("aktiveMitarbeiter"))
KONTAKT_AB_ZUSCHLAGSSTANDORTE = zahl(INDIVIDUELL.get("zuschlagspflichtigeStandorte"))

# Der Rechner braucht jede Zahl, mit der er rechnet; fehlt eine, steht dort nur der Hinweis.
_HAT_GRENZEN = (KONTAKT_AB_MITARBEITER is not None and (ZUSATZ_STANDORT is not None or KONTAKT_AB_STANDORTE is not None))
_HAT_STAFFEL = (bool(STANDORT_BAENDER) and all(z is not None for _, z, _l in STANDORT_BAENDER)
                and KONTAKT_AB_ZUSCHLAGSSTANDORTE is not None)
RECHNER_AN = (bool(STUFEN) and all(x["grund"] is not None for x in STUFEN)
              and (_HAT_GRENZEN or _HAT_STAFFEL)
              and ZUSATZ_PLANER is not None)
# Kennzeichnung des Rechners: die „schwächste“ Stufe der Blöcke, mit denen er rechnet.
_RB = [TARIFE, STAFFEL, PLANER_BLOCK, ZUSATZ_STANDORT_BLOCK, ZUSATZ_BL_BLOCK, ADDONS_BLOCK]
RECHNER_BLOCK = min(_RB, key=lambda x: (STUFEN_NAMEN.index(stufe_von(x)), buchbar(x)))
RECHNER_BUCHBAR = all(buchbar(x) for x in _RB)


# ════════════════════════════════════════════════════════════════════════════
# PAKETE — Stufe, Preis und Hinweis je Branchenpaket aus derselben Ableitung
#
# Betreiberentscheidung 2026-11-24 (P2-39) und G9 der Anwendung: Ein Schalter
# im Rechner und „inklusive" gibt es nur für ein buchbares Paket (Stufe
# „buchbar"). Liefert die Quelle einen Betrag, steht er mit der Kennzeichnung
# der Stufe da; sonst nur der Hinweis. Ein Paket, das in der Quelle fehlt
# (neues Modul), ist fail-closed: kein Preis, kein Schalter, „In Vorbereitung".
# ════════════════════════════════════════════════════════════════════════════
_PAKETE = PREISQUELLE.get("pakete")
if not isinstance(_PAKETE, dict) or not isinstance(_PAKETE.get("liste"), list):
    raise SystemExit("preise.json: Block 'pakete' fehlt — node werkzeug/website-preise.mjs")
PAKET_DATEN = {x["id"]: x for x in _PAKETE["liste"] if isinstance(x, dict) and "id" in x}
for _p in PAKET_DATEN.values():
    stufe_von(_p, f"Paket {_p['id']}")
PAKET_VORB = "In Vorbereitung – noch nicht buchbar"
_PAKET_FEHLT = {"stufe": "geplant", "alsPreis": False, "hinweis": "In Vorbereitung."}


def paket_info(pid):
    return PAKET_DATEN.get(pid, _PAKET_FEHLT)


def paket_preis(p):
    """Der Betrag eines Pakets aus der Quelle (None, wenn sie keinen liefert)."""
    return zahl(paket_info(p["id"]).get("preis")) if p["id"] in PAKET_DATEN else None


def paket_buchbar(p):
    return buchbar(paket_info(p["id"])) and paket_preis(p) is not None and paket_im_testbetrieb(p)


def paket_kennz(p):
    return kennzeichnung(paket_info(p["id"]))


def paket_hinweis(p):
    return hinweis(paket_info(p["id"]))


def paket_status(p):
    """Zeile unter einem Paketnamen: Betrag mit Kennzeichnung, oder „In Vorbereitung"."""
    pr = paket_preis(p)
    if pr is None:
        return PAKET_VORB
    k = paket_kennz(p)
    return f"+ {euro(pr)} netto je Monat und Betrieb" + (f" · {k}" if k else "")


# E6-4 (Q-D): Umfang und Status eines Pakets aus der Registry (preise.json, je Paket `umfang`). Ein Modul mit Status
# „vorlaeufig“ ist nur im Pilotbetrieb freischaltbar (ein selbst angelegter Testbetrieb kann das nicht), die fachliche Abnahme ist offen; „freigegeben“
# ist freigegeben; „geplant“ ist in Vorbereitung. Fail-closed: ein unbekannter Modulstatus bricht den Bau ab; ein Paket
# ohne Umfang, ohne Module, mit einem geplanten Modul oder mit Stufe „geplant“ bleibt „In Vorbereitung“.
MODUL_STATUS = ("geplant", "vorlaeufig", "freigegeben")
PAKET_TESTBETRIEB = ("Nur im Pilotbetrieb nach Freischaltung durch den Betreiber – noch nicht buchbar, "
                     "fachliche Abnahme offen")
# Hinweis je Modul, wo der Umfang hinter dem Namen zurückbleibt (WP-22). Was die Registry-Beschreibung selbst sagt
# (Bereitschaft: kein Konto, Nr. 13), steht nicht noch einmal hier.
MODUL_ZUSATZ = {
    "bereichsplan": "„Wachabteilung“ ist ein historischer Einheitsbegriff; eine eigene "
                    "Wachabteilungsfunktion gibt es nicht.",
}
for _p in PAKET_DATEN.values():
    for _m in ((_p.get("umfang") or {}).get("module") or []):
        if not isinstance(_m, dict) or _m.get("status") not in MODUL_STATUS:
            raise SystemExit(f"preise.json: unbekannter Modulstatus '{(_m or {}).get('status')}' "
                             f"im Paket {_p['id']} — node werkzeug/website-preise.mjs")


def paket_module(p):
    """Die Registry-Module eines Pakets (leer, wenn die Quelle keinen Umfang nennt)."""
    u = paket_info(p["id"]).get("umfang")
    return [m for m in (u.get("module") or []) if isinstance(m, dict)] if isinstance(u, dict) else []


def paket_verfuegbar(p):
    u = paket_info(p["id"]).get("umfang")
    v = u.get("verfuegbar") if isinstance(u, dict) else ""
    return v if isinstance(v, str) else ""


def paket_im_testbetrieb(p):
    """Technisch fertig und im Testbetrieb freischaltbar: Stufe über „geplant“, Module vorhanden, keines geplant."""
    mods = paket_module(p)
    return (stufe_von(paket_info(p["id"]), "Paket") != "geplant" and bool(mods)
            and all(m.get("status") in ("vorlaeufig", "freigegeben") for m in mods))


def paket_stand(p):
    """Der sachliche Stand eines Pakets in einem Satz (ohne Preis)."""
    if paket_buchbar(p):
        return "Buchbar" if (BUCHUNG_AKTIV and buchbar(TARIFE)) else "Geplantes Angebot (Online-Buchung deaktiviert)"
    return PAKET_TESTBETRIEB if paket_im_testbetrieb(p) else PAKET_VORB


def _paket_stand_satz():
    """Stand aller Pakete in einem Satz für Übersichten; uneinheitlich = vorsichtig „In Vorbereitung“."""
    staende = {paket_stand(dict(id=i)) for i in PAKET_DATEN} or {PAKET_VORB}
    return staende.pop() if len(staende) == 1 else PAKET_VORB


_PAKET_FREI = any(paket_buchbar(dict(id=i)) for i in PAKET_DATEN)
PAKET_STAND_SATZ = _paket_stand_satz()
_ENTERPRISE = next((x for x in STUFEN if x["id"] == "enterprise"), None)
_CORPORATE = next((x for x in STUFEN if x["id"] == "corporate"), None)
_N_INKL = _ENTERPRISE["pakete_frei"] if _ENTERPRISE else 0
_N_INKL_CORP = _CORPORATE["pakete_frei"] if _CORPORATE else 0
INKL_ANRECHNUNG = next((zahl(x.get("anrechnung")) for x in _PAKETE["liste"] if zahl(x.get("anrechnung")) is not None), None)
PAKET_HINWEIS_ENTERPRISE = (
    (f"Im Tarif Enterprise {'ist ein Branchenpaket' if _N_INKL == 1 else f'sind {_N_INKL} Branchenpakete'}"
     + (f", im Tarif Corporate {_N_INKL_CORP}" if _N_INKL_CORP else "")
     + " nach Wahl enthalten"
     + (f" (für Specialized-Pakete Anrechnung bis {euro_de(INKL_ANRECHNUNG)} je Inklusivplatz)." if INKL_ANRECHNUNG is not None else "."))
    if _PAKET_FREI and _N_INKL
    else "Die Branchenpakete sind noch nicht buchbar. "
         "Ein genannter Betrag ist der Preis der Anwendung mit seiner Stufe, kein Angebot; "
         "gebucht werden kann ein Paket erst, wenn es freigegeben und buchbar ist.")


# Weitere Konditionen (Rabatte, Wachstumsschutz, Add-ons, Support, Einrichtung, Services, Testbetrieb).
def konditionen_zeilen():
    z = []
    r = block("rabatte")
    jv = zahl(r.get("jahresvorauszahlungProzent"))
    if jv is not None:
        z.append((r, "Jahresvorauszahlung", f"{jv:g} % Nachlass auf die rabattfähigen Bestandteile (Grundtarif, Planer, Standorte, BL, Branchenpakete, Add-ons, Support)"))
    pi = r.get("pilot") if isinstance(r.get("pilot"), dict) else {}
    pp, pm = zahl(pi.get("prozent")), zahl(pi.get("monate"))
    if pp is not None and pm is not None:
        z.append((r, "Pilotbetrieb", f"60 Tage frei (Grundtarif, Pakete, Intelligence), danach {pp:g} % für {pm:g} Monate"
                  + ("; nicht kombinierbar" if r.get("kumulierbar") is False else "")))
    if WACHSTUM_TAGE is not None and WACHSTUM_TOL is not None:
        z.append((WACHSTUM_BLOCK, "Wachstumsschutz",
                  f"{WACHSTUM_TAGE:g} Überschreitungstage ({WACHSTUM_TOL:g} % Toleranz"
                  + (f", rollierend {WACHSTUM_MON:g} Monate" if WACHSTUM_MON is not None else "") + ", je Tarif)"))
    if ZUSATZ_STANDORT is not None:
        z.append((ZUSATZ_STANDORT_BLOCK, "Zusätzlicher Standort", f"{euro_de(ZUSATZ_STANDORT)} netto/Monat"))
    if ZUSATZ_PLANER is not None:
        z.append((PLANER_BLOCK, "Zusätzlicher Planer-Zugang", f"{euro_de(ZUSATZ_PLANER)} netto/Monat"))
    if ZUSATZ_BL is not None:
        z.append((ZUSATZ_BL_BLOCK, "Zusätzlicher Betriebsleiter (ab 2.)", f"{euro_de(ZUSATZ_BL)} netto/Monat"))
    for k in ("branding", "spezialberichte", "sso", "dediziert"):
        a = ADDONS_BLOCK.get(k)
        if not isinstance(a, dict):
            continue
        ap = zahl(a.get("preis"))
        if ap is not None:
            wt = ("ab " if a.get("abPreis") else "") + euro_de(ap) + " netto/Monat"
        else:
            wt = a.get("nachAngebot") and "nach Angebot" or ""
        if wt:
            z.append((ADDONS_BLOCK, a.get("name", k), wt))
    for s in SUPPORT_BLOCK.get("liste", []):
        if not isinstance(s, dict):
            continue
        sp = zahl(s.get("preis"))
        if sp is None:
            continue
        status_t = " (noch nicht aktiv)" if s.get("aktiv") is False else ""
        rz = f", Reaktionsziel {s['reaktionsziel']}" if s.get("reaktionsziel") else ""
        z.append((SUPPORT_BLOCK, f"Support {s.get('name', s.get('id', ''))}", f"{euro_de(sp)} netto/Monat{rz}{status_t}"))
    e = block("einrichtung")
    for key, label, praefix in (
        ("selbst", "Selbsteinrichtung", ""),
        ("basis", "Einrichtung Basis", ""),
        ("business", "Einrichtung Business", ""),
        ("enterpriseAb", "Einrichtung Enterprise", "ab "),
        ("corporateAb", "Einrichtung Corporate", "ab "),
        ("individualAb", "Einrichtung Individual", "ab "),
    ):
        ev = zahl(e.get(key))
        if ev is not None:
            z.append((e, label, f"{praefix}{euro_de(ev)} einmalig" if ev > 0 else euro_de(ev)))
    if isinstance(e.get("konzern"), str) and e.get("konzern"):
        z.append((e, "Einrichtung Konzern", e["konzern"]))
    if isinstance(e.get("migration"), str) and e.get("migration"):
        z.append((e, "Datenübernahme", e["migration"]))
    for sv in SERVICES_BLOCK.get("liste", []):
        if not isinstance(sv, dict):
            continue
        sp = zahl(sv.get("preis"))
        if sp is None:
            if not sv.get("nachAngebot"):
                continue
            zusatz = sv.get("zusatz")
            wt = "nach Angebot" + (f" ({zusatz})" if isinstance(zusatz, str) and zusatz.strip() else "")
        else:
            eh = sv.get("einheit", "")
            wt = ("ab " if sv.get("abPreis") else "") + euro_de(sp) + (f" je {eh}" if eh and eh != "pauschal" else "")
        z.append((SERVICES_BLOCK, sv.get("name", sv.get("id", "")), wt))
    t = block("testbetrieb")
    tt, tk = zahl(t.get("tage")), zahl(t.get("kosten"))
    if tt is not None and tk is not None:
        z.append((t, "Testbetrieb", f"{tt:g} Tage, {euro_de(tk)}"
                  + (", ohne Zahlungsdaten" if t.get("zahlungsdaten") is False else "")
                  + (", keine Auto-Verlängerung" if t.get("automatischeVerlaengerung") is False else "")
                  + ", nur Grundtarif"))
    return z


def testbetrieb_satz():
    """Der Testbetrieb wie in der Konditionen-Tabelle (W14: FAQ angleichen) — aus der Quelle, gekennzeichnet."""
    t = block("testbetrieb")
    tt, tk = zahl(t.get("tage")), zahl(t.get("kosten"))
    if tt is None or tk is None:
        return "Einen Testzugang fragen Sie über das Kontaktformular an."
    # Betreiber 08.12.2026 (RECHT-1): Testbetriebe nur mit erfundenen Daten.
    return (f"Der Testbetrieb: {tt:g} Tage, {euro_de(tk)}"
            + (", ohne Zahlungsdaten" if t.get("zahlungsdaten") is False else "")
            + (", endet ohne automatische Verlängerung" if t.get("automatischeVerlaengerung") is False else "")
            + (f" ({kennzeichnung(t)})." if kennzeichnung(t) else ".")
            + " Regulär nur Grundtarif; nur mit erfundenen Daten.")


def einrichtung_satz():
    """Alle Einrichtungspauschalen nach § 20 — aus der Quelle, gekennzeichnet."""
    e = block("einrichtung")
    es = zahl(e.get("selbst"))
    if es is None:
        return "Die Konditionen der Einrichtung stehen in der Konditionentabelle."
    teile = [f"Selbsteinrichtung {euro_de(es)}"]
    for key, label, praefix in (
        ("basis", "Basis", ""),
        ("business", "Business", ""),
        ("enterpriseAb", "Enterprise", "ab "),
        ("corporateAb", "Corporate", "ab "),
        ("individualAb", "Individual", "ab "),
    ):
        ev = zahl(e.get(key))
        if ev is not None:
            teile.append(f"{label} {praefix}{euro_de(ev)}")
    if isinstance(e.get("konzern"), str) and e.get("konzern"):
        teile.append(f"Konzern {e['konzern']}")
    csv_sv = next((sv for sv in SERVICES_BLOCK.get("liste", []) if isinstance(sv, dict) and sv.get("id") == "csv_selbstimport"), None)
    csv_t = f"; CSV-Selbstimport {euro_de(csv_sv['preis'])}" if csv_sv and zahl(csv_sv.get("preis")) is not None else ""
    kz = kennzeichnung(e)
    return "; ".join(teile) + csv_t + (f" ({kz})." if kz else ".")


def mehrzahl(n, eins, viele):
    """„1 Standort", aber „2 Standorte" — Kontingente stehen oft bei eins."""
    return f"{n} {eins if n == 1 else viele}"


KAT_NAMEN = {
    "standard": "Standard",
    "professional": "Professional",
    "specialized": "Specialized",
}

PAKETE = [
    # Buchbare Branchenpakete (Zustand 5) mit Registry-Umfang. Alias-Ziel-IDs (pflegeeinrichtungen/krankenhaus)
    # werden hier nicht als doppelte Karten geführt; pflege/klinik tragen den vollständigen Umfang.
    dict(id="sicherheit", name="Sicherheitsdienst",
         kurz="Objektbezogene Posten, Wachbuch und Objektbericht für den Auftraggeber."),
    dict(id="pflege", name="Pflege",
         kurz="Bereichs- und Wachabteilungsplanung, Pflegequalifikationen; Übergabeprotokoll (entspricht Pflegeeinrichtungen)."),
    dict(id="klinik", name="Klinik",
         kurz="Enthält das Paket Pflege ohne Doppelberechnung (Bereichs- und Wachabteilungsplanung, Pflegequalifikationen); "
              "dazu Bereitschaftsdienst und Rufbereitschaft mit Anrechnung, geteilte Dienste, Funktionsdienste, Rotationen; "
              "Übergabeprotokoll (entspricht Krankenhaus)."),
    dict(id="industrie", name="Industrie und Anlagen",
         kurz="Anlagenbindung, Maschinenqualifikationen, Kontischichtmodelle mit Stufenversatz."),
    dict(id="ambulante_pflege", name="Ambulante Pflege",
         kurz="Schicht-/Tourenrahmenplanung ohne Patienten-Klardaten (Versorgungsgebiete, Zeitfenster, Fahrzeitpuffer, Sollbesetzung, Pflichtqualifikationen), "
              "Pflegequalifikationen, Geteilte Dienste, Fachkraftquote (betrieblich konfigurierbar) und Übergabeprotokoll."),
    dict(id="logistik", name="Logistik",
         kurz="Lager- und Verladewellenplanung, Anlagenbindung, Maschinenqualifikationen und Kontischichtmodelle "
              "(manuelle Tachograf-Prüfung nach VO (EG) Nr. 561/2006 / FPersV im Kern; keine automatische &gt; 2,5 t-Geltungsbereichsprüfung)."),
    dict(id="werk_objektschutz", name="Werk- und Objektschutz", kurz="Revierkontrolle & Werkschutz, objektbezogene Posten, Wachbuch und Objektbericht."),
    dict(id="komplexe_wechselschicht", name="Komplexe Wechselschicht", kurz="Komplexe Wechselschichtmodelle, Kontischichtmodelle, Bereitschaftsdienst und Rotationen."),
]


def paket_kat(p):
    return paket_info(p["id"]).get("kategorie") or "standard"


def paket_kategorien_gruppen(nur_buchbar=False):
    quelle = [p for p in PAKETE if (paket_buchbar(p) if nur_buchbar else True)]
    return [(k, KAT_NAMEN[k], [p for p in quelle if paket_kat(p) == k]) for k in ("standard", "professional", "specialized")]


def _namen_liste(namen):
    """Lesbare Aufzählung; vermeidet doppeltes „und“, wenn ein Name bereits „und“ enthält."""
    if not namen:
        return ""
    if len(namen) == 1:
        return namen[0]
    if any(" und " in n for n in namen):
        return ", ".join(namen)
    return ", ".join(namen[:-1]) + " und " + namen[-1]


_ZAHL_WORT = {
    1: "ein", 2: "zwei", 3: "drei", 4: "vier", 5: "fünf", 6: "sechs",
    7: "sieben", 8: "acht", 9: "neun", 10: "zehn", 11: "elf", 12: "zwölf",
}


def _wort_zahl(n, gross=False):
    w = _ZAHL_WORT.get(n, str(n))
    return w[0].upper() + w[1:] if gross else w


def _paket_gruppen():
    frei = [p for p in PAKETE if paket_buchbar(p)]
    offen = [p for p in PAKETE if not paket_buchbar(p)]
    return frei, offen


def paket_status_kurz():
    """Kurzer Satz für Übersichten, Hero, Metadaten und Zahl-Karten."""
    frei, offen = _paket_gruppen()
    if not frei:
        return "Die Branchenpakete sind noch nicht buchbar."
    if not offen:
        return "Alle Branchenpakete sind buchbar." if buchbar(TARIFE) else "Geplantes Angebot zum Kundenstart (Online-Buchung noch deaktiviert)."
    fn = _namen_liste([p["name"] for p in frei])
    return f"Geplantes Angebot zum Kundenstart: {fn} (im Preisrechner wählbar, Online-Buchung aktuell noch geschlossen); {len(offen)} weitere Pakete in Vorbereitung."


def paket_status_meta():
    """Kompakter Statussatz für Meta-Beschreibungen (≤ 300 Zeichen)."""
    frei, offen = _paket_gruppen()
    if not frei:
        return "Branchenpakete sind noch nicht buchbar."
    if not offen:
        return "Alle Branchenpakete sind buchbar." if buchbar(TARIFE) else "Geplantes Angebot zum Kundenstart."
    return f"Pakete: {len(frei)} im Rechner wählbar, {len(offen)} in Vorbereitung."


def paket_stand_satz():
    """Stand aller Pakete in einem Satz für Übersichten; bei Teilfreigabe klar getrennt."""
    staende = {paket_stand(p) for p in PAKETE} or {PAKET_VORB}
    if len(staende) == 1:
        return staende.pop()
    frei, offen = _paket_gruppen()
    if frei and offen:
        fn = _namen_liste([p["name"] for p in frei])
        return f"Geplantes Angebot (Online-Buchung deaktiviert): {fn}; {len(offen)} weitere Branchenpakete in Vorbereitung"
    return PAKET_VORB


def paket_hinweis_enterprise():
    frei, offen = _paket_gruppen()
    if not (frei and _N_INKL):
        return PAKET_HINWEIS_ENTERPRISE
    satz = (f"Im Tarif Enterprise {'ist ein Branchenpaket' if _N_INKL == 1 else f'sind {_N_INKL} Branchenpakete'}"
            + (f", im Tarif Corporate {_N_INKL_CORP}" if _N_INKL_CORP else "")
            + " nach Wahl enthalten"
            + (f" (Anrechnung bis {euro_de(INKL_ANRECHNUNG)} je Inklusivplatz für Specialized-Pakete)." if INKL_ANRECHNUNG is not None else "."))
    if not offen:
        return satz
    return f"{satz} Im Rechner wählbar: {_namen_liste([p['name'] for p in frei])}; {len(offen)} weitere Pakete sind noch in Vorbereitung."


def paket_branchen_einleitung():
    frei, offen = _paket_gruppen()
    if not frei:
        return ("Die Branchenpakete sind noch nicht buchbar: "
                "Ein genannter Betrag ist der Preis der Anwendung mit seiner Stufe, kein Angebot; gebucht "
                "werden kann ein Paket erst, wenn es freigegeben und buchbar ist.")
    if not offen:
        if buchbar(TARIFE):
            return "Alle Branchenpakete sind buchbar."
        return (f"Die {_wort_zahl(len(frei))} Branchenpakete sind Teil des geplanten Angebots zum Kundenstart "
                "(kostenpflichtige Online-Buchung ist derzeit deaktiviert). Klinik enthält Pflege ohne Doppelberechnung.")
    offen_satz = ("ein weiteres Branchenpaket ist in Vorbereitung."
                  if len(offen) == 1
                  else f"{len(offen)} weitere Branchenpakete sind in Vorbereitung.")
    return (f"{_wort_zahl(len(frei), gross=True)} Branchenpakete in drei Kategorien — Standard, Professional und Specialized — "
            "als geplantes Angebot zum Kundenstart (im Preisrechner wählbar; kostenpflichtige Online-Buchung aktuell noch geschlossen). "
            "Klinik enthält Pflege ohne Doppelberechnung; "
            f"{offen_satz}")


def paket_branchen_preise_vorne():
    frei, offen = _paket_gruppen()
    if frei and offen:
        return "Stand der Paketpreise (noch nicht buchbare Pakete):"
    return "Stand der Paketpreise:"


def paket_branchen_desc():
    frei, offen = _paket_gruppen()
    if not frei:
        return ("Branchenpakete für Sicherheitsdienst, Pflege, Klinik sowie Industrie und Anlagen "
                "sind noch nicht buchbar. Ein Rechenkern, fachliche Erweiterungen darüber.")
    if not offen:
        return (f"{_wort_zahl(len(frei), gross=True)} Branchenpakete in den Kategorien Standard, Professional und Specialized. "
                "Ein Rechenkern, fachliche Erweiterungen darüber.")
    return ("Branchenpakete in den Kategorien Standard, Professional und Specialized: "
            f"{len(frei)} im Rechner wählbar, {len(offen)} in Vorbereitung.")


def paket_rechner_satz():
    frei, offen = _paket_gruppen()
    if not frei:
        return "Branchenpakete sind noch nicht buchbar und nicht Teil der Rechnung."
    if not offen:
        if buchbar(TARIFE):
            return "Buchbare Branchenpakete sind im Rechner wählbar und werden je Betrieb hinzugerechnet."
        return "Branchenpakete sind als geplantes Angebot im Rechner wählbar (Klinik enthält Pflege ohne Doppelberechnung)."
    return (f"Im Rechner wählbar (geplantes Angebot): {_namen_liste([p['name'] for p in frei])} "
            "(Klinik enthält Pflege ohne Doppelberechnung). "
            f"{len(offen)} weitere Branchenpakete sind in Vorbereitung und nicht wählbar.")


def paket_abrechnung_zusatz():
    frei, offen = _paket_gruppen()
    if not frei:
        return "noch nicht buchbar"
    if not offen:
        return "sofern gebucht" if buchbar(TARIFE) else "geplantes Angebot zum Kundenstart"
    return f"geplantes Angebot; {len(frei)} zum Kundenstart vorgesehen, {len(offen)} in Vorbereitung"


def paket_zahlen_text():
    frei, offen = _paket_gruppen()
    if not frei:
        return "Branchenpakete auf einem gemeinsamen Rechenkern, noch nicht buchbar"
    if not offen:
        return ("Branchenpakete auf einem gemeinsamen Rechenkern"
                if buchbar(TARIFE)
                else "Branchenpakete auf einem gemeinsamen Rechenkern (geplantes Angebot zum Kundenstart)")
    return (f"Branchenpakete auf einem gemeinsamen Rechenkern "
            f"({len(frei)} zum Kundenstart vorgesehen, {len(offen)} in Vorbereitung)")

ROLLEN = [
    ("Betreiber", "BT", "Verwaltet Betriebe, Verträge und Abrechnungsangaben — derzeit ohne "
                        "Einsicht in Namen, Dienstpläne, Zeiten oder Abwesenheiten der Beschäftigten."),
    ("Organisationsleitung", "OL", "Richtet Betrieb, Einheiten, Dienstarten und Zugänge ein. "
                                   "Sieht alles im eigenen Betrieb."),
    ("Planer", "PL", "Plant, ändert Schichtfolgen und Dienstarten, genehmigt Anträge."),
    ("Sub-Planer", "SP", "Ändert Einsätze nur in der eigenen Einheit und genehmigt dort Anträge."),
    ("Mitarbeiter", "MA", "Sieht den eigenen Plan, stellt Urlaubsanträge und Tauschanfragen."),
    ("Betriebsrat", "BR", "Rein lesender Prüfzugang: Pläne, Personalliste, Nachweise und die "
                           "Mitbestimmungsangaben der Module."),
]

# Rotationsmuster für die Grafiken — 24 Tage, sechs Gruppen, Versatz vier
CYCLE = ["F"] * 5 + ["-"] * 2 + ["S"] * 5 + ["-"] * 2 + ["N"] * 5 + ["-"] * 5
GROUPS, STEP = 6, 4


def zustand(tag, versatz):
    return CYCLE[(tag - versatz) % 24]


# ════════════════════════════════════════════════════════════════════════════
# GRAFIKEN — dieselbe Regel wie in der Anwendung, als SVG gezeichnet
# ════════════════════════════════════════════════════════════════════════════

EPOCHE = datetime.date(2026, 1, 1)      # Startpunkt der Gruppe 1
WOCHENTAG = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]
KLASSE = {"F": "f", "S": "s", "N": "n", "-": "o"}
MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli",
          "August", "September", "Oktober", "November", "Dezember"]


# ── Crystal-Bausteine: Wochenplan, Zyklusleiste, Besetzung, Anträge (Beispieldaten) ────────────────────────────
# Alle Zahlen sind Beispieldaten und als solche gekennzeichnet; die Schichtfolge rechnet dieselbe Arithmetik wie die
# Anwendung (Zyklus 24 Tage, sechs Gruppen, Versatz vier Tage, Epoche 2026-01-01). Das Skript (assets/site.js) rechnet
# dieselben Tage nach, wenn die Woche gewechselt wird; ohne Skript steht die Woche über Silvester fertig im HTML.

IKONEN = {
    "kalender": '<path d="M4 7a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12"/><path d="M16 3v4"/><path d="M8 3v4"/><path d="M4 11h16"/><path d="M7 14h.013"/><path d="M10.01 14h.005"/><path d="M13.01 14h.005"/><path d="M16.015 14h.005"/><path d="M13.015 17h.005"/><path d="M7.01 17h.005"/><path d="M10.01 17h.005"/>',
    "zurueck": '<path d="M15 6l-6 6l6 6"/>',
    "weiter": '<path d="M9 6l6 6l-6 6"/>',
    "pfeil": '<path d="M5 12l14 0"/><path d="M13 18l6 -6"/><path d="M13 6l6 6"/>',
    "rotation": '<path d="M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4"/><path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"/>',
    "team": '<path d="M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0"/><path d="M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/><path d="M21 21v-2a4 4 0 0 0 -3 -3.85"/>',
    "antrag": '<path d="M9 5h-2a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-12a2 2 0 0 0 -2 -2h-2"/><path d="M9 5a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2"/><path d="M9 14l2 2l4 -4"/>',
    "haken": '<path d="M5 12l5 5l10 -10"/>',
    "warnung": '<path d="M12 9v4"/><path d="M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0"/><path d="M12 16h.01"/>',
}


def ikone(name, n=20):
    return (f'<svg width="{n}" height="{n}" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" '
            f'stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">{IKONEN[name]}</svg>')


SCHICHT_NAME = {"F": "Frühdienst", "S": "Spätdienst", "N": "Nachtdienst", "-": "Frei"}
PLAN_GRUPPEN = 6
PLAN_START = datetime.date(2026, 12, 28)   # Montag; die Woche über Silvester
KURZ_MONAT = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."]


def plan_bereich(start):
    """Wochenbereich als Text, z. B. „28. Dez. 2026 – 3. Jan. 2027“ (gleich dem Skript)."""
    ende = start + datetime.timedelta(days=6)
    if start.month == ende.month and start.year == ende.year:
        return f"{start.day}. \u2013 {ende.day}. {MONATE[ende.month - 1]} {ende.year}"
    von = f"{start.day}. {KURZ_MONAT[start.month - 1]}" + ("" if start.year == ende.year else f" {start.year}")
    return f"{von} \u2013 {ende.day}. {KURZ_MONAT[ende.month - 1]} {ende.year}"


def chip(code):
    zeichen = "\u2013" if code == "-" else code
    return (f'<span class="chip s{code}" title="{SCHICHT_NAME[code]}"><span aria-hidden="true">'
            f'{zeichen}</span><b class="sr">{SCHICHT_NAME[code]}</b></span>')


def plan_tabelle(start=PLAN_START):
    tage = [start + datetime.timedelta(days=i) for i in range(7)]
    kopf = "".join(f'<th scope="col"><span>{WOCHENTAG[d.weekday()]}</span>{d.day}</th>' for d in tage)
    zeilen = []
    for g in range(PLAN_GRUPPEN):
        zellen = "".join(
            f'<td>{chip(CYCLE[((d - EPOCHE).days - g * STEP) % 24])}</td>' for d in tage)
        zeilen.append(f'<tr><th scope="row"><i class="g g{g + 1}"></i>Gruppe {g + 1}</th>{zellen}</tr>')
    return (f'<table aria-label="Beispiel für einen rotierenden Dienstplan, sechs Gruppen">'
            f'<thead><tr><th scope="col">Gruppe</th>{kopf}</tr></thead><tbody>{"".join(zeilen)}</tbody></table>')


def plan_legende():
    return ('<ul class="legende" aria-label="Legende">' +
            "".join(f'<li>{chip(c)}{n}</li>' for c, n in (("F", "Früh"), ("S", "Spät"), ("N", "Nacht"), ("-", "Frei"))) +
            '</ul>')


def plan_karte():
    """Die Karte „Wochenplan“ mit dem Absatz oben rechts (eine der beiden vereinbarten Asymmetrien).
    Ohne Skript: fertige Woche als Tabelle, ohne Bedienknöpfe; das Skript blendet die Knöpfe ein und formt den Absatz."""
    sprung = "".join(
        f'<button type="button" class="btn btn-glas btn-klein" data-sprung="{w}">{t}</button>'
        for w, t in (("-10j", "−10 Jahre"), ("-4w", "−4 Wochen"), ("jahreswechsel", "Zum Jahreswechsel"),
                     ("+4w", "+4 Wochen"), ("+10j", "+10 Jahre"), ("heute", "Heute")))
    return f"""<section class="plan formkarte" id="wochenplan" data-plan="{PLAN_START.isoformat()}" aria-label="Wochenplan, Beispieldaten">
  <div class="platte" aria-hidden="true"></div>
  <div class="plan-kopf">
    <span class="medaille">{ikone("kalender", 22)}</span>
    <div class="plan-titel"><p class="plan-name">Wochenplan</p><p class="plan-bereich" id="plan-bereich" aria-live="polite">{plan_bereich(PLAN_START)}</p></div>
    <div class="plan-wechsel" hidden>
      <button type="button" class="rund" data-woche="-1" aria-label="Vorherige Woche">{ikone("zurueck")}</button>
      <button type="button" class="rund" data-woche="1" aria-label="Nächste Woche">{ikone("weiter")}</button>
    </div>
  </div>
  <div class="plan-tab" id="plan-tab" tabindex="0" role="group" aria-label="Wochenplan, bei Bedarf seitlich scrollbar">{plan_tabelle()}</div>
  {plan_legende()}
  <p class="klein plan-hinweis">Beispieldaten, erfunden. Rechenbeispiel: Zyklus 24 Tage, sechs Gruppen, Versatz vier Tage. Die Woche wechselt nur auf Ihre Eingabe.</p>
  <div class="plan-sprung" role="group" aria-label="Zeitraum wählen" hidden>{sprung}</div>
</section>"""


def zyklusleiste(vorsatz=""):
    """Der Zyklus von 24 Tagen als Leiste: fünf Tage Früh, zwei frei, fünf Spät, zwei frei, fünf Nacht, fünf frei.
    Text statt Ring; jede Strecke trägt Zahl und Name, die Farbe unterscheidet nichts allein."""
    teile = [("F", 5, "Früh"), ("-", 2, "frei"), ("S", 5, "Spät"), ("-", 2, "frei"), ("N", 5, "Nacht"), ("-", 5, "frei")]
    li = "".join(f'<li class="z{c} n{n}"><span>{n} × {t}</span></li>' for c, n, t in teile)
    return (f'<figure class="zyklus"><ol class="zyklus-leiste" aria-label="Zyklus von 24 Tagen">{li}</ol>'
            f'<figcaption>{vorsatz}Zyklus von 24 Tagen; sechs Gruppen beginnen je vier Tage später. '
            f'F steht für Frühdienst, S für Spätdienst und N für Nachtdienst.</figcaption></figure>')


# Beispieldaten Besetzung: Standort -> (Früh, Spät, Nacht) als (Ist, Soll)
BESETZUNG = [("Standort Nord", [(3, 3), (2, 2), (2, 2)]),
             ("Standort Mitte", [(3, 3), (1, 2), (2, 2)]),
             ("Standort Süd", [(3, 3), (2, 2), (1, 2)])]


def besetzung_karte(demo=False):
    ist = sum(i for _, z in BESETZUNG for i, _ in z)
    soll = sum(s for _, z in BESETZUNG for _, s in z)
    zeilen = []
    for ort, z in BESETZUNG:
        zellen = []
        for (i, s), schicht in zip(z, ("Früh", "Spät", "Nacht")):
            if i >= s:
                status = f'<span class="status ok">{ikone("haken", 14)}besetzt</span>'
            else:
                status = f'<span class="status kritisch">{ikone("warnung", 14)}unterbesetzt, {s - i} fehlt</span>'
            zellen.append(f'<td data-label="{schicht}"><span class="zahl">{i} von {s}</span>{status}</td>')
        luecke = " data-luecke" if any(i < s for i, s in z) else ""
        zeilen.append(f'<tr{luecke}><th scope="row">{ort}</th>{"".join(zellen)}</tr>')
    filter_ = ('<p class="besetzung-filter" hidden><label><input type="checkbox" id="nur-luecken"> Nur Standorte mit offenen Plätzen zeigen</label></p>'
               if demo else "")
    return f"""<section class="besetzung formkarte" id="besetzung" aria-labelledby="bes-titel">
  <div class="platte" aria-hidden="true"></div>
  <h3 id="bes-titel">{ist} von {soll} Plätzen besetzt</h3>
  <p class="klein">Beispieldaten, erfunden: Dienstag, 29. Dezember 2026, Soll und Ist je Schicht.</p>
  {filter_}
  <div class="tabelle-w" tabindex="0" role="group" aria-label="Besetzung, bei Bedarf seitlich scrollbar"><table class="besetzung-tab">
    <thead><tr><th scope="col">Standort</th><th scope="col">Früh</th><th scope="col">Spät</th><th scope="col">Nacht</th></tr></thead>
    <tbody>{"".join(zeilen)}</tbody></table></div>
  <p class="klein">{soll - ist} Plätze sind offen. Eine Unterbesetzung zeigt CENTRIC mit Zahl und Text, nicht nur mit Farbe.</p>
</section>"""


# Beispieldaten Anträge (erfundene Personen): Kurzname, Name, Art und Datum, Text, Hinweis
ANTRAEGE = [("AB", "Anna Beispiel", "Urlaub · 23.–24. Dez.", "Anna Beispiel beantragt zwei freie Tage am 23. und 24. Dezember.",
             "Prüfen Sie die verbleibende Besetzung im Frühdienst."),
            ("BM", "Ben Muster", "Diensttausch · 19. Dez.", "Ben Muster möchte am 19. Dezember den Frühdienst mit Clara Probe tauschen.",
             "Prüfen Sie vorher Ruhezeiten und Qualifikationen beider Personen."),
            ("CP", "Clara Probe", "Freiwunsch · 30. Dez.", "Clara Probe wünscht sich den 30. Dezember dienstfrei.",
             "Prüfen Sie die bereits geplanten Spät- und Nachtdienste.")]


def antrag_aktion(i):
    """Nur auf der Beispielseite: Entscheidung im Beispiel, rein im Browser, nichts wird gespeichert oder gesendet.
    Ohne Skript bleibt der Block verborgen."""
    return (f'<div class="antrag-aktion" hidden><button type="button" class="btn btn-primary btn-klein" data-entscheid="genehmigt" data-nr="{i}">Im Beispiel genehmigen</button> '
            f'<button type="button" class="btn btn-glas btn-klein" data-entscheid="abgelehnt" data-nr="{i}">Im Beispiel ablehnen</button> '
            f'<button type="button" class="btn btn-glas btn-klein" data-entscheid="offen" data-nr="{i}">Zurücksetzen</button></div>'
            f'<p class="antrag-status klein" role="status" data-status="{i}"></p>')


def antraege_karte(demo=False):
    liste = "".join(
        f'<li><button type="button" class="antrag" data-antrag="{i}" aria-pressed="{"true" if i == 0 else "false"}" '
        f'aria-controls="antrag-detail-{i}"><span class="avatar" aria-hidden="true">{k}</span>'
        f'<span class="antrag-text"><b>{n}</b><small>{a}</small></span>{ikone("weiter", 18)}</button></li>'
        for i, (k, n, a, _, _) in enumerate(ANTRAEGE))
    detail = "".join(
        f'<article class="antrag-detail" id="antrag-detail-{i}"{"" if i == 0 else " data-spaeter"}>'
        f'<h4>{n}</h4><p>{t}</p><p>{h}</p>{antrag_aktion(i) if demo else ""}</article>'
        for i, (_, n, _, t, h) in enumerate(ANTRAEGE))
    return f"""<section class="antraege" id="antraege" aria-labelledby="antr-titel" data-antraege>
  <h3 id="antr-titel">Anträge: {len(ANTRAEGE)} offen</h3>
  <p class="klein">Beispieldaten, erfundene Personen. Wählen Sie einen Antrag mit Maus, Tastatur oder Berührung.</p>
  <div class="antr-raster">
    <div class="antr-liste formkarte"><div class="platte" aria-hidden="true"></div>
      <ul>{liste}</ul><span class="antr-pfeil" aria-hidden="true">{ikone("pfeil", 22)}</span></div>
    <div class="antr-details" aria-live="polite">{detail}</div>
  </div>
</section>"""

def _svg_n(v):
    """Kompakte SVG-Zahl ohne unnötige Nachkommastellen."""
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return "0" if s == "-0" else s


def plan_strip(days=28, w=520, dark=False, def_id=None, ref_id=None):
    """Der ausgerollte Plan: sechs Gruppen, ein Versatz von vier Tagen.

    Die Marken tragen Klassen statt fester Farben — so nimmt der Bogen die
    Werte der Fläche an, auf der er liegt (Nacht oder Papier).
    Je Klasse wird ein einzelnes <path>-Element erzeugt statt 144 <rect>-Knoten.
    Mit def_id/ref_id teilt eine Seite denselben Bogen via <use> ohne Byte-Verdopplung.
    """
    pitch, rp, mh, mw = w / days, 22.0, 15.0, 9.2
    h = rp * GROUPS + 8
    kopf = (f'<svg class="plan-svg" viewBox="0 0 {w} {h:.0f}" width="100%" role="img" '
            f'aria-label="Schichtplan: sechs Gruppen, jede um vier Tage versetzt">')
    if ref_id:
        return f'{kopf}<use href="#{ref_id}"/></svg>'
    r = mw / 2
    s = mh - mw
    pfade = {}
    reihenfolge = []
    rs, mws, ss = _svg_n(r), _svg_n(mw), _svg_n(s)
    for g in range(GROUPS):
        y = 12 + g * rp
        ys = _svg_n(y - mh / 2 + r)
        for d in range(days):
            k = KLASSE[zustand(d, g * STEP)]
            if k not in pfade:
                pfade[k] = []
                reihenfolge.append(k)
            xs = _svg_n(d * pitch + (pitch - mw) / 2)
            pfade[k].append(f"M{xs} {ys}a{rs} {rs} 0 0 1 {mws} 0v{ss}a{rs} {rs} 0 0 1 -{mws} 0z")
    innen = "".join(f'<path class="{k}" d="{"".join(pfade[k])}"/>' for k in reihenfolge)
    if def_id:
        innen = f'<g id="{def_id}">{innen}</g>'
    return f'{kopf}{innen}</svg>'


# ── Marke (Crystal 1.5) ────────────────────────────────────────────────────
# Alle fünf kanonischen Original-SVGs der Marke Crystal 1.5 aus referenz/marke/
# liegen unverändert unter assets/marke/ (keine Nachzeichnung, kein CSS-Filter).
# Helle Fläche im hellen Modus: centric15-logo.svg (kompakt <= 360px: centric15-icon.svg);
# dunkle Fläche im hellen Modus: centric15-inverse.svg;
# Midnight Amber: amber-inverse.svg (kompakt <= 360px: amber-icon.svg).
MARKE_DATEIEN = [
    "centric15-logo.svg",
    "centric15-icon.svg",
    "centric15-inverse.svg",
    "amber-inverse.svg",
    "amber-icon.svg",
]
MARKE_B, MARKE_H = 410, 100


def marke(size=28, alt="CENTRIC", kompakt_mobil=False):
    """Crystal-1.5-Marke (Icon + Wortmarke in einer SVG-Datei, kein doppeltes C).
    `alt=""`, wenn der umgebende Verweis den Namen schon trägt (aria-label)."""
    b = round(size * MARKE_B / MARKE_H, 1)
    teile = [
        f'<span class="wortmarke">',
        f'<img class="marke-voll wm-hell" src="assets/marke/centric15-logo.svg" alt="{alt}" '
        f'width="{b}" height="{size}">',
        f'<img class="marke-voll wm-dunkel" src="assets/marke/amber-inverse.svg" alt="{alt}" '
        f'width="{b}" height="{size}">',
    ]
    if kompakt_mobil:
        teile.extend([
            f'<img class="marke-kompakt wm-hell" src="assets/marke/centric15-icon.svg" alt="" '
            f'width="{size}" height="{size}">',
            f'<img class="marke-kompakt wm-dunkel" src="assets/marke/amber-icon.svg" alt="" '
            f'width="{size}" height="{size}">',
        ])
    teile.append('</span>')
    return "".join(teile)


# ── Schrift (Crystal 1.5) ──────────────────────────────────────────────────
# Geist (OFL 1.1), lokal: eine variable Datei, Gewicht 100 bis 900; byte-gleich zur Schrift der App
# (src/crystal15/Geist.woff2 auf dem Crystal-Zweig der App) und zum Designpaket. Der Lizenztext reist mit
# (assets/fonts/Geist-OFL.txt). Rückfall: Systemschrift (--schrift).
SCHRIFTEN = [("Geist.woff2", "100 900")]


def schrift_css(einbetten=False):
    import base64
    o = []
    for datei, gewicht in SCHRIFTEN:
        if einbetten:
            roh = open(os.path.join(ASSETS_QUELLE, "fonts", datei), "rb").read()
            src = ("url(data:font/woff2;base64,%s) format('woff2')"
                   % base64.b64encode(roh).decode())
        else:
            src = f"url(fonts/{datei}) format('woff2')"
        o.append(f"@font-face{{font-family:Geist;src:{src};font-weight:{gewicht};"
                 f"font-style:normal;font-display:swap}}")
    return "\n".join(o)


# ════════════════════════════════════════════════════════════════════════════
# LAYOUT
# ════════════════════════════════════════════════════════════════════════════

NAV = [("funktionen.html", "Funktionen"), ("branchen.html", "Branchen"),
       ("preise.html", "Preise"), ("sicherheit.html", "Sicherheit"),
       ("wissen.html", "Wissen"), ("ueber-uns.html", "Über uns")]

FOOTER = [
    ("Produkt", [("funktionen.html", "Funktionen"), ("branchen.html", "Branchen"),
                 ("preise.html", "Preise"), ("preise.html#rechner", "Preisrechner"),
                 ("sicherheit.html", "Sicherheit")]),
    ("Unternehmen", [("ueber-uns.html", "Über uns"), ("wissen.html", "Wissen"),
                     ("kontakt.html", "Kontakt"), ("kontakt.html#demo", "Vorführung anfragen"),
                     ("ueber-uns.html#arbeiten", "Arbeiten bei uns")]),
    ("Hilfe", [("faq.html", "Häufige Fragen"), ("funktionen.html#einrichtung", "Einrichtung"),
               ("kontakt.html#support", "Support"), ("kontakt.html#av", "AV-Unterlagen"),
               ("wissen.html", "Leitfäden")]),
    ("Rechtliches", [("impressum.html", "Impressum"), ("datenschutz.html", "Datenschutz"),
                     ("agb.html", "AGB"), ("sicherheit.html#av", "AV-Vertrag (AVV)"),
                     ("barrierefreiheit.html", "Barrierefreiheit"),
                     ("datenschutz.html#cookies", "Cookies")]),
]


# Der Weg in die Anwendung. Die Anwendung wertet beim Aufruf weder einen
# Anker (#…) noch einen Pfad für die Anmeldung aus: Ohne Sitzung zeigt ihr
# Einstieg (src/main.jsx) die Anmeldung mit dem Zugangscode, egal mit welchem
# Anker sie geöffnet wird. Ausgewertet wird nur `?ansicht=` (src/verknuepfung.js,
# PWA-Verknüpfungen) — für die Anmeldung nicht nötig. Deshalb führt jeder
# Verweis auf die Startadresse der Anwendung, ohne Anker.
# Einen Knopf „Testen“ gibt es nicht: Der öffentliche Selbststart und der
# Demozugang der Anwendung sind abgeschaltet (CENTRIC_SELBSTSTART und
# CENTRIC_DEMO nicht gesetzt, deploy/compose.yml). Einen Testzugang fragt man
# über das Kontaktformular an.
APP_EINSTIEG = APP + "/"
# S3-08: Optionale Allowlist-Übergabeparameter (?anliegen=/?tarif=/?demo=1) an APP_EINSTIEG ohne Preis-/Buchungszwang.
# Standardmäßig aus (DIST-SHA256 und website-quelle.test.js bleiben byte-identisch bei APP_EINSTIEG).
APP_EINSTIEG_ANLIEGEN_ALLOWLIST = ("vorfuehrung", "testzugang", "angebot", "av", "support", "kontakt")
APP_EINSTIEG_TARIF_ALLOWLIST = ("basis", "pro", "enterprise", "corporate", "individual")
APP_UEBERGABE_AKTIV = os.environ.get("CENTRIC_WEBSITE_APP_UEBERGABE", "0").strip() == "1" or "--app-uebergabe" in sys.argv


def app_einstieg_url(anliegen=None, tarif=None, demo=False):
    """Baut einen sicheren APP_EINSTIEG-Link mit strengen Allowlist-Query-Parametern (ohne Preis-/Buchungszwang)."""
    params = []
    if isinstance(anliegen, str) and anliegen in APP_EINSTIEG_ANLIEGEN_ALLOWLIST:
        params.append(f"anliegen={anliegen}")
    if isinstance(tarif, str) and tarif in APP_EINSTIEG_TARIF_ALLOWLIST:
        params.append(f"tarif={tarif}")
    if demo is True:
        params.append("demo=1")
    return f"{APP_EINSTIEG}?{'&'.join(params)}" if params else APP_EINSTIEG


def app_einstieg_href(anliegen=None, tarif=None, demo=False):
    return app_einstieg_url(anliegen=anliegen, tarif=tarif, demo=demo).replace("&", "&amp;")

# Sachlicher Hinweis vor der Markteinführung — auf jeder Seite unter dem Kopf.
HINWEIS_VORABFASSUNG = ("<strong>Geplantes Angebot zum Kundenstart:</strong> Kostenpflichtige Online-Buchung "
                        "ist derzeit deaktiviert. Die Preisangaben dienen der Vorabinformation vor Vertragsschluss.")

THEMA_KNOPF = ('<button class="thema-knopf" id="thema-knopf" type="button" hidden '
               'aria-label="Darstellung: wie System">'
               # Drei Zeichen, eines sichtbar (style.css): Kontrast = wie System, Sonne = hell, Mond = dunkel (Tabler Outline).
               '<svg class="tk-system" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
               '<path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"/><path d="M12 17a5 5 0 0 0 0 -10v10"/></svg>'
               '<svg class="tk-hell" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
               '<path d="M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0"/>'
               '<path d="M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7"/></svg>'
               '<svg class="tk-dunkel" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
               '<path d="M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454l0 .008"/></svg></button>')


def kopf_markup(nav):
    return f"""<header class="kopf">
  <div class="wrap kopf-in">
    <a class="marke" href="index.html" aria-label="CENTRIC — Startseite">{marke(28, alt="", kompakt_mobil=True)}</a>
    <nav class="nav" id="nav" aria-label="Hauptnavigation">{nav}</nav>
    <div class="kopf-akt">
      {THEMA_KNOPF}
      <a class="btn btn-primary btn-kopf" href="{APP_EINSTIEG}">Anmelden</a>
      <button class="burger" id="burger" type="button" aria-expanded="false" aria-controls="nav"
              aria-label="Navigation öffnen"><span></span><span></span></button>
    </div>
  </div>
</header>
<aside class="hinweis-band" aria-label="Hinweis zur Vorabfassung"><div class="wrap">{HINWEIS_VORABFASSUNG}</div></aside>"""


def fuss_markup(cols):
    return f"""<footer class="fuss">
  <div class="wrap">
    <div class="fuss-oben">
      <div class="fuss-marke">
        {marke(32)}
        <p>Dienstplanung für rotierende Schichtbetriebe. Der Plan wird gerechnet,
           nicht ausgerollt: vorwärts wie rückwärts, ohne Jahresgrenze.</p>
        <address class="fuss-adr">CENTRIC Dienstplanung<br>Rinat Schmidt (Einzelunternehmen)<br>Berliner Straße 49<br>64839 Münster<br>
           <a href="mailto:info@centric-dienstplanung.de">info@centric-dienstplanung.de</a></address>
      </div>
      <div class="fuss-spalten">{cols}</div>
    </div>
    <div class="fuss-unten">
      <p>© 2026 CENTRIC Dienstplanung — Rinat Schmidt</p>
      <p>App ohne Tracker, Website derzeit ohne Werbe-Cookies (optional nur nach Einwilligung), Server in der EU.</p>
      <a class="fuss-einstellungen" href="datenschutz.html#cookies" data-consent-open>Datenschutzeinstellungen</a>
    </div>
  </div>
</footer>"""


def fuss_spalten():
    return "".join(
        '<div><h2>' + name + '</h2><ul>' +
        "".join(f'<li><a href="{h}">{t}</a></li>' for h, t in links) + '</ul></div>'
        for name, links in FOOTER)


def seiten_adresse(slug):
    """Die eine verbindliche Adresse einer Seite (canonical und sitemap.xml).

    Die Startseite ist unter "/" und "/index.html" erreichbar; verbindlich ist "/".
    """
    return f"{WEBSITE}/" if slug == "index.html" else f"{WEBSITE}/{slug}"


def kopf_adressen(slug):
    """canonical und og:url; die Fehlerseite bekommt stattdessen noindex.

    Auf der Startseite zusätzlich Schema.org "WebSite" mit Name, Adresse und
    Sprache — nur Angaben, die ohnehin auf der Seite stehen. Der Block ist
    reine Datenauszeichnung und wird nicht ausgeführt.
    """
    if slug == "danke.html":
        return '<meta name="robots" content="noindex, follow">\n<meta name="referrer" content="no-referrer">'
    if slug in ("404.html", "demo.html"):
        return '<meta name="robots" content="noindex">'
    adresse = seiten_adresse(slug)
    zeilen = [f'<link rel="canonical" href="{adresse}">',
              f'<meta property="og:url" content="{adresse}">']
    if slug == "index.html":
        daten = {"@context": "https://schema.org", "@type": "WebSite",
                 "name": "CENTRIC", "url": adresse, "inLanguage": "de"}
        zeilen.append('<script type="application/ld+json">%s</script>'
                      % json.dumps(daten, ensure_ascii=False))
    return "\n".join(zeilen)


def layout(slug, title, desc, body, hero_dark=False):
    aktiv = ' aria-current="page"'
    nav = "".join(
        '<a href="%s"%s>%s</a>' % (h, aktiv if h == slug else "", t)
        for h, t in NAV)
    farbe = CRYSTAL
    kopf_meta_extra = (
        f'<link rel="icon" href="assets/favicon-32.png" sizes="32x32" type="image/png">'
        f'<link rel="icon" href="assets/favicon-16.png" sizes="16x16" type="image/png">'
        f'<link rel="apple-touch-icon" href="assets/apple-touch-icon.png" sizes="180x180">'
        f'<link rel="manifest" href="manifest.webmanifest">'
        if slug == "index.html" else ""
    )
    return f"""<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="{farbe["hell"]["grund"]}" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="{farbe["dunkel"]["grund"]}" media="(prefers-color-scheme: dark)">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:type" content="website">
<meta property="og:locale" content="de_DE">
<meta property="og:site_name" content="CENTRIC">
<meta property="og:image" content="{WEBSITE}/assets/vorschau.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="CENTRIC — Dienstplanung für rotierende Schichtbetriebe">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{desc}">
<meta name="twitter:image" content="{WEBSITE}/assets/vorschau.png">
<meta name="twitter:image:alt" content="CENTRIC — Dienstplanung für rotierende Schichtbetriebe">
{kopf_adressen(slug)}
<link rel="icon" href="assets/marke/centric15-icon.svg" type="image/svg+xml">
<link rel="icon" href="assets/marke/amber-icon.svg" type="image/svg+xml" media="(prefers-color-scheme: dark)">
{kopf_meta_extra}
<link rel="preload" href="assets/fonts/Geist.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="assets/style.css">
<link rel="stylesheet" href="assets/optik.css">
<script src="assets/thema.js"></script>
</head>
<body{' class="start"' if slug == "index.html" else ""}>
<div class="horizont" aria-hidden="true"></div>
<a class="skip" href="#inhalt">Zum Inhalt springen</a>

{kopf_markup(nav)}

<main id="inhalt" tabindex="-1">
{body}
</main>

{fuss_markup(fuss_spalten())}

<script src="assets/site.js" defer></script>
<script src="assets/optik.js" defer></script>
<script src="assets/ads-config.js" defer></script>
<script src="assets/consent-ads.js" defer></script>
</body>
</html>
"""


# Bausteine ------------------------------------------------------------------
# Die Seite folgt dem Aufbau eines Planbogens: links eine schmale Spalte für
# die Beschriftung, rechts das Feld. Dazwischen läuft eine durchgehende
# Haarlinie. Es gibt keine schwebenden Karten und keine runden Ecken — rund
# ist auf dieser Seite ausschließlich eine Schicht.

DUNKLE_ABSCHNITTE = ("sect-dunkel", "sect-nacht", "sect-cta")


def sect(inner, cls="", ident=""):
    i = f' id="{ident}"' if ident else ""
    # Midnight-Bänder tragen die Rolle der Seitenleiste
    if any(k in cls for k in DUNKLE_ABSCHNITTE):
        cls += " dunkel"
    return f'<section class="sect {cls}"{i}><div class="wrap">{inner}</div></section>'



def kopfzeile(eyebrow, h, lead="", tag="h2"):
    """Kopf eines Abschnitts: Überschrift und Vorspann. `eyebrow` ist der frühere Kleintitel über der Überschrift;
    er wird nicht mehr gedruckt (doppelte Überschrift, Hallmark 54), die Aufrufe bleiben unverändert."""
    l = f'<p class="lead">{lead}</p>' if lead else ""
    return f'<div class="sect-kopf"><{tag}>{h}</{tag}>{l}</div>'


def karten(items, cls="feld-3", tag="h3"):
    """Zellen eines Rasters, durch Linien getrennt — keine schwebenden Karten."""
    o = []
    for it in items:
        li = ("<ul class='tick'>" + "".join(f"<li>{x}</li>" for x in it["punkte"]) + "</ul>"
              ) if it.get("punkte") else ""
        o.append(f'<article class="zelle"><{tag}>{it["h"]}</{tag}>'
                 f'<p>{it["t"]}</p>{li}</article>')
    return f'<div class="{cls}">' + "".join(o) + "</div>"


def faq_liste(paare):
    return '<div class="faq">' + "".join(
        f'<details><summary><span>{q}</span></summary><div class="faq-a">{a}</div></details>'
        for q, a in paare) + "</div>"


# Referenzbereich (Beschluss 102, Option D): echte Kundenstimmen, freigegebene Logos, Fallstudien, nachgewiesene
# Zeitersparnis und Prozessverbesserungen, anonymisierte Pilotergebnisse. Die Liste ist LEER, solange keine geeigneten
# Referenzen mit dokumentierter Zustimmung vorliegen; dann erscheint kein Abschnitt. Nie Beispiele oder erfundene Werte.
# Eintrag: {"art": "bewertung", "von": "…", "branche": "…", "text": "…",
#           "zustimmung": {"am": "JJJJ-MM-TT", "beleg": "Fundstelle des Nachweises, außerhalb des Repositorys"},
#           "logo": "data:image/png;base64,…" (freiwillig, nur freigegebene Logos)}
REFERENZ_ARTEN = {"bewertung": "Kundenstimme", "fallstudie": "Fallstudie", "zeitersparnis": "Nachgewiesene Zeitersparnis",
                  "prozess": "Prozessverbesserung", "pilot": "Ergebnis aus der Pilotphase (anonymisiert)"}
REFERENZEN = []


def referenz_abschnitt(eintraege=None):
    """Der Abschnitt auf der Startseite; ohne Einträge leer. Ein Eintrag ohne dokumentierte Zustimmung bricht den Bau ab."""
    eintraege = REFERENZEN if eintraege is None else eintraege
    if not eintraege:
        return ""
    zellen = []
    for r in eintraege:
        z = r.get("zustimmung") or {}
        if (r.get("art") not in REFERENZ_ARTEN or not r.get("von") or not r.get("text") or not z.get("beleg")
                or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", z.get("am") or "")):
            raise SystemExit("Referenz ohne Art, Herkunft, Text oder dokumentierte Zustimmung: " + str(r.get("von")))
        logo = r.get("logo")
        if logo and not logo.startswith("data:image/"):
            raise SystemExit("Referenzlogo nur eingebettet (data:image/…): " + r["von"])
        e = lambda t: str(t).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
        bild = f'<img src="{e(logo)}" alt="Logo {e(r["von"])}" height="40">' if logo else ""
        branche = f', {e(r["branche"])}' if r.get("branche") else ""
        zellen.append(f'<article class="zelle">{bild}<h3>{REFERENZ_ARTEN[r["art"]]}</h3>'
                      f'<p>{e(r["text"])}</p><p class="klein">{e(r["von"])}{branche}</p></article>')
    return sect(kopfzeile("Referenzen", "Erfahrungen aus Betrieben") + f'<div class="feld-3">{"".join(zellen)}</div>',
                ident="referenzen")


def cta(titel="Sehen Sie Ihren eigenen Plan gerechnet",
        text="Geplantes Angebot zum Kundenstart — kostenpflichtige Online-Buchung ist derzeit deaktiviert. "
             "Eine Vorführung oder einen Testzugang fragen Sie über das Kontaktformular an."):
    return f"""<section class="sect sect-cta dunkel">
  <div class="wrap">
    <div class="cta">
      <div class="cta-text"><h2>{titel}</h2><p>{text}</p></div>
      <div class="cta-akt">
        <a class="btn btn-primary btn-gross" href="kontakt.html#demo">Vorführung anfragen</a>
      </div>
    </div>
  </div>
</section>"""


# ════════════════════════════════════════════════════════════════════════════
# SEITEN
# ════════════════════════════════════════════════════════════════════════════

# Die drei Regler des Preisrechners (PREISARCHITEKTUR 2027, kundenweite MA-Zählung).
RINGE = [
    dict(id="mitarbeiter", titel="Aktive Mitarbeitende gesamt", einheit="Mitarbeitende", einzahl="Mitarbeitender",
         min=1, max=600, schritt=1, wert=20),
    dict(id="standorte", titel="Standorte", einheit="Standorte", einzahl="Standort",
         min=1, max=15, schritt=1, wert=1),
    dict(id="planer", titel="Planer-Zugänge", einheit="Zugänge", einzahl="Zugang",
         min=1, max=20, schritt=1, wert=2),
]


def ring_felder():
    """Die Regler des Preisrechners als Behälter; das Skript zeichnet hinein."""
    o = []
    for r in RINGE:
        o.append(
            f'<div class="feld ringfeld">'
            f'<span class="ring-lab" id="lab-{r["id"]}">{r["titel"]}</span>'
            f'<div class="ring" id="ring-{r["id"]}" data-min="{r["min"]}" '
            f'data-max="{r["max"]}" data-schritt="{r["schritt"]}" '
            f'data-wert="{r["wert"]}" data-einheit="{r["einheit"]}" '
            f'data-einzahl="{r["einzahl"]}" '
            f'data-lab="lab-{r["id"]}"></div></div>')
    return "".join(o)


def paket_schalter():
    """Branchenpakete als Schalter — nur Pakete im Zustand 5, gruppiert nach Kategorie."""
    gruppen = []
    offen_anz = 0
    for kat, kat_name, liste in paket_kategorien_gruppen(nur_buchbar=False):
        schalter = []
        offen = []
        for p in liste:
            if not paket_buchbar(p):
                offen.append(p["name"])
                offen_anz += 1
                continue
            anr = zahl(paket_info(p["id"]).get("anrechnung"))
            anr_attr = f' data-anrechnung="{anr:g}"' if anr is not None else ""
            schalter.append(
                f'<label class="check"><input type="checkbox" name="paket" '
                f'value="{p["id"]}" data-preis="{paket_preis(p)}" data-kat="{kat}"{anr_attr}>'
                f'<span class="check-feld"><b>{p["name"]}</b>'
                f'<em>+{euro(paket_preis(p))}</em></span></label>')
        if schalter:
            hin = f' <span class="klein">In Vorbereitung: {_namen_liste(offen)}.</span>' if offen else ""
            gruppen.append(f'<div class="pk-kat"><strong>{kat_name}</strong><div class="checks">{"".join(schalter)}</div>{hin}</div>')
        elif offen:
            gruppen.append(f'<p class="klein"><strong>{kat_name}:</strong> In Vorbereitung – noch nicht buchbar ({_namen_liste(offen)}).</p>')
    if not any('name="paket"' in g for g in gruppen):
        return ('<p class="klein">Branchenpakete: noch nicht buchbar. '
                'Sie sind im Preisrechner nicht w\u00e4hlbar und nicht Teil der Rechnung.</p>')
    return "".join(gruppen)


def addon_schalter():
    """Optionale Add-ons mit Preis aus preise.json (dediziert nach Angebot bleibt draußen)."""
    items = []
    for k in ("branding", "spezialberichte", "sso"):
        a = ADDONS_BLOCK.get(k)
        pr = zahl(a.get("preis")) if isinstance(a, dict) else None
        if pr is None:
            continue
        ab = ' data-ab="1"' if a.get("abPreis") else ""
        items.append(
            f'<label class="check"><input type="checkbox" name="addon" value="{a.get("id", k)}" '
            f'data-preis="{pr:g}"{ab}><span class="check-feld"><b>{a.get("name", k)}</b>'
            f'<em>{"ab " if a.get("abPreis") else ""}+{euro(pr)}</em></span></label>')
    return f'<div class="checks">{"".join(items)}</div>' if items else ""


def intelligence_optionen():
    opts = ['<option value="">Ohne Intelligence</option>']
    for t in INTEL_BLOCK.get("liste", []):
        if not isinstance(t, dict) or not t.get("id"):
            continue
        pr = zahl(t.get("preis"))
        if pr is None:
            continue
        kurz = f' — {t["kurz"]}' if t.get("kurz") else ""
        lab = f'{t.get("name", t["id"])}{kurz} ({"ab " if t.get("abPreis") else ""}{euro_de(pr)}/Mon.'
        einh = zahl(t.get("credits")) if zahl(t.get("credits")) is not None else zahl(t.get("einheiten"))
        if einh is not None:
            lab += ", " + f'{int(einh):,}'.replace(",", ".") + " Credits"
        lab += ")"
        anf = ' data-anfrage="1"' if t.get("aufAnfrage") else ""
        opts.append(f'<option value="{t["id"]}" data-preis="{pr:g}"{anf}>{lab}</option>')
    return "".join(opts)


def support_optionen():
    opts = []
    for s in SUPPORT_BLOCK.get("liste", []):
        if not isinstance(s, dict) or not s.get("id"):
            continue
        pr = zahl(s.get("preis"))
        if pr is None:
            continue
        inaktiv = s.get("aktiv") is False
        lab = f'{s.get("name", s["id"])} ({euro_de(pr)}/Mon.' + (", noch nicht aktiv" if inaktiv else "") + ")"
        opts.append(f'<option value="{s["id"]}" data-preis="{pr:g}"{" disabled" if inaktiv else ""}>{lab}</option>')
    return "".join(opts)


def einrichtung_optionen():
    e = block("einrichtung")
    opts = []
    for key, label, praefix in (
        ("selbst", "Selbsteinrichtung", ""),
        ("basis", "Einrichtung Basis", ""),
        ("business", "Einrichtung Business", ""),
        ("enterpriseAb", "Einrichtung Enterprise", "ab "),
        ("corporateAb", "Einrichtung Corporate", "ab "),
        ("individualAb", "Einrichtung Individual", "ab "),
    ):
        ev = zahl(e.get(key))
        if ev is not None:
            opts.append(f'<option value="{key}" data-preis="{ev:g}">{label} ({praefix}{euro_de(ev)} einmalig)</option>')
    return "".join(opts)


TEASER_STUFEN = (" · ".join(f'{x["name"]} {euro_de(x["grund"])}' for x in STUFEN if x["grund"] is not None)
                 + (f" · Individual ab {euro_de(INDIVIDUAL_AB)}" if INDIVIDUAL_AB is not None else "")
                 + " netto/Monat" + (f" ({TARIF_KENNZ})" if TARIF_KENNZ else ""))

_BUCHBARE_PAKETE = [p for p in PAKETE if paket_buchbar(p)]
_GEPLANTE_PAKETE = [p for p in PAKETE if not paket_buchbar(p)]
_HERO_PAKETE = _BUCHBARE_PAKETE or PAKETE[:4]
_HERO_TITEL = (f"Ein Rechenkern, {_wort_zahl(len(_BUCHBARE_PAKETE))} Branchenpakete"
               if _BUCHBARE_PAKETE else "Ein Rechenkern, Branchenpakete in Vorbereitung")

seiten = {}

# ── Startseite ──────────────────────────────────────────────────────────────
seiten["index.html"] = dict(
    title="CENTRIC — Dienstplanung für rotierende Schichtbetriebe",
    desc="CENTRIC speichert Zyklus und Startpunkt jeder Gruppe statt fester Jahrespläne und "
         "rechnet jeden Tag. Für Sicherheitsdienste, Pflege, Klinik und Industrie.",
    body=f"""
<section class="hero">
  <div class="wrap">
    <div class="hero-text">
      <h1>Ihr Dienstplan endet nicht im Dezember.</h1>
      <p class="lead">Legen Sie die Schichtfolge einmal fest. CENTRIC führt sie über den
        Jahreswechsel fort und zeigt, wo im Team noch jemand fehlt.</p>
      <div class="hero-akt">
        <a class="btn btn-primary btn-gross" href="kontakt.html#demo">Vorführung anfragen</a>
        <a class="link-pfeil" href="funktionen.html">Funktionen ansehen</a>
      </div>
    </div>
    <div class="hero-branchen">
      <p class="hb-titel">{_HERO_TITEL}</p>
      <ul>{"".join(f'<li><a href="branchen.html#{p["id"]}">{p["name"]}</a><span>{re.sub(r"\s*\([^)]*\)", "", p["kurz"].split(";")[0]).split(",")[0]}</span></li>' for p in _HERO_PAKETE)}</ul>
      <p class="hb-fuss">{paket_status_kurz()}</p>
    </div>
    {plan_karte()}
    <nav class="streifen formkarte" aria-label="Beispielansichten">
      <div class="platte" aria-hidden="true"></div>
      <a href="wissen-rotation.html"><span class="medaille">{ikone("rotation", 24)}</span><span><b>Schichtrotation</b><small>Zyklen über Jahre fortführen</small></span>{ikone("weiter", 17)}</a>
      <a href="funktionen.html#besetzung"><span class="medaille">{ikone("team", 24)}</span><span><b>Besetzung</b><small>Lücken frühzeitig erkennen</small></span>{ikone("weiter", 17)}</a>
      <a href="funktionen.html#antraege"><span class="medaille">{ikone("antrag", 24)}</span><span><b>Anträge</b><small>Urlaub und Tausch verwalten</small></span>{ikone("weiter", 17)}</a>
    </nav>
  </div>
</section>

{sect(kopfzeile("Das Problem", "Schichtplanung scheitert selten am Planen",
                "Sie scheitert an dem, was danach kommt: an der Krankmeldung um sechs Uhr "
                "morgens, am abgelaufenen Nachweis, an der Ruhezeit, die niemand nachgerechnet "
                "hat, und an der Frage, wer im März nächsten Jahres eigentlich Nachtdienst hat.") +
      karten([
          dict(icon="warn", h="Der Plan endet im Dezember",
               t="Ausgerollte Pläne haben eine Jahresgrenze. Wer über sie hinaus plant, "
                 "pflegt zwei Wahrheiten — die im System und die an der Wand."),
          dict(icon="uhr", h="Die Prüfung kommt zu spät",
               t="Ruhezeit, lange Dienste, Nachtdienstfolgen: Fällt das erst in der "
                 "Lohnabrechnung auf, ist der Monat gelaufen und der Verstoß dokumentiert."),
          dict(icon="personen", h="Der Ersatz wird gesucht, nicht gefunden",
               t="Wer darf diese Schicht überhaupt übernehmen? Wer hat den Nachweis, wer "
                 "die Ruhezeit, wer ist nicht ohnehin im Urlaub? Diese Frage kostet Stunden."),
      ]), "sect-hell")}

{sect(f'''<div class="split">
  <div>
    <h2>Ein Zyklus, sechs Gruppen, ein Versatz</h2>
    <p class="lead">Ausgerollte Dienstpläne stoßen am Jahresende an eine Grenze.
      CENTRIC speichert je Gruppe genau zwei Dinge: den Zyklus und den Tag,
      an dem sie ihn begonnen hat. Alles andere ist Arithmetik. Deshalb gibt es keinen
      Rollout, keine Jahresgrenze und keinen Zustand, der nachgepflegt werden muss.</p>
    <ul class="tick gross">
      <li>Jeder Tag der Vergangenheit und der Zukunft ist sofort berechenbar</li>
      <li>Eine Änderung am Zyklus wirkt rückwärts wie vorwärts; abgeschlossene Monate behalten ihre Ist-Stunden</li>
      <li>Abweichungen werden einzeln gespeichert — der Plan bleibt die Regel</li>
      <li>Der gerechnete Plan wird trotzdem ausgeschrieben, wo andere Systeme ihn brauchen</li>
    </ul>
    <a class="btn btn-ghost" href="wissen-rotation.html">Wie das genau funktioniert</a>
  </div>
  <div class="zyklus-box">{zyklusleiste()}
    <p class="bild-lab">Sechs Gruppen, ein Zyklus von 24 Tagen;
       jede Gruppe an ihrem eigenen Punkt darin.</p>
  </div>
</div>''', "sect-dunkel")}

{sect(kopfzeile("Funktionen", "Alles, was ein Schichtbetrieb täglich braucht") +
      karten([
          dict(icon="rotation", h="Rotationsmodelle",
               t="Drei-, Vier- und Fünfgruppenmodelle sowie Vollkonti-Vorlagen — oder ein "
                 "eigener Zyklus bis zu sechs Wochen."),
          dict(icon="schild", h="Arbeitszeitprüfung",
               t="Ruhezeit, Dienste über zehn Stunden sowie Dienste und Nachtdienste in Folge "
                 "werden laufend am Plan geprüft, nicht erst am Monatsende."),
          dict(icon="haken", h="Qualifikationen mit Ablauf",
               t="Nachweise laufen ab. CENTRIC warnt vor und nach Ablauf, mit "
                 "Bestätigungsprotokoll."),
          dict(icon="tausch", h="Anträge und Tauschbörse",
               t="Urlaub, Freiwünsche und Tausch laufen über einen Weg. Vor der Entscheidung "
                 "zeigt CENTRIC eine Kapazitätsvorschau der nächsten acht Wochen mit den offenen Anträgen."),
          dict(icon="konto", h="Stundenkonten und Zuschläge",
               t="Zeiterfassung, Korrekturen und Zeitbestätigung sind in der Leistungsübersicht "
                 "als „in Vorbereitung“ gekennzeichnet, bis die ausstehenden Abnahmen abgeschlossen "
                 "sind. Zuschläge rechnet CENTRIC in Stunden — Beträge bleiben in der Lohnbuchhaltung."),
          dict(icon="diagramm", h="Belastbarkeitsanalyse",
               t="Wer trägt wie viele Nächte, wie viele Wochenenden, wie viele Einsprünge? "
                 "Sichtbar, bevor jemand ausfällt."),
          dict(icon="handy", h="Im Browser, ohne App-Zwang",
               t="Der eigene Plan und Anträge laufen direkt im Browser auf Desktop und "
                 "Smartphone — ohne App-Installation. Mobile Ansicht und Zeiterfassung (Stempeln) "
                 "bleiben als „in Vorbereitung“ gekennzeichnet, bis die abschließende "
                 "Echtgeräte-Abnahme auf iOS und Android vorliegt."),
          dict(icon="export", h="Datenmitnahme",
               t="Die Anwendung exportiert in offenen Formaten; Umfang und Bedingungen werden individuell vereinbart."),
          dict(icon="auge", h="Gestaffelte Zugriffstiefe",
               t="Sechs Rollen vom Betreiber bis zum Betriebsrat. Jeder sieht genau so viel, "
                 "wie er zu verantworten hat."),
      ]) +
      '<p class="mehr"><a class="btn btn-ghost" href="funktionen.html">'
      'Alle Funktionen im Detail</a></p>')}

{sect(kopfzeile("So kommen Sie hinein", "Vier Schritte bis zum ersten freigegebenen Plan") +
      '''<ol class="schritte">
  <li><span class="nr">01</span><h3>Standorte und Regeln</h3>
      <p>Betrieb, Standorte und Einheiten anlegen. Das Bundesland entscheidet über die
         Feiertage — deshalb wird jeder Standort einzeln geführt.</p></li>
  <li><span class="nr">02</span><h3>Personal anlegen</h3>
      <p>Personen mit Wochenstunden, Teilzeit, Qualifikationen und Zugangsart anlegen.
         Eine Personenliste lässt sich auch als CSV-Datei einlesen.</p></li>
  <li><span class="nr">03</span><h3>Modell und Startpunkt</h3>
      <p>Ein Rotationsmodell wählen, den Gruppen ihren Startpunkt geben — ab hier steht
         der Plan für jeden Tag, rückwärts wie vorwärts.</p></li>
  <li><span class="nr">04</span><h3>Prüfen und freigeben</h3>
      <p>Die Prüfung lesen, Lücken schließen, freigeben. Ab der Freigabe hält CENTRIC den
         damaligen Stand fest — Abweichungen davon bleiben sichtbar.</p></li>
</ol>''', "sect-hell")}

{sect(kopfzeile("Branchen", "Ein Rechenkern, drei Paketkategorien",
                "Was eine Branche zusätzlich braucht, kommt als Paket — in Standard, Professional "
                "und Specialized. " + paket_status_kurz() + " "
                + (f"{_wort_zahl(len(_BUCHBARE_PAKETE), gross=True)} Pakete sind im Preisrechner wählbar, "
                   + ("ein weiteres in Vorbereitung." if len(_GEPLANTE_PAKETE) == 1 else f"{len(_GEPLANTE_PAKETE)} weitere in Vorbereitung.")
                   if _BUCHBARE_PAKETE and _GEPLANTE_PAKETE
                   else f"{_wort_zahl(len(_BUCHBARE_PAKETE), gross=True)} Pakete sind im Preisrechner wählbar.")) +
      '<ul class="pakete-liste">' + "".join(
          f'<li><h3><a href="branchen.html#{p["id"]}">{p["name"]}</a></h3><p>{p["kurz"]}</p>'
          + (f'<p class="pl-preis"><span class="pl-betrag">+ {euro(paket_preis(p))}</span>'
             f'<span class="pl-kennz">netto je Monat und Betrieb</span>'
             f'<span class="pl-kennz pl-stufe">{paket_kennz(p) or ("Buchbar" if (BUCHUNG_AKTIV and buchbar(TARIFE)) else "Geplantes Angebot")}</span></p>'
             if paket_preis(p) is not None else f'<p class="pl-preis"><span class="pl-kennz">{PAKET_VORB}</span></p>')
          + '</li>'
          for p in PAKETE if paket_buchbar(p)) + "</ul>"
      + f'<p class="pl-stand">Stand der Pakete: {paket_stand_satz()}. '
        + ('<a href="branchen.html#weitere-branchen">Alle drei Kategorien ansehen</a>.'
           if _GEPLANTE_PAKETE else '<a href="branchen.html">Alle drei Kategorien ansehen</a>.')
        + '</p>',
      "", "branchen-start")}

{sect(f'''<div class="split split-preis">
  <div>
    <h2>Mehr Mitarbeiter. Gleicher Preis.</h2>
    <p class="lead">CENTRIC wächst mit Ihrem Unternehmen. Innerhalb Ihres Tarifs zahlen Sie
      einen festen Preis — unabhängig davon, wie viele Ihrer verfügbaren Mitarbeiterplätze
      Sie nutzen. Standortübergreifende Planung ist ab Basis enthalten.</p>
    <ul class="tick">
      <li>{int(WACHSTUM_TAGE) if WACHSTUM_TAGE is not None else 14} Tage Wachstumsschutz ({int(WACHSTUM_TOL) if WACHSTUM_TOL is not None else 10} % Toleranz), keine automatische Umstellung</li>
      <li>Freiwillige KI-Erweiterungen (Intelligence ab {euro_de(INTEL_BLOCK["liste"][0]["preis"]) if INTEL_BLOCK.get("liste") else ""}) ohne KI-Nutzerlizenz</li>
      <li>Geplantes Angebot zum Kundenstart: kostenpflichtige Online-Buchung ist deaktiviert</li>
    </ul>
    <a class="link-pfeil" href="preise.html">Preise und Rechner</a>
  </div>
  <div class="preis-teaser">
    {"".join(f'<div class="pt-zeile"><span class="pt-name">{s["name"]}</span><span class="pt-preis">'
             f'{euro_de(s["grund"]) if s["grund"] is not None else ""}'
             f'{f" <small class=\"pt-kennz\">{TARIF_KENNZ}</small>" if TARIF_KENNZ and s["grund"] is not None else ""}'
             f'</span><span class="pt-bis">'
             f'{mehrzahl(s["planer_inkl"], "Planer", "Planer")}, '
             f'{mehrzahl(s["standorte_inkl"], "Standort", "Standorte")}'
             + (f', bis {int(s["max_ma"])} MA' if s.get("max_ma") is not None else "")
             + (f', {s["pakete_frei"]} Inkl.-Pakete' if s.get("pakete_frei") else "")
             + '</span></div>' for s in STUFEN)}
    {f'<div class="pt-zeile"><span class="pt-name">{INDIVIDUAL["name"]}</span><span class="pt-preis">ab {euro_de(INDIVIDUAL_AB)}<small class="pt-kennz">Preis auf Anfrage{f" · {TARIF_KENNZ}" if TARIF_KENNZ else ""}</small></span><span class="pt-bis">Ab {int(KONTAKT_AB_MITARBEITER)} aktiven MA oder bei Sonderanforderungen</span></div>' if INDIVIDUAL and INDIVIDUAL_AB is not None else ""}
    <p class="klein">Alle Beträge netto je Monat und Betrieb, zzgl. gesetzl. USt (19 %). {hinweis(TARIFE)}</p>
  </div>
</div>''')}

{sect(kopfzeile("Häufige Fragen", "Was Betriebe vor der Einführung fragen") +
      faq_liste([
          ("Müssen wir unseren bestehenden Plan neu aufbauen?",
           "In der Regel nicht: Sie tragen Zyklus und Startpunkt je Gruppe ein, als Vorlage oder "
           "als eigenen Zyklus bis zu sechs Wochen. Eine Personenliste lässt sich als CSV-Datei einlesen."),
          ("Was passiert am Jahresende?",
           "Nichts. Es gibt keine Jahresgrenze, weil nichts ausgerollt wird. Der 14. März "
           "in vier Jahren wird genauso gerechnet wie der morgige Tag."),
          ("Sehen wir Verstöße vor oder nach der Planung?",
           "Beim Planen. Befunde stehen laufend im Plan; beim Einteilen warnt CENTRIC etwa bei zu "
           "kurzer Ruhezeit, fehlender Qualifikation oder Abwesenheit. Wer nur mit Abweichung "
           "einspringen kann, steht in der Ersatzliste mit Begründung unten."),
          ("Kommen wir wieder heraus?",
           "Die Anwendung exportiert in offenen Formaten; Umfang und Bedingungen werden individuell vereinbart."),
      ]) +
      '<p class="mehr"><a class="btn btn-ghost" href="faq.html">Alle Fragen</a></p>')}

{referenz_abschnitt()}{cta()}
""")

# ── Funktionen ──────────────────────────────────────────────────────────────
seiten["funktionen.html"] = dict(
    title="Funktionen — CENTRIC",
    desc="Rotationsmodelle, Arbeitszeitprüfung, Qualifikationen mit Ablauf, Anträge, "
         "Stundenkonten, Auswertungen und Rollen — alle Funktionen von CENTRIC im Detail.",
    body=f"""
{sect(kopfzeile("Funktionen", "Was CENTRIC kann — und warum es so gebaut ist",
                f"Ein Kern für alle Betriebe. {paket_status_kurz()} Diese Seite geht "
                "die Bereiche der Anwendung der Reihe nach durch.", tag="h1"), "sect-titel")}

{sect(kopfzeile("Planung", "Der Plan wird gerechnet") +
      karten([
          dict(icon="rotation", h="Zyklus und Versatz",
               t="Das Herzstück. Je Gruppe werden Zyklus und Startpunkt gespeichert.",
               punkte=["Eigene Zyklen bis zu sechs Wochen", "Vorlagen für 3-, 4- und "
                       "5-Gruppenmodelle sowie Vollkonti", "Rückwärts wie vorwärts ohne Grenze",
                       "Abgeschlossene Monate behalten ihre Ist-Stunden"]),
          dict(icon="kalender", h="Dienstarten",
               t="Früh, Spät, Nacht, Zwischendienste, Bereitschaft.",
               punkte=["Ende vor Start bedeutet Folgetag", "Pausen, Faktor und Anrechnung",
                       "Ruhezeitneutrale Dienste", "Mindestbesetzung je Wochentag"]),
          dict(icon="personen", h="Abweichungen",
               t="Einzelne Änderungen überschreiben die Regel — und nur diese.",
               punkte=["Tagesgenau je Person", "Der Zyklus bleibt unangetastet",
                       "Änderungen mit Zeitpunkt festgehalten", "Rücknahme ohne Nebenwirkung"]),
      ]))}

{sect(kopfzeile("Prüfung", "Laufend, nicht erst in der Abrechnung",
                "CENTRIC prüft laufend gegen Arbeitszeitgesetz, Mindestbesetzung und "
                "Qualifikationen. Die Befunde stehen im Plan, nicht in einem Bericht.") +
      '''<div class="pruef">
  <div class="pruef-liste">
    <div><strong>Ruhezeit unterschritten</strong><span>Elf Stunden zwischen zwei Diensten,
      ein strengerer Wert ist einstellbar</span></div>
    <div><strong>Dienste in Folge</strong><span>Serie und Grenzwert je Betrieb einstellbar</span></div>
    <div><strong>Nachtdienste in Folge</strong><span>Eigener Grenzwert, eigene Warnung</span></div>
    <div><strong>Lange Dienste</strong><span>Hinweis ab mehr als zehn Stunden; den
      Ausgleichszeitraum zeigt die Ansicht „Prüfung“</span></div>
    <div><strong>Unterbesetzung</strong><span>Je Dienstart und Wochentag, mit Dokumentation
      der bewussten Ausnahme</span></div>
    <div><strong>Fehlende Qualifikation</strong><span>Zahl der erforderlichen Nachweise je
      Dienst, nicht je Schicht</span></div>
    <div><strong>Abgelaufener Nachweis</strong><span>Warnung vor und nach Ablauf, mit
      Bestätigungsprotokoll</span></div>
    <div><strong>Dienst trotz Abwesenheit</strong><span>Wird gemeldet und nur mit ausdrücklicher
      Bestätigung eingetragen, nie stillschweigend</span></div>
  </div>
</div>''', "sect-hell")}

{sect(kopfzeile("Alltag", "Was jeden Tag passiert") +
      karten([
          dict(icon="warn", h="Krankmeldung und Ersatz",
               t="Person und Zeitraum wählen — CENTRIC zeigt sofort alle entstehenden Lücken "
                 "und schlägt Ersatz vor, geordnet nach Eignung. Wer nicht kann, steht unten "
                 "mit Begründung."),
          dict(icon="tausch", h="Offene Schichten ausschreiben",
               t="Vor dem Ausschreiben zeigt CENTRIC, wie viele Personen die Schicht "
                 "überhaupt übernehmen dürfen. Steht dort null, hilft nur die gezielte Suche."),
          dict(icon="brief", h="Anträge entscheiden",
               t="Urlaub, Freiwunsch, Tausch. Eine Kapazitätsvorschau der nächsten acht Wochen "
                 "bezieht die offenen Anträge ein."),
          dict(icon="haken", h="Checklisten an Schichten",
               t="Was zu Beginn und zum Ende einer Schicht zu tun ist, hängt an der "
                 "Dienstart — nicht an einem Zettel im Wachraum."),
          dict(icon="uhr", h="Zeiten und Zuschläge (in Vorbereitung)",
               t="Zeiterfassung, Stempelkorrekturen und Zeitbestätigung bleiben als "
                 "„in Vorbereitung“ gekennzeichnet, bis die ausstehenden Abnahmen abgeschlossen "
                 "sind. CENTRIC rechnet Stunden, keine Beträge — Stundensätze gehören in die "
                 "Lohnabrechnung."),
          dict(icon="handy", h="Schnellsuche per Tastatur",
               t="Mit Strg+K öffnet sich eine Schnellsuche, die zu Ansichten, Personen und "
                 "Tagen führt."),
      ]))}

{sect(kopfzeile("Beispielansichten", "So sehen Besetzung und Anträge aus",
                "Zwei Darstellungen mit erfundenen Beispieldaten: keine echten Personen, kein Zugang "
                "zur Anwendung, keine Anmeldung nötig.") +
      f'''<div class="beispiele">{besetzung_karte()}{antraege_karte()}</div>
<p class="beispiele-link"><a class="link-pfeil" href="demo.html">Als eigene Beispielseite öffnen</a></p>''', "", "beispiele")}

{sect(kopfzeile("Auswertung", "Zahlen, die eine Entscheidung tragen") +
      karten([
          dict(icon="diagramm", h="Belastbarkeit",
               t="Nächte, Wochenenden, Einsprünge und Serien je Person über die Zeit. "
                 "Sichtbar, solange man noch gegensteuern kann."),
          dict(icon="konto", h="Stundenkonten",
               t="Soll und Ist je Person, mit Ausgleichsgrenze. Offene "
                 "Zeiten bleiben als Hochrechnung erkennbar."),
          dict(icon="export", h="Lohnvorbereitung",
               t="Export für die Lohnvorbereitung als CSV im DATEV-nahen Format: Stunden, "
                 "Zuschlagsarten und Abwesenheiten je Person und Lohnart. Den Import in Ihre "
                 "Lohnsoftware prüfen wir mit dem Pilotbetrieb; die Abrechnung bleibt bei Ihrer "
                 "Lohnbuchhaltung."),
          dict(icon="schild", h="Leistungsnachweis",
               t="Für Auftraggeber im Objektgeschäft: geleistete Dienste je Einheit und "
                 "Zeitraum, aus denselben Daten wie der Plan."),
      ], "grid-4"), "sect-hell")}

{sect(f'''{kopfzeile("Zugriff", "Sechs Rollen, gestaffelte Tiefe",
      "Jeder sieht genau so viel, wie er zu verantworten hat. Die Betreibersicht der Anwendung "
      "zeigt derzeit keine Namen, Dienstpläne, Zeiten oder Abwesenheiten der Beschäftigten.")}
<div class="tabelle-w" tabindex="0" role="region" aria-label="Rollenübersicht, seitlich verschiebbar"><table class="tab">
<thead><tr><th>Rolle</th><th>Kürzel</th><th>Was diese Rolle darf</th></tr></thead>
<tbody>{"".join(f"<tr><td><strong>{n}</strong></td><td><span class='kurz'>{k}</span></td>"
                f"<td>{t}</td></tr>" for n, k, t in ROLLEN)}</tbody>
</table></div>
<p class="klein">Der Zugang für den Betriebsrat ist rein lesend — Pläne, zu den Modulen
Aktivierungsstand, Mitbestimmungsbestätigung und Modulprotokoll, keine Bearbeitung.</p>''', "", "rollen")}

{sect(kopfzeile("Einrichtung", "Was Sie brauchen, bevor es losgeht") +
      '''<div class="grid-2">
      <div class="karte"><h3>Vor dem ersten Termin</h3><ul class="tick">
        <li>Standorte mit Bundesland — die Feiertage hängen daran</li>
        <li>Einheiten oder Wohnbereiche, wie Sie sie tatsächlich führen</li>
        <li>Personalliste mit Wochenstunden und Eintrittsdatum</li>
        <li>Ihre Dienstarten mit Start, Ende und Pause</li>
        <li>Das Rotationsmodell, das Sie heute fahren</li></ul></div>
      <div class="karte"><h3>Einrichtung und Schulung</h3>
        <p>Die Einrichtung durch den Betrieb selbst kostet nichts; persönliche Einrichtung
           und Datenübernahme stehen mit ihren Konditionen auf der Preisseite, der Umfang
           der Schulung wird individuell vereinbart. Für die Vorveröffentlichung gelten
           keine Zusagen.</p></div>
      </div>''', "sect-hell", "einrichtung")}

{cta("Am schnellsten sehen Sie es an Ihrem eigenen Modell",
     "Nennen Sie uns Ihren Zyklus und die Zahl der Gruppen — in der Vorführung "
     "rechnen wir Ihren Plan, nicht unseren.")}
""")

# ── Branchen ────────────────────────────────────────────────────────────────
branchen_body = [sect(kopfzeile(
    "Branchen", "Ein Rechenkern, drei Paketkategorien",
    "Der Kern ist für alle Betriebe derselbe: Schichtplanung, Anträge, Zeiten, "
    "Stundenkonten, Qualifikationen, Auswertungen. Was darüber hinaus fachlich nötig ist, "
    "kommt als Paket. " + paket_branchen_einleitung()
    + (" Modulstatus: vorläufig — fachliche Abnahme offen."
       if any(m.get("status") == "vorlaeufig" for p in _BUCHBARE_PAKETE for m in paket_module(p)) else "")
    + " Alle Paketpreise netto zzgl. gesetzl. USt (19 %).", tag="h1")
    + hinweis_satz(*[paket_info(p["id"]) for p in PAKETE], vorne=paket_branchen_preise_vorne()), "sect-titel")]


def paket_preis_html(p):
    """Zeile aus paket_status(): Betrag hervorgehoben, Kennzeichnung klein darunter (ein Absatz, ein Satz)."""
    betrag, _, kz = paket_status(p).partition(" · ")
    zahl_t, _, rest = betrag.partition(" je ")
    rest = f"je {rest}" if rest else ""
    return (f'<p class="paket-preis"><span class="pp-zeile"><span class="pp-betrag">Paketpreis {zahl_t}</span>'
            f'<span class="pp-einheit"> {rest}</span></span><span class="pp-rest">{kz}</span></p>')


def paket_abschnitt(i, p):
    """Ein Paket: Name, Kategorie, Preis mit Kennzeichnung, Stand, Umfang aus der Registry, Auszug eines Plans."""
    mods = paket_module(p)
    umfang = ("".join(
        f'<div><dt>{m.get("name", "")}</dt><dd>{m.get("beschreibung", "")}'
        + (f' {MODUL_ZUSATZ[m["id"]]}' if m.get("id") in MODUL_ZUSATZ else "")
        + (' (vorläufig)' if m.get("status") == "vorlaeufig" else "")
        + '</dd></div>'
        for m in mods))
    v = paket_verfuegbar(p)
    doppel_v = v and (v.rstrip(".") in p["kurz"] or "Enthält das Paket Pflege" in v)
    stand = paket_stand(p)
    anr = zahl(paket_info(p["id"]).get("anrechnung"))
    anr_satz = f" Bei Enterprise/Corporate Anrechnung bis {euro_de(anr)} je Inklusivplatz." if anr is not None else ""
    return sect(f'''<div class="paket">
  <div class="paket-kopf">
    <p class="klein">{KAT_NAMEN[paket_kat(p)]}</p>
    <h2>{p["name"]}</h2>
    {paket_preis_html(p)}
    <p class="paket-stand">{stand}.{anr_satz}</p>
  </div>
  <div class="paket-umfang">
    <p class="lead">{p["kurz"]}</p>
    {f'<p>Dazu im Paket: {v}</p>' if v and not doppel_v else ""}
    {f'<dl class="module">{umfang}</dl>' if umfang else ""}
  </div>
  <figure class="paket-bild">
    <figcaption><span>Auszug, 24 Tage</span></figcaption>
    {plan_strip(24, 480, dark=False, def_id="ps-br-24" if i == 0 else None, ref_id="ps-br-24" if i > 0 else None)}
    <ul class="plan-fuss" aria-label="Legende"><li><i class="pt f"></i> Früh</li><li><i class="pt s"></i> Spät</li>
      <li><i class="pt n"></i> Nacht</li><li><i class="pt o"></i> frei</li></ul>
  </figure>
</div>''', "sect-hell" if i % 2 else "", p["id"])


for i, p in enumerate(_BUCHBARE_PAKETE):
    branchen_body.append(paket_abschnitt(i, p))

if _GEPLANTE_PAKETE:
    kat_blocks = []
    for kat, kat_name, liste in paket_kategorien_gruppen(nur_buchbar=False):
        offen = [p for p in liste if not paket_buchbar(p)]
        if not offen:
            continue
        anr_txt = f" (Anrechnung bis {euro_de(INKL_ANRECHNUNG)} je Inklusivplatz)" if kat == "specialized" and INKL_ANRECHNUNG is not None else ""
        kat_blocks.append(
            f'<h3>{kat_name}{anr_txt}</h3><div class="grid-3">'
            + "".join(
                f'<article class="karte" id="{p["id"]}"><h4>{p["name"]}</h4>'
                + (f'<p class="klein">{euro_de(paket_preis(p))} netto/Monat'
                   + (f' · {paket_kennz(p)}' if paket_kennz(p) else '')
                   + f' · {paket_stand(p)}</p>'
                   if paket_preis(p) is not None else f'<p class="klein">{paket_stand(p)}</p>')
                + f'<p>{p["kurz"]}</p></article>'
                for p in offen)
            + '</div>')
    branchen_body.append(sect(kopfzeile(
        "In Vorbereitung", f"{len(_GEPLANTE_PAKETE)} weitere geplante Branchenpakete (noch nicht buchbar)",
        "Diese Pakete sind als Teil der Preisarchitektur eingeordnet, aber bewusst noch nicht als buchbar gekennzeichnet.")
        + "".join(kat_blocks), "sect-hell", "weitere-branchen"))

branchen_body.append(sect(kopfzeile(
    "Kernplattform", "Der gemeinsame Kern",
    "Schichtplanung, Anträge, Zeiten, Stundenkonten, Qualifikationen und Export. Die "
    "Branchenpakete setzen darauf auf; sie ersetzen nichts.") +
    '<ul class="band"><li>Plan</li><li>Anträge</li><li>Zeiten</li>'
    '<li>Konten</li><li>Qualifikationen</li><li>Export</li></ul>'))
branchen_body.append(cta("Nicht sicher, was Ihr Betrieb braucht?",
                         "Beschreiben Sie uns Ihren Betrieb in drei Sätzen. Wenn der Kern "
                         f"reicht, sagen wir das. {paket_status_kurz()}"))
seiten["branchen.html"] = dict(
    title="Branchen — CENTRIC",
    desc=paket_branchen_desc(),
    body="\n".join(branchen_body))

# ── Preise ──────────────────────────────────────────────────────────────────
def tarif_tafel():
    """Vier Standardtarife als Tafel; Individual steht als eigener Block darunter."""
    kz = kennzeichnung(TARIFE)
    sp = "".join(
        f'<div class="tf-sp{" tf-sp-mitte" if s["id"] == "pro" else ""}">'
        f'<h2 class="tf-name">{s["name"]}</h2>'
        + (f'<p class="tf-preis"><b>{int(s["grund"]):,}</b>'.replace(",", ".")
           + f'<span>{chr(8364)} je Monat<br>für den Betrieb</span></p>'
           if s["grund"] is not None else "")
        + (f'<p class="tf-hinweis"><strong>{kz}</strong></p>' if kz else "")
        + f'<p class="tf-umfang">{mehrzahl(s["planer_inkl"], "Planer-Zugang", "Planer-Zugänge")}'
        f', {mehrzahl(s["standorte_inkl"], "Standort", "Standorte")}'
        + (f', bis {int(s["max_ma"])} aktive MA' if s.get("max_ma") is not None else "")
        + (f' (Wachstumsschutz bis {int(s["wachstumsschutz_max"])} MA)' if s.get("wachstumsschutz_max") is not None else "")
        + (f' · {int(s["bl_inkl"])} BL frei' if s.get("bl_inkl") else "")
        + (f' · {s["pakete_frei"]} Inkl.-Pakete' if s.get("pakete_frei") else "")
        + '</p>'
        f'<p class="tf-claim">{s["claim"]}</p>'
        f'<ul class="tick">{"".join(f"<li>{x}</li>" for x in s["leistungen"])}</ul>'
        f'<a class="btn {"btn-primary" if s["id"] == "pro" else ""} btn-voll" '
        f'href="kontakt.html?anliegen=angebot#demo">Angebot anfragen</a>'
        + (f'<a class="btn btn-voll" href="{app_einstieg_href(anliegen="angebot", tarif=s["id"])}">In der App fortfahren</a>'
           if APP_UEBERGABE_AKTIV else "")
        + '</div>'
        for s in STUFEN)
    unten = '<p class="klein tf-fuss">Alle Beträge netto je Monat und Betrieb, zzgl. gesetzl. USt (19 %). Standortübergreifende Planung ab Basis.</p>'
    return f'<div class="tarif-tafel">{sp}</div>{unten}'


def individual_band():
    if not INDIVIDUAL or INDIVIDUAL_AB is None:
        return ""
    kz = kennzeichnung(TARIFE)
    return (
        f'<div class="individual-band"><div><h2>CENTRIC {INDIVIDUAL["name"]}</h2>'
        f'<p class="lead">ab {euro_de(INDIVIDUAL_AB)} netto/Monat · Preis auf Anfrage</p>'
        f'<p>Ab {int(KONTAKT_AB_MITARBEITER)} aktiven Mitarbeitenden oder bei besonderen vertraglichen Anforderungen. '
        f'Konditionen werden im Einzelangebot vereinbart.{f" ({kz})" if kz else ""}</p></div>'
        f'<a class="btn btn-primary" href="kontakt.html?anliegen=angebot#demo">Individuelles Angebot anfragen</a>'
        + (f' <a class="btn" href="{app_einstieg_href(anliegen="angebot", tarif="individual")}">In der App fortfahren</a>'
           if APP_UEBERGABE_AKTIV else "")
        + '</div>'
    )


def intelligence_abschnitt():
    liste = INTEL_BLOCK.get("liste", [])
    if not liste:
        return ""
    kz = kennzeichnung(INTEL_BLOCK)
    def _credits_wert(obj):
        c = zahl(obj.get("credits"))
        return c if c is not None else zahl(obj.get("einheiten"))
    karten = "".join(
        f'<article class="karte"><h3>{t["name"]}</h3>'
        + (f'<p class="klein">{t["kurz"]}</p>' if t.get("kurz") else "")
        + f'<p class="tf-preis klein-preis"><b>{"ab " if t.get("abPreis") else ""}{euro_de(t["preis"])}</b>'
        f' <span>netto/Monat</span></p>'
        + (f'<p class="klein">{int(_credits_wert(t)):,} Credits/Monat</p>'.replace(",", ".")
           if _credits_wert(t) is not None else '<p class="klein">Individuelles Kontingent auf Anfrage</p>')
        + (f'<p class="klein">{kz}</p>' if kz else "")
        + '</article>'
        for t in liste if isinstance(t, dict) and zahl(t.get("preis")) is not None
    )
    zp_html = ""
    zp_preis = zahl(ZUSATZ_PAKET_BLOCK.get("preis"))
    zp_credits = _credits_wert(ZUSATZ_PAKET_BLOCK)
    if zp_preis is not None and zp_credits is not None:
        zp_kz = kennzeichnung(ZUSATZ_PAKET_BLOCK)
        zp_credits_txt = f"{int(zp_credits):,}".replace(",", ".")
        zp_html = (
            '<p class="klein"><strong>Laufendes Zusatzpaket (getrennt von Einmal-Nachbuchungen):</strong> '
            + f"{zp_credits_txt} Credits/Monat für <strong>{euro_de(zp_preis)} netto/Monat</strong>"
            + (f" ({zp_kz})" if zp_kz else "") + ".</p>"
        )
    nb_liste = NACHBUCH_BLOCK.get("liste", [])
    nb_html = ""
    if nb_liste:
        def _einh_txt(v):
            return f"{int(v):,}".replace(",", ".")
        nb_zeilen = "".join(
            f'<tr><td>{_einh_txt(_credits_wert(n))} Credits</td>'
            f'<td><strong>{euro_de(n["preis"])} netto</strong></td></tr>'
            for n in nb_liste if isinstance(n, dict) and _credits_wert(n) is not None and zahl(n.get("preis")) is not None
        )
        nb_html = (
            '<div class="tabelle-w" tabindex="0" role="region" aria-label="Einmalige Credit-Nachbuchungen">'
            '<table class="tab"><thead><tr><th>Einmalige Nachbuchung (vom Paket getrennt)</th><th>Einmalpreis</th></tr></thead>'
            f'<tbody>{nb_zeilen}</tbody></table></div>'
        )
    warn = "/".join(f"{int(w)} %" for w in INTEL_WARN) if INTEL_WARN else "75/90/100 %"
    ki_ds_hinweis = (
        '<p class="klein"><strong>Datenschutzhinweis (optionale KI):</strong> '
        'Produktivlaufzeit über Google Cloud EMEA Limited (DE-Ländertabelle) / Google LLC (Gemini Developer API, Paid Services; '
        'Entwicklungswerkzeuge strikt getrennt). 55 Tage Aufbewahrung ausschließlich zur Missbrauchs- und '
        'Richtlinienprüfung (Betreiberentscheidung 28.12.2026); optionales API-Logging ausgeschaltet '
        '(bei Aktivierung 7, 14, 28 oder 55 Tage wählbar); kein Modelltraining; keine Zero-Data-Retention- oder reine '
        'EU-Datenresidenz-Zusage (internationale Verarbeitung möglich). Grundlage: '
        '<a href="https://business.safety.google/processorterms/" rel="noopener noreferrer">Google DPA</a>, '
        'EU-US DPF / EU-SCCs, standardmäßige Pseudonymisierung, keine Gesundheits-, Diagnose-, Patienten- oder Bankdaten. '
        'Details in der <a href="datenschutz.html#ki">Datenschutzerklärung</a> und unter '
        '<a href="sicherheit.html#av">Sicherheit und AV</a>.</p>'
    )
    return sect(
        kopfzeile("Intelligence", "Freiwillige KI-Erweiterungen — ohne KI-Nutzerlizenz",
                  f"Frei kombinierbar mit jedem Tarif. Warnung bei {warn} Verbrauch, keine automatische "
                  "kostenpflichtige Nachbuchung oder eigenmächtige Erhöhung, keine Blockade der regulären "
                  "Dienstplanung. Regelbasierte Prüfungen bleiben ohne Intelligence nutzbar.")
        + f'<div class="intel-grid">{karten}</div>{zp_html}{nb_html}{ki_ds_hinweis}'
        + hinweis_satz(INTEL_BLOCK, ZUSATZ_PAKET_BLOCK, NACHBUCH_BLOCK, vorne="Stand der Intelligence-Beträge:"),
        "", "intelligence")


def rechner_abschnitt():
    """Statisches Rechner-Formular (§ 30) — centgenaue Parität zu preisRechnen("2026-12-24")."""
    if not RECHNER_AN:
        return sect(kopfzeile("Rechner", "Ihr Preis für Ihren Betrieb",
                              "Den Preisrechner zeigen wir, sobald alle Preise der Quelle vorliegen. "
                              + hinweis(RECHNER_BLOCK)) +
                    '<p><a class="btn btn-primary" href="kontakt.html?anliegen=angebot#demo">Angebot anfragen</a></p>',
                    "sect-hell", "rechner")
    return sect(f'''{kopfzeile("Rechner", "Was kostet CENTRIC für Ihren Betrieb?",
      "Dieselbe Rechnung wie in der Anwendung: kundenweite Zählung aktiver Mitarbeitender, "
      "flache Zusatzpreise für Standorte, Planer und Betriebsleiter. " + paket_rechner_satz())}
<div class="rechner">
  <form class="rechner-ein" id="preisrechner">
    <noscript><p class="klein">Der Preisrechner braucht JavaScript. Die Beträge stehen auf dieser Seite auch ohne ihn.</p></noscript>
    {ring_felder()}
    <div class="feld">
      <label for="rechner-ma-zahl">Aktive Mitarbeitende (exakte Eingabe)</label>
      <input type="number" id="rechner-ma-zahl" min="1" max="1000" step="1" value="20">
    </div>
    <div class="feld">
      <label for="rechner-betriebsleiter">Aktive Betriebsleiter (1. inklusive)</label>
      <input type="number" id="rechner-betriebsleiter" min="0" max="20" step="1" value="1" aria-describedby="rechner-bl-hinweis">
      <span id="rechner-bl-hinweis" class="klein">1. Betriebsleiter frei; jeder weitere {euro_de(ZUSATZ_BL) if ZUSATZ_BL is not None else ""} netto/Monat.</span>
    </div>
    <div class="feld">
      <label for="rechner-zahlweise">Zahlweise</label>
      <select id="rechner-zahlweise"><option value="monat">Monatlich</option><option value="jahr">Jährlich ({zahl(block("rabatte").get("jahresvorauszahlungProzent")):g} % Nachlass auf rabattfähige Posten)</option></select>
    </div>
    <div class="feld">
      <label for="rechner-intel">Intelligence (freiwillig)</label>
      <select id="rechner-intel">{intelligence_optionen()}</select>
    </div>
    <div class="feld">
      <label for="rechner-support">Support</label>
      <select id="rechner-support">{support_optionen()}</select>
    </div>
    <div class="feld">
      <label for="rechner-einrichtung">Einrichtung (einmalig)</label>
      <select id="rechner-einrichtung">{einrichtung_optionen()}</select>
      {kennz_html(block("einrichtung"))}
    </div>
    <fieldset class="feld feld-voll">
      <legend>Branchenpakete</legend>
      {paket_schalter()}
    </fieldset>
    <fieldset class="feld feld-voll" id="rechner-inklusiv" hidden>
      <legend>Inklusivpakete (nach Wahl)</legend>
      <div class="checks"></div>
    </fieldset>
    {f'<fieldset class="feld feld-voll"><legend>Add-ons</legend>{ad}</fieldset>' if (ad := addon_schalter()) else ""}
  </form>
  <aside class="rechner-aus dunkel" aria-live="polite"><div class="ra-innen">
    <p class="ra-lab">{"Monatsbetrag" if RECHNER_BUCHBAR else "Geplantes Angebot (Monatsnetto)"}</p>
    <p class="ra-stufe"><span id="stufe-praefix">Stufe </span><span id="stufe">Basis</span>, netto zzgl. gesetzl. USt (19 %)</p>
    <p class="ra-summe"><span id="summe">—</span> <em>{chr(8364)}</em></p>
    <dl class="ra-zeilen" id="zeilen"></dl>
    <p class="ra-kopf" id="jekopf"></p>
    {kennz_html(RECHNER_BLOCK, "ra-kennz")}
    <a class="btn btn-primary btn-voll" href="kontakt.html?anliegen=angebot#demo">Angebot anfragen</a>
    {f'<a class="btn btn-voll" href="{app_einstieg_href(anliegen="angebot")}">In der App fortfahren</a>' if APP_UEBERGABE_AKTIV else ""}
  </div></aside>
</div>
<p class="klein">Alle Beträge netto zzgl. gesetzl. USt (19 %); Einrichtung einmalig, nicht in der Monatssumme. Keine personenbezogenen Eingaben erforderlich. Ab {int(KONTAKT_AB_MITARBEITER)} aktiven Mitarbeitenden
gilt CENTRIC Individual (ab {euro_de(INDIVIDUAL_AB) if INDIVIDUAL_AB is not None else ""}, Preis auf Anfrage).
Kostenpflichtige Online-Buchung ist deaktiviert.</p>''', "sect-hell", "rechner")


def tarif_vorschau_abschnitt():
    """Geplantes Angebot zum Kundenstart aus tarife-vorschau.json (CENTRIC_TARIFVORSCHAU=1 oder --tarifvorschau)."""
    if os.environ.get("CENTRIC_TARIFVORSCHAU") != "1" and "--tarifvorschau" not in sys.argv:
        return ""
    pfad = os.path.join(QUELLE, "tarife-vorschau.json")
    if not os.path.exists(pfad):
        return ""
    with open(pfad, encoding="utf-8") as _tv:
        daten = json.load(_tv)
    if not BUCHUNG_AKTIV and (daten.get("buchungAktiv") is not False or ("buchung_aktiv" in daten and daten["buchung_aktiv"] is not False)):
        raise SystemExit("tarife-vorschau.json: buchungAktiv muss false sein (kostenpflichtige Online-Buchung ist deaktiviert)")
    esc = lambda t: str(t).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
    karten_html = []
    for t in daten.get("tarife", []):
        preis = zahl(t.get("grund"))
        preis_zeile = (f'<p class="vorschau-preis">{euro_de(preis)} <span>netto je Monat (bestätigt)</span></p>'
                       if t.get("preisStatus") == "bestaetigt" and preis is not None
                       else '<p class="vorschau-preis">offen <span>noch nicht festgelegt</span></p>')
        punkte = []
        if zahl(t.get("standorte")) is not None:
            punkte.append(mehrzahl(int(t["standorte"]), "Standort", "Standorte"))
        if zahl(t.get("aktiveMaMax")) is not None:
            punkte.append(f'bis {int(t["aktiveMaMax"])} aktive Mitarbeitende')
        if zahl(t.get("planerInklusive")) is not None:
            punkte.append(f'{int(t["planerInklusive"])} Planer inklusive')
        if zahl(t.get("betriebsleiterInklusive")) is not None and int(t["betriebsleiterInklusive"]) > 0:
            n_bl = int(t["betriebsleiterInklusive"])
            punkte.append("1. Betriebsleiter inklusive" if n_bl == 1 else f"erste {n_bl} Betriebsleiter inklusive")
        if zahl(t.get("paketeInklusive")) is not None and int(t["paketeInklusive"]) > 0:
            punkte.append(f'{int(t["paketeInklusive"])} frei wählbare Inklusivpakete')
        if t.get("hinweis"):
            punkte.append(t["hinweis"])
        li = "".join(f"<li>{esc(p)}</li>" for p in punkte)
        karten_html.append(
            f'<article class="vorschau-karte"><h3>{esc(t["name"])}</h3>{preis_zeile}<ul class="vorschau-liste">{li}</ul>'
            + (f'<a class="btn btn-voll" href="{app_einstieg_href(anliegen="angebot", tarif=t.get("id"))}">In der App fortfahren</a>'
               if APP_UEBERGABE_AKTIV else "")
            + '</article>'
        )
    ind = daten.get("individual")
    if isinstance(ind, dict) and zahl(ind.get("abPreis")) is not None:
        karten_html.append(
            f'<article class="vorschau-karte"><h3>{esc(ind.get("name", "Individual"))}</h3>'
            f'<p class="vorschau-preis">ab {euro_de(ind["abPreis"])} <span>Preis auf Anfrage</span></p>'
            f'<ul class="vorschau-liste"><li>{esc(ind.get("hinweis", ""))}</li></ul>'
            + (f'<a class="btn btn-voll" href="{app_einstieg_href(anliegen="angebot", tarif="individual")}">In der App fortfahren</a>'
               if APP_UEBERGABE_AKTIV else "")
            + '</article>'
        )
    buchung_text = esc(daten.get("buchungHinweis", "Kostenpflichtige Online-Buchung ist deaktiviert."))
    staffel = daten.get("standortStaffel")
    staffel_text = ", ".join(
        f'{s["label"]}: {euro_de(s["zuschlag"])}'
        for s in (staffel if isinstance(staffel, list) else [])
        if isinstance(s, dict) and zahl(s.get("zuschlag")) is not None and s.get("label")
    )
    meta_eintraege = (
        ("Zusatz-Standort", f"{euro_de(daten['zusatzStandortNetto'])} netto/Monat" if zahl(daten.get("zusatzStandortNetto")) is not None else ""),
        ("Zusatz-Planer", f"{euro_de(daten['zusatzPlanerNetto'])} netto je zusätzlichem Planer und Monat" if zahl(daten.get("zusatzPlanerNetto")) is not None else ""),
        ("Standortzuschläge", staffel_text),
        ("Zusatz-Betriebsleiter", f"{euro_de(daten['zusatzBetriebsleiterNetto'])} netto/Monat" if zahl(daten.get("zusatzBetriebsleiterNetto")) is not None else ""),
        ("Wachstumsschutz", f"{int(daten['wachstumsschutzTage'])} Tage" if zahl(daten.get("wachstumsschutzTage")) is not None else ""),
        ("Jahresvorauszahlung", daten.get("jahresvorauszahlungHinweis", "")),
        ("Großkunden", daten.get("grosskundenHinweis", "")),
    )
    meta = "".join(
        f"<p><strong>{lab}:</strong> {esc(txt)}</p>"
        for lab, txt in meta_eintraege if txt
    )
    return (
        '<section class="sect" id="tarifstruktur-vorschau" aria-labelledby="tv-titel">'
        '<div class="wrap"><div class="vorschau-band">'
        '<h2 id="tv-titel">Vorbereitete Tarifstruktur 2027 (Vorschau)</h2>'
        f'<p class="vorschau-hinweis" role="note">{buchung_text}</p>'
        f'<div class="vorschau-grid">{"".join(karten_html)}</div>'
        f'<div class="vorschau-meta">{meta}</div>'
        '</div></div></section>'
    )


def tarif_faq_satz():
    kz = f" · {TARIF_KENNZ}" if TARIF_KENNZ else ""
    def _t(st):
        zusatz = []
        if st.get("standorte_inkl"):
            zusatz.append(f'bis {st["standorte_inkl"]} {"Standort" if st["standorte_inkl"] == 1 else "Standorte"}')
        if st.get("max_ma") is not None:
            zusatz.append(f'bis {int(st["max_ma"])} aktive MA')
        zusatz.append(f'{st["planer_inkl"]} Planer')
        if st.get("pakete_frei"):
            zusatz.append(f'{st["pakete_frei"]} Inklusivpakete')
        return f'{st["name"]} ({euro_de(st["grund"])} netto/Monat{kz}, {", ".join(zusatz)})'
    teile = [_t(st) for st in STUFEN if st.get("grund") is not None]
    satz = (", ".join(teile[:-1]) + " und " + teile[-1]) if len(teile) > 1 else (teile[0] if teile else "")
    ind_t = f" Individual ab {euro_de(INDIVIDUAL_AB)} netto/Monat auf Anfrage." if INDIVIDUAL_AB is not None else ""
    return satz + "." + ind_t


def preis_faq_liste():
    """Die 13 kanonischen FAQs (§ 29) — gemeinsam für preise.html und faq.html."""
    wt = int(WACHSTUM_TAGE) if WACHSTUM_TAGE is not None else 14
    wt_tol = int(WACHSTUM_TOL) if WACHSTUM_TOL is not None else 10
    wt_mon = int(WACHSTUM_MON) if WACHSTUM_MON is not None else 12
    ht = "/".join(str(x) for x in WACHSTUM_HINWEIS_TAGE) if WACHSTUM_HINWEIS_TAGE else "1/14/15"
    tol_liste = "/".join(str(int(s["wachstumsschutz_max"])) for s in STUFEN if s.get("wachstumsschutz_max") is not None)
    b_preis = STUFEN[0]["grund"] if STUFEN else 0
    z_st = ZUSATZ_STANDORT if ZUSATZ_STANDORT is not None else 0
    z_pl = ZUSATZ_PLANER if ZUSATZ_PLANER is not None else 0
    z_bl = ZUSATZ_BL if ZUSATZ_BL is not None else 0
    rab_faq = rabatte_faq_satz()
    i_liste = INTEL_BLOCK.get("liste", [])
    i_min = euro_de(i_liste[0]["preis"]) if i_liste else ""
    i_max = euro_de(i_liste[-1]["preis"]) if len(i_liste) > 1 else ""
    i_ent = euro_de(i_liste[4]["preis"]) if len(i_liste) > 4 else ""
    warn = "/".join(f"{int(w)} %" for w in INTEL_WARN) if INTEL_WARN else "75/90/100 %"
    anr = euro_de(INKL_ANRECHNUNG) if INKL_ANRECHNUNG is not None else ""
    ver = PREISQUELLE.get("version", "2026-12-24")
    aktiv_ids = {p["id"] for p in PAKETE}
    std_p = next((zahl(x.get("preis")) for x in _PAKETE["liste"] if x.get("id") in aktiv_ids and x.get("kategorie") == "standard" and zahl(x.get("preis")) is not None), None)
    pro_p = next((zahl(x.get("preis")) for x in _PAKETE["liste"] if x.get("id") in aktiv_ids and x.get("kategorie") == "professional" and zahl(x.get("preis")) is not None), None)
    spec_ps = [zahl(x.get("preis")) for x in _PAKETE["liste"] if x.get("id") in aktiv_ids and x.get("kategorie") == "specialized" and zahl(x.get("preis")) is not None]
    spec_txt = (euro_de(min(spec_ps)) if min(spec_ps) == max(spec_ps) else f"{euro_de(min(spec_ps))} bis {euro_de(max(spec_ps))}") if spec_ps else ""
    spec_kz = next((kennzeichnung(paket_info(p["id"])) for p in PAKETE if p["id"] in ("klinik", "sicherheit", "pflege", "industrie") and not paket_buchbar(p)), "")
    if not spec_kz:
        spec_kz = next((kennzeichnung(paket_info(p["id"])) for p in PAKETE if not paket_buchbar(p)), "")
    return [
        ("Was passiert, wenn ich Mitarbeiter einstelle?",
         f"Innerhalb Ihrer Tarifgrenze fällt kein Aufpreis an. Beispiel Basis: {tarif_faq_satz()} "
         "Bei zwanzig statt fünfunddreißig aktiven Mitarbeitenden bleibt der Basis-Preis unverändert. "
         "Alle Beträge netto zzgl. gesetzl. USt (19 %)."),
        ("Was passiert bei Überschreitung der Tarifgrenze?",
         f"Bis {wt_tol} % über der Tarifgrenze greift der Wachstumsschutz ({wt} Tage). "
         "Im Standard mindestens zwei zusätzliche Personen. Bei 90 und 100 % gibt es einen Hinweis. Nach Ablauf oder oberhalb der Toleranz ist keine weitere Neuanlage über dem Limit möglich. Bestehende Beschäftigte und Pläne bleiben erhalten. Kein automatischer kostenpflichtiger Wechsel."),
        ("Wie funktioniert der Wachstumsschutz?",
         f"Es gelten {wt} Überschreitungstage rollierend über {wt_mon} Monate je Tarif mit Hinweisen an Tag {ht}. "
         f"Toleranzgrenzen: {tol_liste} aktive Mitarbeitende."),
        ("Was zählt als aktiver Mitarbeiter?",
         "Vollzeit, Teilzeit, Minijob, aktive Aushilfe, Auszubildende sowie Beschäftigte in Urlaub oder Krankheit. "
         "Nicht gezählt werden ausgeschiedene, archivierte, ruhende Personen, Bewerber und verifizierte Testzugänge; "
         "Mehrfachzuordnungen zählen nur einmal."),
        ("Was passiert bei Personalwechsel?",
         f"Für gewöhnlichen Ersatz innerhalb der Tarifgrenze fällt {euro_de(0)} Gebühr an."),
        ("Kann ich mehrere Standorte mit Basis verwalten?",
         f"Ja, standortübergreifende Planung gilt ab Basis. Ein Standort ist inklusive, jeder weitere kostet "
         f"{euro_de(z_st)} netto/Monat (Zusatz-Planer {euro_de(z_pl)}, Zusatz-Betriebsleiter ab 2. {euro_de(z_bl)}; "
         f"Beispiel: {euro_de(b_preis)} + {euro_de(z_st)} = {euro_de(b_preis + z_st)}"
         + (f" · {TARIF_KENNZ}" if TARIF_KENNZ else "") + ")."),
        ("Sind Branchenpakete separat buchbar?",
         f"Standard-Pakete (Pflege/Pflegeeinrichtungen und Ambulante Pflege) kosten {euro_de(std_p) if std_p is not None else ''}, "
         f"Professional {euro_de(pro_p) if pro_p is not None else ''}, Specialized {spec_txt} netto/Monat"
         + (f" ({spec_kz})" if spec_kz else "")
         + f"; bei Enterprise ({_N_INKL} inkl.) und Corporate ({_N_INKL_CORP} inkl.) Anrechnung bis {anr} je Inklusivplatz. "
         + paket_status_kurz()),
        ("Muss ich Intelligence verwenden?",
         f"Nein, Intelligence ist freiwillig ({i_min} bis {i_max}"
         + (f", Enterprise ab {i_ent}" if i_ent else "")
         + f" netto/Monat, {euro_de(0)} KI-Nutzerlizenz). "
         "Regelbasierte Prüfungen funktionieren ohne Intelligence. "
         "Bei optionaler Nutzung läuft die Verarbeitung über Google Gemini Developer API (Paid Services, "
         "55 Tage Missbrauchsprüfung, optionales API-Logging aus, kein Modelltraining, keine ZDR- oder reine "
         "EU-Datenresidenz-Zusage, standardmäßige Pseudonymisierung; Details unter Datenschutz)."),
        ("Was passiert bei verbrauchten Credits?",
         f"Sie erhalten Hinweise bei {warn}. Es gibt keine automatische Nachbuchung und keine Blockade der regulären Dienstplanung."),
        ("Kann ich meinen Tarif wechseln?",
         "Ein Tarifwechsel greift zum Ersten des Folgemonats nach Stichtagsprüfung. "
         "Es erfolgt keine stille automatische Hoch- oder Rückstufung."),
        ("Wie funktionieren individuelle Verträge?",
         f"Ab {int(KONTAKT_AB_MITARBEITER)} aktiven Mitarbeitenden oder bei Sonderanforderungen gilt CENTRIC Individual "
         f"(ab {euro_de(INDIVIDUAL_AB) if INDIVIDUAL_AB is not None else ''} netto/Monat, Preis auf Anfrage). Konditionen nach Einzelangebot."),
        ("Welche Einrichtungskosten entstehen?",
         einrichtung_satz() + " Der Umfang der Schulung wird individuell vereinbart."),
        ("Was geschieht nach dem Testzeitraum?",
         testbetrieb_satz() + (f" {rab_faq}" if rab_faq else "") + f" Preisübersicht Stand {ver} — kostenpflichtige Online-Buchung ist derzeit deaktiviert."),
    ]


def rabatte_faq_satz():
    r = block("rabatte")
    jv = zahl(r.get("jahresvorauszahlungProzent"))
    pi = r.get("pilot") if isinstance(r.get("pilot"), dict) else {}
    pp = zahl(pi.get("prozent"))
    teile = []
    if jv is not None:
        teile.append(f"Bei Jahresvorauszahlung gelten {jv:g} % Nachlass")
    if pp is not None:
        teile.append(f"Pilotkunden 60 Tage frei (Grundtarif, Pakete, Intelligence), danach {pp:g} %")
    return (", ".join(teile) + " — Rabatte werden nicht automatisch kombiniert.") if teile else ""


seiten["preise.html"] = dict(
    title="Preise — CENTRIC",
    desc=("Mehr Mitarbeiter. Gleicher Preis. "
          + " · ".join(f'{x["name"]} {euro_de(x["grund"])}' for x in STUFEN if x["grund"] is not None)
          + (f", Individual ab {euro_de(INDIVIDUAL_AB)}" if INDIVIDUAL_AB is not None else "")
          + ". Online-Buchung deaktiviert."),
    body=f"""
{sect(kopfzeile("Preise", "Mehr Mitarbeiter. Gleicher Preis.",
                "CENTRIC wächst mit Ihrem Unternehmen (Preisversion " + PREISQUELLE.get("version", "2026-12-24") + "): "
                "Innerhalb Ihres Tarifs zahlen Sie einen festen Preis — unabhängig davon, wie viele Ihrer "
                "verfügbaren Mitarbeiterplätze Sie nutzen. Alle Beträge netto zzgl. gesetzl. USt (Regelbesteuerung, derzeit 19 % im Inland).", tag="h1")
      + hinweis_satz(TARIFE, STAFFEL, PLANER_BLOCK, ZUSATZ_STANDORT_BLOCK, ZUSATZ_BL_BLOCK, RECHNER_BLOCK,
                     *[b for b, _w, _x in konditionen_zeilen()], *[paket_info(p["id"]) for p in PAKETE]),
      "sect-titel")}

{sect(tarif_tafel() + individual_band() +
      ('<p class="klein mitte"><strong>Geplantes Angebot zum Kundenstart.</strong> Kostenpflichtige '
       'Online-Buchung ist derzeit deaktiviert; abgerechnet wird erst nach Vertragsschluss.</p>')
      + '<p class="klein mitte">Zusatz-Standort '
      + (f'{euro_de(ZUSATZ_STANDORT)}' if ZUSATZ_STANDORT is not None else "nach Preisliste")
      + ', Zusatz-Planer '
      + (f'{euro_de(ZUSATZ_PLANER)}' if ZUSATZ_PLANER is not None else "nach Preisliste")
      + ', Zusatz-Betriebsleiter (ab 2.) '
      + (f'{euro_de(ZUSATZ_BL)}' if ZUSATZ_BL is not None else "nach Preisliste")
      + ' netto/Monat'
      + (f' ({kennzeichnung(PLANER_BLOCK) or TARIF_KENNZ})' if (kennzeichnung(PLANER_BLOCK) or TARIF_KENNZ) else '')
      + '. Erster Betriebsleiter inklusive.</p>')}

{tarif_vorschau_abschnitt()}

{rechner_abschnitt()}

{intelligence_abschnitt()}

{sect(f'''{kopfzeile("Tarifgrenzen & Wachstumsschutz",
      "Kundenweite Mitarbeiterzählung mit 14 Tagen Wachstumsschutz",
      "Feste Tarifklassen über alle Standorte — ohne versteckte Aufpreise innerhalb Ihrer Tarifgrenze.")}
<div class="tabelle-w" tabindex="0" role="region" aria-label="Tarifgrenzen, seitlich verschiebbar"><table class="tab">
<thead><tr><th>Tarif</th><th>Aktive MA</th><th>Toleranz ({int(WACHSTUM_TOL) if WACHSTUM_TOL is not None else 10} %)</th><th>Standorte inkl.</th><th>Planer inkl.</th><th>Inkl.-Pakete</th></tr></thead>
<tbody>
{"".join(
    f'<tr><td><strong>{s["name"]}</strong></td>'
    f'<td>bis {int(s["max_ma"]) if s.get("max_ma") is not None else "—"}</td>'
    f'<td>bis {int(s["wachstumsschutz_max"]) if s.get("wachstumsschutz_max") is not None else "—"}</td>'
    f'<td>{s["standorte_inkl"]}</td>'
    f'<td>{s["planer_inkl"]} (+{int(s["bl_inkl"])} BL)</td>'
    f'<td>{s["pakete_frei"]}</td></tr>'
    for s in STUFEN
)}
<tr><td><strong>Individual</strong></td><td>ab {int(KONTAKT_AB_MITARBEITER)}</td><td>nach Vereinbarung</td><td>nach Vereinbarung</td><td>nach Vereinbarung</td><td>nach Vereinbarung</td></tr>
</tbody></table></div>
<p class="klein">{rabatte_faq_satz()}</p>
{kennz_html(PLANER_BLOCK)}''')}

{sect(f'''{kopfzeile("Konditionen", "Rabatte, Add-ons, Support, Einrichtung und Services")}
<div class="tabelle-w" tabindex="0" role="region" aria-label="Konditionen, seitlich verschiebbar"><table class="tab tab-werte">
<thead><tr><th>Posten</th><th>Kondition</th><th>Stufe</th></tr></thead>
<tbody>{"".join(f"<tr><td>{was}</td><td><strong>{wert}</strong></td><td>{kennzeichnung(b) or 'buchbar'}</td></tr>"
               for b, was, wert in konditionen_zeilen())}</tbody>
</table></div>
<p class="klein">Alle Beträge netto zzgl. gesetzl. USt (19 %). Was im Einzelfall gilt, steht im Vertrag.</p>''')}

{sect(f'''{kopfzeile("Pakete", "Branchenpakete nach Kategorie",
      f"Stand der Pakete: {paket_stand_satz()}.")}
<div class="grid-4">{"".join(
    f'<article class="karte"><h3>{p["name"]}</h3><p class="klein">{KAT_NAMEN[paket_kat(p)]}</p>'
    + (f'<p class="tarif-preis klein-preis"><strong>+ {euro_de(paket_preis(p))}</strong>'
       f' <span>netto je Monat und Betrieb</span></p>' if paket_preis(p) is not None
       else f'<p class="preis-mini">{PAKET_VORB}</p>')
    + (kennz_html(paket_info(p["id"])) if (not paket_buchbar(p) or not BUCHUNG_AKTIV) else "")
    + f'<p>{p["kurz"]}</p>'
    f'<a class="paket-verweis" href="branchen.html#{p["id"]}" aria-label="Zum Paket {p["name"]}">Zum Paket</a></article>' for p in _BUCHBARE_PAKETE)}</div>
<p class="klein">{paket_hinweis_enterprise()}{f' <a href="branchen.html#weitere-branchen">{len(_GEPLANTE_PAKETE)} weitere geplante Branchenpakete (in Vorbereitung)</a>.' if _GEPLANTE_PAKETE else ''}</p>''', "sect-hell")}

{sect(kopfzeile("Leistungsumfang", "Was die Anwendung mitbringt") +
      '''<div class="grid-3">
      <div class="karte"><h3>Zugang für den Betriebsrat</h3><p>Rein lesender Prüfzugang auf
        Pläne und Modulprotokoll.</p></div>
      <div class="karte"><h3>Datenmitnahme</h3><p>Export in offenen Formaten aus der
        Anwendung.</p></div>
      <div class="karte"><h3>Einrichtung und Schulung</h3><p>Einrichtung und Datenübernahme
        nach der Konditionentabelle; Umfang der Schulung nach individueller
        Vereinbarung.</p></div>
      </div>
      <p class="klein">Konditionen, Supportzeiten und Leistungsumfang werden individuell vereinbart; für die Vorveröffentlichung gelten keine Zusagen.</p>''')}

{sect(kopfzeile("Fragen", "Was Betriebe zum Preis fragen") +
      faq_liste(preis_faq_liste()), "sect-hell")}

{cta("Rechnen Sie mit Ihren eigenen Zahlen",
     "Nennen Sie uns Mitarbeitende, Standorte und Branche — Sie bekommen ein Angebot "
     "zu den dann geltenden Preisen.")}
""")

# ── Sicherheit ──────────────────────────────────────────────────────────────
seiten["sicherheit.html"] = dict(
    title="Sicherheit und Datenschutz — CENTRIC",
    desc="Server in der EU, gestaffelte Zugriffstiefe, Protokoll, Auskunft nach "
         "Artikel 15, Auftragsverarbeitung nach Artikel 28 und Export in offenen Formaten.",
    body=f"""
{sect(kopfzeile("Sicherheit und Datenschutz",
                "Dienstpläne sind Personaldaten",
                "In einem Dienstplan steht, wer wann arbeitet, wer krank war und wer welche "
                "Qualifikation nicht mehr hat. Das ist kein Kalender — das ist der "
                "sensibelste Datenbestand vieler Betriebe.", tag="h1"), "sect-titel")}

{sect(karten([
    dict(icon="schloss", h="Server in der EU",
         t="Betrieb der Anwendung und Website auf einem virtuellen Server der IONOS SE in Spanien (EU). "
           "Übertragung ausschließlich über TLS. Eine optionale, derzeit deaktivierte Google-Ads-Erfolgsmessung "
           "gilt nur für die Marketingwebsite nach Einwilligung. Bei optionaler KI-Nutzung (Google Gemini Developer API, "
           "Paid Services) ist eine internationale Verarbeitung möglich (keine ausschließliche EU-Datenresidenz-Zusage)."),
    dict(icon="auge", h="Gestaffelte Zugriffstiefe",
         t="Sechs Rollen mit getrennten Rechten. Ein Sub-Planer ändert Einsätze nur in der "
           "eigenen Einheit. Rechte sind je Betrieb anpassbar."),
    dict(icon="haken", h="Betreibersicht ohne Beschäftigtennamen",
         t="Die Betreibersicht der Anwendung zeigt keine Namen, Dienstpläne, Zeiten oder "
           "Abwesenheiten der Beschäftigten. Sie zeigt Vertrags- und Abrechnungsangaben des "
           "Betriebs mit Ansprechperson und geänderte Anmeldeadressen, um Kontoübernahmen zu erkennen, "
           "je Person ohne Namen Rolle, Status sowie Ein- und Austrittsdatum für die Abrechnung und "
           "die Liste selbst angelegter Testbetriebe. Die in der Produktion aktive Lohnfreigabe durch "
           "einzeln benannte Personen und weitere optionale Funktionen können weitere Angaben bis zu Namen zeigen."),
    dict(icon="konto", h="Änderungen nachvollziehen",
         t="Planänderungen werden mit Zeitpunkt festgehalten. Ab der Freigabe eines Monats "
           "hält CENTRIC den damaligen Stand fest — Abweichungen davon bleiben sichtbar."),
    dict(icon="brief", h="Auskunft nach Artikel 15",
         t="Für eine einzelne Person auf Knopfdruck als Datei: die Daten, die der Betrieb in "
           "der Anwendung zu ihr führt."),
    dict(icon="export", h="Aufbewahrungsfristen",
         t="Je Betrieb einstellbar; voreingestellt sind 6 Monate für Stammdaten nach Austritt, "
           "24 Monate für Plan- und Zeitdaten und 3 Monate für Abwesenheitsgründe. Automatische Löschung derzeit aus; "
           "den Löschlauf löst die Leitung aus."),
], tag="h2"))}

{sect(f'''<div class="split split-eng">
  <div>
    <h2>Auftragsverarbeitung nach Artikel 28, schriftlich</h2>
    <p class="lead">CENTRIC verarbeitet Personaldaten in Ihrem Auftrag. Den Vertrag zur
      Auftragsverarbeitung samt technischen und organisatorischen Maßnahmen schicken wir
      Ihnen auf Anforderung. Echte Beschäftigtendaten gehören erst nach Abschluss der
      erforderlichen Vereinbarungen in die Anwendung — das Anfordern der Entwürfe allein genügt
      dafür nicht.</p>
    <ul class="tick gross">
      <li>AV-Vertrag nach Artikel 28 DSGVO (derzeit im Entwurf)</li>
      <li>Verzeichnis der technischen und organisatorischen Maßnahmen (derzeit im Entwurf)</li>
      <li>Unterauftragsverarbeiter: IONOS-AVV (09.12.2026, Anhang 2 V4.6; eigene AV im Entwurf)</li>
      <li>Optionale KI (CENTRIC Intelligence): Google Cloud EMEA Limited (DE-Ländertabelle) / Google LLC (Gemini Developer API, Paid Services; internationale Verarbeitung möglich, 55 Tage Missbrauchs- und Richtlinienprüfung, optionales API-Logging aus, kein Modelltraining, keine ZDR-Zusage; Entwicklungswerkzeuge strikt getrennt; kein unterzeichnetes Google-AVV-Datum unterstellt)</li>
      <li>Meldewege und Fristen bei Vorfällen (derzeit im Entwurf)</li>
      <li>Löschkonzept (derzeit im Entwurf)</li>
    </ul>
    <a class="btn btn-primary" href="kontakt.html#av">AV-Unterlagen anfordern</a>
  </div>
  <div class="karte karte-still">
    <h3>Mitbestimmung</h3>
    <p>Die Einführung eines Dienstplansystems ist mitbestimmungspflichtig. Dafür ist
      vorgesehen:</p>
    <ul class="tick">
      <li>Rein lesender Zugang für Betriebsratsmitglieder</li>
      <li>Einsicht in Pläne, Personalliste und Nachweise</li>
      <li>Je Modul Aktivierungsstand, Mitbestimmungsbestätigung und Modulprotokoll
        (ohne Grund und Aktenzeichen)</li>
      <li>Bestätigungen „Warnen statt sperren“ als Zählwerte, ohne Namen</li>
      <li>Keine verdeckte Leistungs- oder Verhaltenskontrolle</li>
    </ul>
  </div>
</div>''', "sect-dunkel", "av")}

{sect(kopfzeile("Betrieb", "Verfügbarkeit und Sicherungen") +
      '''<div class="grid-3">
      <div class="karte"><h3>Sicherungen</h3><p>Automatische App-Sicherungen, tägliches restic
        und IONOS Cloud Backup (Acronis; Region unbestätigt, keine Wiederherstellungszusage).
        Vollausgabe für eigene Sicherung außer Haus.</p></div>
      <div class="karte"><h3>Wartung</h3><p>Wartungsarbeiten werden so geplant, dass
        Beeinträchtigungen des laufenden Betriebs möglichst gering bleiben.</p></div>
      <div class="karte"><h3>Ausfall</h3><p>Exportierte Pläne liegen als Datei vor und
        bleiben ohne die Anwendung lesbar.</p></div>
      </div>''', "sect-hell")}

{sect(kopfzeile("Häufige Fragen", "Datenschutz in der Praxis") +
      faq_liste([
          ("Wo liegen unsere Daten?",
           "Anwendung und Website laufen auf einem virtuellen Server der IONOS SE in Spanien, einem Mitgliedstaat der EU. "
           "Bei optionaler Nutzung von CENTRIC Intelligence (Google Gemini Developer API, Paid Services) ist eine internationale "
           "Verarbeitung außerhalb der EU (u. a. USA) möglich; es besteht keine ausschließliche EU-Datenresidenz-Zusage "
           "(Grundlage: Google DPA, EU-US DPF / EU-SCCs, standardmäßige Pseudonymisierung). "
           "Ein Verzeichnis der eingesetzten Dienstleister mit Sitz und Zweck ist Teil der AV-Unterlagen."),
          ("Nutzen Sie Tracker oder Werbe-Cookies?",
           "Die Anwendung CENTRIC (app.centric-dienstplanung.de) arbeitet vollständig ohne Tracker "
           "und ohne Werbe-Cookies. Die Anmeldung mit Zugangscode setzt kein Cookie; ihr "
           "Sitzungsmerkmal behält der Browser nur auf Wunsch über das Schließen hinaus. Die "
           "Anmeldung mit E-Mail-Konto nutzt ein technisch notwendiges Sitzungs-Cookie. Auf dieser "
           "öffentlichen Marketingwebsite (centric-dienstplanung.de) ist derzeit ebenfalls kein "
           "Tracking und kein Werbe-Cookie aktiv; eine optionale Google-Ads-Erfolgsmessung ist "
           "technisch vorbereitet, wird jedoch ausschließlich nach ausdrücklicher Einwilligung "
           "aktiviert und lädt vorher keine Dienste von Google."),
          ("Kann der Betriebsrat mitlesen?",
           "Ja, das ist vorgesehen. Der Zugang ist rein lesend und umfasst Pläne, Personalliste "
           "und Nachweise, je Modul den Aktivierungsstand, die Mitbestimmungsbestätigung und das "
           "Modulprotokoll (ohne Grund und Aktenzeichen) sowie die Bestätigungen „Warnen statt "
           "sperren“ als Zählwerte. Kontaktdaten, Konten und Anträge einzelner Beschäftigter "
           "sieht der Betriebsrat nicht."),
          ("Was passiert bei Kündigung mit unseren Daten?",
           "Die Anwendung exportiert in offenen Formaten. Umfang, Fristen und Löschung nach "
           "Vertragsende werden individuell vereinbart."),
          ("Werden Beschäftigte überwacht?",
           "Nein. CENTRIC wertet aus, was für die Planung nötig ist — Belastung, Stunden, "
           "Qualifikationen. Es gibt keine verdeckte Auswertung."),
      ]))}

{cta("Prüfen Sie uns vor der Unterschrift",
     "Auf Anforderung schicken wir die Entwürfe von AV-Vertrag und TOM-Verzeichnis sowie die Unterauftragsverarbeiter — "
     "damit Ihr Datenschutzbeauftragter prüfen kann, bevor die Vereinbarungen abgeschlossen und echte "
     "Beschäftigtendaten eingestellt werden.")}
""")

# ── Über uns ────────────────────────────────────────────────────────────────
seiten["ueber-uns.html"] = dict(
    title="Über uns — CENTRIC",
    desc="Wer hinter CENTRIC steht: eine Software für Betriebe im durchgehenden "
         "Schichtbetrieb, gebaut aus der Planungspraxis heraus.",
    body=f"""
{sect(kopfzeile("Über uns", "Wir bauen für die Schicht, nicht für das Büro",
                "CENTRIC ist aus der Beobachtung entstanden, dass Dienstplanung in "
                "durchgehenden Betrieben etwas anderes ist als Terminplanung — und dass "
                "viele Programme so tun, als wäre es dasselbe.", tag="h1"), "sect-titel")}

{sect(f'''<div class="split">
  <div>
    <h2>Die eine Entscheidung, aus der alles folgt</h2>
    <p>Am Anfang stand die Frage, was ein Dienstplan eigentlich ist. Die übliche Antwort
      lautet: eine Liste von Tagen. Aus dieser Antwort folgen Rollouts, Jahresgrenzen und
      Systeme, die im November hektisch werden.</p>
    <p>Unsere Antwort lautet: ein Zyklus und ein Startpunkt. Aus dieser Antwort folgt alles
      andere — dass jeder Tag der Vergangenheit und Zukunft berechenbar ist, dass eine
      Änderung am Zyklus rückwärts wie vorwärts wirkt, dass es keinen Zustand gibt, den jemand
      nachpflegen muss.</p>
    <p>Diese Entscheidung ist unbequem, weil sie mehr Arithmetik verlangt. Sie ist der
      Grund, warum CENTRIC an der Stelle einfach ist, an der es darauf ankommt.</p>
  </div>
  <div class="zyklus-box">{zyklusleiste()}</div>
</div>''', "sect-dunkel")}

{sect(kopfzeile("Haltung", "Woran wir uns halten") +
      karten([
          dict(h="Prüfen statt melden",
               t="Ein Verstoß, der erst in der Abrechnung auffällt, ist kein Hinweis mehr, "
                 "sondern ein Vorgang. CENTRIC prüft laufend am Plan."),
          dict(h="Keine stillschweigende Annahme",
               t="Wer abwesend ist, wird nicht stillschweigend eingeteilt: CENTRIC meldet den "
                 "Konflikt und trägt den Dienst nur mit ausdrücklicher Bestätigung ein."),
          dict(h="Ihre Daten gehören Ihnen",
               t="Die Anwendung exportiert in offenen Formaten; Umfang und Bedingungen werden individuell vereinbart."),
          dict(h="Mehr Mitarbeiter. Gleicher Preis.",
               t="Feste Tarifklassen über alle Standorte (50, 150, 300, 500 aktive Mitarbeitende) "
                 "und Individual auf Anfrage ab 501. Standortübergreifende Planung ab Basis; "
                 "zusätzliche Standorte und Planer transparent einzeln zubuchbar, 14 Tage Wachstumsschutz."),
          dict(h="Wir führen Ihren Betrieb nicht",
               t="Wir verkaufen Software. Die Betreibersicht der Anwendung zeigt derzeit keine Namen, "
                 "Dienstpläne, Zeiten oder Abwesenheiten der Beschäftigten."),
          dict(h="Barrierefreiheit als Anspruch",
               t="Kontraste, Tastaturbedienung und Vorlesbarkeit sind unser Anspruch. Für die "
                 "Anwendung liegt noch keine Erklärung zur Barrierefreiheit vor."),
      ]), "sect-hell")}

{sect(f'''{kopfzeile("Zahlen", "CENTRIC in Zahlen")}
<div class="zahlen">
  <div><strong>24</strong><span>Tage im gezeigten Rechenbeispiel</span></div>
  <div><strong>6</strong><span>Rollen vom Betreiber bis zum Betriebsrat</span></div>
  <div><strong>{len(PAKETE)}</strong><span>{paket_zahlen_text()}</span></div>
</div>''')}

{sect(kopfzeile("Arbeiten bei CENTRIC", "Kleines Team, lange Entscheidungen",
                "Wir stellen selten ein und dann für lange. Wenn Sie Planungspraxis aus "
                "einem Schichtbetrieb mitbringen — aus der Pflege, dem Objektschutz, der "
                "Anlagenfahrweise — interessiert uns das mehr als ein Lebenslauf.") +
      '''<div class="grid-2">
      <div class="karte"><h3>Was wir suchen</h3><ul class="tick">
        <li>Menschen, die selbst Dienstpläne verantwortet haben</li>
        <li>Entwicklung mit Sinn für Korrektheit vor Geschwindigkeit</li>
        <li>Kundenbetreuung, die den Betrieb versteht, nicht nur die Software</li></ul></div>
      <div class="karte"><h3>Wie Sie sich melden</h3>
        <p>Keine Formulare, keine Fristen. Schreiben Sie uns, woran Sie in Ihrem letzten
           Dienstplan gescheitert sind und wie Sie es gelöst hätten.</p>
        <p><a href="mailto:info@centric-dienstplanung.de">info@centric-dienstplanung.de</a></p>
      </div></div>''', "sect-hell", "arbeiten")}

{cta()}
""")

# ── Wissen (Übersicht) ──────────────────────────────────────────────────────
ARTIKEL = [
    ("wissen-rotation.html", "Grundlagen",
     "Warum ein Dienstplan keine Liste sein sollte",
     "Rollouts erzeugen Jahresgrenzen, doppelte Wahrheiten und Nachpflege. Was sich ändert, "
     "wenn man statt der Tage die Regel speichert — und was das für die Praxis bedeutet.",
     "9 Minuten"),
]
seiten["wissen.html"] = dict(
    title="Wissen — CENTRIC",
    desc="Warum ein Dienstplan keine Liste sein sollte: ein Beitrag zur Schichtplanung im "
         "durchgehenden Betrieb.",
    body=f"""
{sect(kopfzeile("Wissen", "Aus der Planungspraxis",
                "Kein Blog über uns, sondern Material zur Planungsentscheidung.", tag="h1"), "sect-titel")}
{sect('<div class="artikel-liste">' + "".join(
    f'<article class="artikel-eintrag"><h2>'
    f'<a href="{h}">{t}</a></h2><p>{txt}</p><p class="klein">{k}, {dauer} Lesezeit</p></article>'
    for h, k, t, txt, dauer in ARTIKEL) + "</div>")}
{sect('''<div class="cta">
  <div class="cta-text"><h2>Handbuch statt Hotline</h2>
    <p>Die Anwendung enthält ein Handbuch für den Weg von der Einrichtung bis zum laufenden
       Betrieb.</p></div>
  <div class="cta-akt"><a class="btn btn-primary btn-gross" href="kontakt.html#demo">
    Vorführung anfragen</a></div>
</div>''', "sect-cta")}
""")

# ── Artikel ─────────────────────────────────────────────────────────────────
seiten["wissen-rotation.html"] = dict(
    title="Warum ein Dienstplan keine Liste sein sollte — CENTRIC",
    desc="Rollouts erzeugen Jahresgrenzen und Nachpflege. Was sich ändert, wenn man statt "
         "der einzelnen Tage die Regel speichert: Zyklus und Startpunkt je Gruppe.",
    body=f"""
{sect('''<h1>Warum ein Dienstplan keine Liste sein sollte</h1>
<p class="lead">Viele Dienstplanprogramme speichern Tage. Das ist bequem, solange man
nach vorne schaut, und es ist der Grund für die meisten Probleme, die im November
auftauchen.</p>
<p class="klein">Grundlagen, 9 Minuten Lesezeit.</p>''', "sect-titel")}

{sect(f'''<div class="artikel-text">
<p>Ein Dienstplan im durchgehenden Schichtbetrieb ist selten willkürlich. Er folgt einem
Modell: einem Zyklus über eine bestimmte Zahl von Wochen, den mehrere Gruppen gemeinsam
durchlaufen — jede um einen festen Betrag versetzt. Genau diese beiden Angaben, Zyklus und
Startpunkt, enthalten den vollständigen Plan.</p>

<h2>Was beim Ausrollen verloren geht</h2>
<p>Die übliche Umsetzung erzeugt aus dem Modell eine Liste: für jeden Tag und jede Person
ein Eintrag, gespeichert bis zu einem Horizont — meist das Jahresende. Das funktioniert,
bis eine der drei folgenden Situationen eintritt.</p>
<p><strong>Erstens die Grenze.</strong> Jemand fragt, wer im März des übernächsten Jahres
Nachtdienst hat. Die Antwort steht nicht im System, weil so weit nicht ausgerollt wurde.
Also wird ausgerollt — und ab jetzt gibt es Daten, die niemand geprüft hat.</p>
<p><strong>Zweitens die Änderung.</strong> Das Modell wird angepasst. Die ausgerollten Tage
sind davon nicht betroffen; sie müssen neu erzeugt werden. Dabei stellt sich die Frage,
was mit den bereits eingetragenen Abweichungen geschieht — und hier entstehen die Fehler,
die später niemand mehr zuordnen kann.</p>
<p><strong>Drittens die Rückschau.</strong> Wer wissen will, welches Muster vor zwei Jahren
galt, findet die damaligen Tage — aber nicht die Regel, aus der sie entstanden sind. Die
Begründung ist verloren, obwohl sie der eigentliche Inhalt war.</p>

<h2>Die Regel speichern statt das Ergebnis</h2>
<p>CENTRIC speichert je Gruppe zwei Werte: den Zyklus und den Tag, an dem diese Gruppe ihn
begonnen hat. Der Dienst einer Person an einem beliebigen Datum ergibt sich aus der
Differenz zwischen diesem Datum und dem Startpunkt, geteilt durch die Zykluslänge — der
Rest bestimmt die Position im Zyklus.</p>
<p>Das ist keine Optimierung, sondern eine andere Beschreibung desselben Sachverhalts. Aus
ihr folgt unmittelbar:</p>
<ul class="tick gross">
<li>Jeder Tag ist berechenbar — auch der 14. März in vierzig Jahren, auch rückwärts</li>
<li>Es gibt keine Jahresgrenze, weil es keinen Horizont gibt</li>
<li>Eine Änderung am Zyklus wirkt sofort rückwärts wie vorwärts; abgeschlossene Monate behalten ihre Ist-Stunden</li>
<li>Es existiert kein Zustand, der nachgepflegt werden müsste</li>
</ul>

{zyklusleiste("Derselbe Zyklus, sechs Gruppen. Gespeichert ist nur, wo jede Gruppe darin steht — aus diesen beiden Angaben entsteht jeder Tag. ")}

<h2>Wo die Abweichung bleibt</h2>
<p>Kein Betrieb läuft ein Jahr lang nach Modell. Es gibt Krankmeldungen, Einsprünge,
getauschte Dienste. Diese Abweichungen werden einzeln gespeichert — als Ausnahme zu einem
bestimmten Datum und einer bestimmten Person.</p>
<p>Der Unterschied zur Liste ist entscheidend: Die Abweichung überschreibt die Regel nicht,
sie tritt neben sie. Man kann jederzeit fragen, was eigentlich geplant war und was
tatsächlich geschah — und die Antwort ist nicht rekonstruiert, sondern gespeichert.</p>

<h2>Warum der Plan trotzdem ausgeschrieben wird</h2>
<p>Ein gerechneter Plan nützt nichts, wenn er das System nicht verlässt. Für den Aushang,
die Lohnbuchhaltung und den Nachweis gegenüber einem
Auftraggeber wird der Plan als Liste erzeugt — vollständig, für jeden gewünschten Zeitraum.</p>
<p>Der Unterschied ist, dass diese Liste ein Ausdruck ist und keine Wahrheit. Sie wird bei
Bedarf neu erzeugt und niemals nachgepflegt.</p>

<h2>Was das im Alltag bedeutet</h2>
<p>Die Umstellung merkt man an unspektakulären Stellen. Der Jahreswechsel ist kein Termin
mehr. Die Frage nach einem Datum in ferner Zukunft ist genauso schnell beantwortet wie die
nach morgen. Und wenn ein Modell geändert wird, gibt es genau eine Stelle, an der das
geschieht.</p>
<p class="art-schluss">Nichts wird ausgerollt — jeder Tag wird gerechnet.</p>
</div>''')}

{sect('''<div class="cta">
  <div class="cta-text"><h2>Rechnen Sie es an Ihrem Modell nach</h2>
    <p>Nennen Sie uns Zykluslänge, Gruppenzahl und Versatz. In der Vorführung sehen Sie
       Ihren eigenen Plan — für jedes Datum, das Sie nennen.</p></div>
  <div class="cta-akt"><a class="btn btn-primary btn-gross" href="kontakt.html#demo">
    Vorführung anfragen</a></div>
</div>''', "sect-cta")}
""")

# ── FAQ ─────────────────────────────────────────────────────────────────────
seiten["faq.html"] = dict(
    title="Häufige Fragen — CENTRIC",
    desc="Antworten zu Einführung, Rotationsmodellen, Arbeitszeitprüfung, Preisen, "
         "Datenschutz und Mitbestimmung.",
    body=f"""
{sect(kopfzeile("Häufige Fragen", "Antworten, bevor Sie fragen müssen",
                "Ist Ihre Frage nicht dabei, schreiben Sie uns.", tag="h1"), "sect-titel")}

{sect('<h2>Einführung</h2>' + faq_liste([
    ("Wie lange dauert die Einrichtung?",
     "Was Zeit kostet, ist meist nicht die Software, sondern die Klärung der eigenen Regeln — Mindestbesetzung, Qualifikationen, "
     "Grenzwerte. Diese Klärung nehmen wir Ihnen nicht ab, aber wir führen durch sie hindurch."),
    ("Können wir unsere Personalliste übernehmen?",
     "Personenlisten lassen sich als CSV-Datei mit Vorschau einlesen. Einzelne Personen "
     "werden in der Anwendung angelegt, mit Wochenstunden, Einheit, Qualifikationen und "
     "Zugangsart. Echte Personallisten bitte erst nach Abschluss der Vereinbarungen einlesen."),
    ("Müssen wir unser Rotationsmodell ändern?",
     "In der Regel nicht. CENTRIC bringt Vorlagen für gängige Drei-, Vier- und "
     "Fünfgruppenmodelle sowie Vollkonti-Vorlagen mit; eigene Zyklen sind bis zu sechs "
     "Wochen möglich."),
    ("Laufen wir eine Zeit lang parallel?",
     "Das empfehlen wir für einen Monat. Ab der ersten Freigabe hält CENTRIC den Stand fest, "
     "und Sie sehen im Vergleich, ob Ihr Modell korrekt abgebildet ist."),
]) + '<h2>Planung und Recht</h2>' + faq_liste([
    ("Was prüft CENTRIC automatisch?",
     "Ruhezeit, Ruhepausen, Dienste über zehn Stunden, Dienste und Nachtdienste in Folge, "
     "Mindestbesetzung und Qualifikationen — laufend am Plan. Den Ausgleichszeitraum nach "
     "§ 3 Arbeitszeitgesetz zeigt die Ansicht „Prüfung“. Eine wöchentliche Höchstarbeitszeit "
     "prüft CENTRIC nicht vollständig."),
    ("Sind zwölfstündige Dienste zulässig?",
     "Nach dem Arbeitszeitgesetz nur, wenn im Schnitt über sechs Monate acht Stunden je "
     "Werktag nicht überschritten werden oder erhebliche Bereitschaftsanteile vorliegen. "
     "CENTRIC weist auf diese Bedingung hin und rechnet den Ausgleich mit."),
    ("Was passiert bei einem abgelaufenen Nachweis?",
     "Vor und nach Ablauf wird gewarnt; die Bestätigung steht im Protokoll."),
    ("Wie findet CENTRIC Ersatz?",
     "Es schlägt Personen vor, geordnet nach Eignung. Wer nicht kann, steht unten mit "
     "Begründung. Die Schnellbesetzung aus dem Lagebild zeigt vor dem Eintragen die "
     "Folgen: Ruhezeit, Wochenstunden, benachbarte Dienste."),
    ("Rechnet CENTRIC Zuschläge?",
     "Es rechnet Stunden, keine Beträge. Zuschlagsarten und Zeitanteile gehen an die "
     "Lohnbuchhaltung — Stundensätze und Steuerfreibeträge gehören dorthin, nicht in die "
     "Planung."),
]) + '<h2>Preise und Vertrag</h2>' + faq_liste(preis_faq_liste()) + '<h2>Betrieb und Technik</h2>' + faq_liste([
    ("Brauchen unsere Mitarbeiter eine App?",
     "Nein. Der eigene Plan und Anträge laufen direkt im Browser — sowohl auf "
     "dem Desktop als auch auf dem Smartphone, ohne App-Installation. Mobile Ansicht "
     "(abschließende Echtgeräte-Abnahme auf iOS und Android) und Zeiterfassung (Stempeln) "
     "sind in der Leistungsübersicht weiterhin als „in Vorbereitung“ gekennzeichnet."),
    ("Funktioniert der Plan ohne Netz?",
     "Exportierte Pläne liegen als Datei vor und bleiben ohne Verbindung lesbar. "
     "Änderungen brauchen die Anwendung."),
    ("Wo liegen die Daten?",
     "Auf einem virtuellen Server der IONOS SE in Spanien, einem Mitgliedstaat der EU. "
     "Details stehen in den AV-Unterlagen."),
    ("Wie kommen die Daten zur Lohnbuchhaltung?",
     "CENTRIC bereitet die Lohnabrechnung vor, es rechnet sie nicht. Der Lohnexport erzeugt "
     "eine CSV-Datei im DATEV-nahen Format mit Stunden je Person und Lohnart; sie ist kein "
     "amtliches DATEV-Importformat. Den Import in Ihre Lohnsoftware prüfen wir mit dem "
     "Pilotbetrieb, die Lohnartennummern stimmen wir vor der Einrichtung mit Ihrer "
     "Lohnbuchhaltung ab."),
]))}

{cta("Frage nicht dabei?", "Schreiben Sie uns eine Zeile.")}
""")

# ── Kontakt ─────────────────────────────────────────────────────────────────
seiten["kontakt.html"] = dict(
    title="Kontakt — CENTRIC",
    desc="Vorführung oder Testzugang anfragen, AV-Unterlagen anfordern oder Support erreichen.",
    body=f"""
{sect(kopfzeile("Kontakt", "Sprechen Sie mit jemandem, der plant",
                "Schreiben Sie uns oder rufen Sie an. Konditionen, Supportzeiten und Leistungsumfang werden individuell vereinbart; für die Vorveröffentlichung gelten keine Zusagen.",
                tag="h1"), "sect-titel")}

{sect(f'''<div class="kontakt" id="demo">
  <form class="k-form" id="kform" novalidate method="dialog">
    <h2>Vorführung oder Test anfragen</h2>
    <noscript><p class="klein"><strong>Ohne JavaScript kann das Formular nichts senden.</strong> Schreiben Sie direkt an
      <a href="mailto:info@centric-dienstplanung.de">info@centric-dienstplanung.de</a>.</p></noscript>
    <p class="klein">Alle Felder mit * sind nötig. Das Formular öffnet Ihr E-Mail-Programm
      mit der fertigen Nachricht — es werden keine Daten an uns übertragen, bevor Sie
      selbst senden.</p>
    <div class="feld"><label for="k-name">Name *</label>
      <input id="k-name" name="name" type="text" required autocomplete="name"></div>
    <div class="feld"><label for="k-betrieb">Betrieb</label>
      <input id="k-betrieb" name="betrieb" type="text" autocomplete="organization"></div>
    <div class="feld"><label for="k-mail">E-Mail *</label>
      <input id="k-mail" name="mail" type="email" required autocomplete="email"></div>
    <div class="feld"><label for="k-tel">Telefon</label>
      <input id="k-tel" name="tel" type="tel" autocomplete="tel"></div>
    <div class="feld"><label for="k-branche">Branche</label>
      <select id="k-branche" name="branche">
        <option>Sicherheitsdienst</option><option>Pflege</option><option>Klinik</option>
        <option>Industrie und Anlagen</option><option>Andere</option></select></div>
    <div class="feld"><label for="k-standorte">Standorte</label>
      <input id="k-standorte" name="standorte" type="number" min="1" value="1"></div>
    <div class="feld feld-voll"><label for="k-anliegen">Anliegen</label>
      <select id="k-anliegen" name="anliegen">
        <option data-anliegen="vorfuehrung">Vorführung anfragen</option><option data-anliegen="testzugang">Testzugang anfordern</option>
        <option data-anliegen="angebot">Angebot anfordern</option><option data-anliegen="av">AV-Unterlagen anfordern</option>
        <option data-anliegen="support">Support</option></select></div>
    <div class="feld feld-voll"><label for="k-text">Ihr Modell in zwei Sätzen</label>
      <textarea id="k-text" name="text" rows="4"
        placeholder="Zum Beispiel: 24-Tage-Zyklus, sechs Gruppen, Versatz vier Tage, drei Objekte."></textarea></div>
    <div class="feld feld-voll"><div class="check check-ds"><label class="check-box" for="k-ds"><input type="checkbox" id="k-ds" required aria-labelledby="k-ds-text"></label>
      <span class="check-text" id="k-ds-text"><a href="datenschutz.html">Datenschutzerklärung</a> zur Kenntnis genommen (Art. 6 Abs. 1 lit. b/f DSGVO, keine Einwilligung). *</span></div></div>
    <button class="btn btn-primary btn-gross" type="submit">Nachricht vorbereiten</button>
    <p class="k-hinweis" id="k-hinweis" role="status"></p>
  </form>

  <aside class="k-seite">
    <div class="karte" id="anmelden">
      <h3>Anmelden</h3>
      <p>Die Anmeldung in der Anwendung läuft über den Zugangscode, den Ihr Betrieb
         ausgegeben hat. Ist er verloren, stellt Ihr Betrieb ihn neu aus.</p>
      <p><a class="btn" href="{APP_EINSTIEG}">Zur Anmeldung</a></p>
      <p><a href="mailto:info@centric-dienstplanung.de">info@centric-dienstplanung.de</a></p>
    </div>
    <div class="karte" id="support">
      <h3>Support</h3>
      <p>Supportzeiten und Supportleistungen werden individuell vereinbart.</p>
      <p><a href="tel:+4917663872955">0176 63872955</a><br>
         <a href="mailto:info@centric-dienstplanung.de">info@centric-dienstplanung.de</a></p>
    </div>
    <div class="karte" id="av">
      <h3>Datenschutz und AV</h3>
      <p>AV-Vertrag/TOM (Entwürfe) und Unterauftragsverarbeiter (IONOS-AVV 09.12.2026,
         Anhang 2 V4.6) auf Anforderung. Echtdaten erst nach Abschluss eingeben.</p>
      <p><a href="mailto:info@centric-dienstplanung.de">info@centric-dienstplanung.de</a></p>
    </div>
    <div class="karte karte-still">
      <h3>Anschrift</h3>
      <p>CENTRIC Dienstplanung<br>Rinat Schmidt (Einzelunternehmen)<br>Berliner Straße 49<br>64839 Münster<br>Deutschland</p>
      <p class="klein">Post erreicht uns hier; für alles Dringende nutzen Sie bitte
         Telefon oder E-Mail.</p>
    </div>
  </aside>
</div>''')}
""")

_IMPRESSUM_EU_UST_PREFIXE = frozenset({
    "AT", "BE", "BG", "CY", "CZ", "DK", "EE", "EL", "ES", "FI",
    "FR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL",
    "PL", "PT", "RO", "SE", "SI", "SK", "XI",
})


_IMPRESSUM_VERBOTENE_MUSTER_RE = re.compile(
    r"(?:in\s+beantragung|betreiberentscheidung|noch\s+nicht\s+zugeteilt|steuernummer|steuer[-\s]?id\b|gl(?:ä|ae)ubiger[-\s]?id\b|\bplatzhalter\b|\btodo\b|xxx)",
    re.I,
)


def _impressum_platzhalter(wert):
    if _IMPRESSUM_VERBOTENE_MUSTER_RE.search(wert) or re.search(
        r"(?:\b(?:muster|beispiel|synthetisch|dummy|d-13|zu_klaeren|tbd)\b|\[(?:d-13|zu_klaeren|offen))",
        wert,
        re.I,
    ):
        return True
    kompakt = re.sub(r"\s+", "", wert).upper()
    return bool(re.match(r"^(?:DE0{6,}|DE0{9}-\d{5}|DE\d{9}-0{5}|[A-Z]{2}0{5,}|XX)", kompakt, re.I))


def _impressum_ist_glaeubiger_id(kompakt):
    if "-" in kompakt or "/" in kompakt or re.fullmatch(r"DE\d{9}", kompakt):
        return False
    if re.fullmatch(r"[A-Z]{2}\d{2}ZZZ[A-Z0-9]{1,28}", kompakt):
        return True
    if re.fullmatch(r"DE\d{2}[A-Z0-9]{3}[A-Z0-9]{11}", kompakt):
        return True
    m = re.fullmatch(r"[A-Z]{2}(\d{2})[A-Z0-9]{3}([A-Z0-9]{1,28})", kompakt)
    if not m or not (2 <= int(m.group(1)) <= 98):
        return False
    bereich = m.group(2) + kompakt[:4]
    rest = 0
    for ch in bereich:
        o = ord(ch)
        if 48 <= o <= 57:
            rest = (rest * 10 + (o - 48)) % 97
        elif 65 <= o <= 90:
            rest = (rest * 100 + (o - 55)) % 97
        else:
            return False
    if rest != 1:
        return False
    if len(kompakt) > 14:
        return True
    return not bool(
        re.fullmatch(r"[A-Z]{2}\d{8,12}", kompakt)
        or re.fullmatch(r"ATU\d{8}", kompakt)
        or re.fullmatch(r"NL\d{9}B\d{2}", kompakt)
        or re.fullmatch(r"ES[A-Z0-9]\d{7}[A-Z0-9]", kompakt)
        or re.fullmatch(r"IE\d{7}[A-Z]{1,2}", kompakt)
        or re.fullmatch(r"CY\d{8}[A-Z]", kompakt)
    )


def _impressum_ist_steuer_id_oder_stnr(roh):
    s = roh.strip()
    if re.fullmatch(r"\d[\d\s-]*\d", s) and "/" not in s and len(re.sub(r"[\s-]", "", s)) == 11:
        return True
    kompakt = re.sub(r"\s+", "", s)
    if re.fullmatch(r"\d{13}", kompakt):
        return True
    sauber = re.sub(r"\s*/\s*", "/", s)
    if re.fullmatch(r"\d+(?:/\d+){1,3}", sauber) and 10 <= len(sauber.replace("/", "")) <= 13:
        return True
    return False


_IMPRESSUM_API_TEXT_FELDER = (
    "firma",
    "rechtsform",
    "geschaeftsfuehrung",
    "anschrift",
    "email",
    "telefon",
    "website",
    "registergericht",
    "registernummer",
)
_IMPRESSUM_API_ALLOWLIST = frozenset(_IMPRESSUM_API_TEXT_FELDER + ("ustId", "wirtschaftsIdNr"))
_IMPRESSUM_TOP_LEVEL_ALLOWLIST = frozenset(("ok", "impressum"))
_IMPRESSUM_STEUERZEICHEN_RE = re.compile(r"[\x00-\x1f\x7f]")


def _impressum_ust_id_pruefen(roh):
    k_ust = re.sub(r"\s+", "", roh.strip()).upper()
    if (
        k_ust
        and not _impressum_platzhalter(roh.strip())
        and not re.fullmatch(r"DE\d{9}-\d+", k_ust)
        and not _impressum_ist_glaeubiger_id(k_ust)
        and not _impressum_ist_steuer_id_oder_stnr(roh.strip())
        and (
            re.fullmatch(r"DE\d{9}", k_ust)
            if k_ust.startswith("DE")
            else bool(k_ust[:2] in _IMPRESSUM_EU_UST_PREFIXE and re.fullmatch(r"[A-Z]{2}[0-9A-Z+*]{2,12}", k_ust))
        )
    ):
        return k_ust
    return None


def _impressum_w_id_nr_pruefen(roh):
    k_w = re.sub(r"\s+", "", roh.strip()).upper()
    if (
        k_w
        and not _impressum_platzhalter(roh.strip())
        and not _impressum_ist_glaeubiger_id(k_w)
        and not _impressum_ist_steuer_id_oder_stnr(roh.strip())
        and re.fullmatch(r"DE\d{9}-(?!00000)\d{5}", k_w)
    ):
        return k_w
    return None


def impressum_oeffentliche_kennungen_dict():
    """Liest ausschließlich bestätigte öffentliche Steuerkennungen (Positivliste)."""
    aus = {}
    if os.environ.get("CENTRIC_IMPRESSUM_UST_ID_BESTAETIGT") == "true":
        k_ust = _impressum_ust_id_pruefen(os.environ.get("CENTRIC_IMPRESSUM_UST_ID", ""))
        if k_ust:
            aus["ustId"] = k_ust
    if os.environ.get("CENTRIC_IMPRESSUM_W_ID_NR_BESTAETIGT") == "true":
        k_w = _impressum_w_id_nr_pruefen(os.environ.get("CENTRIC_IMPRESSUM_W_ID_NR", ""))
        if k_w:
            aus["wirtschaftsIdNr"] = k_w
    return aus


def impressum_oeffentliche_kennungen():
    """Explizite Positivliste fuer oeffentliche Steuerkennungen im Impressum.
    Liest ausschliesslich CENTRIC_IMPRESSUM_UST_ID (+ _BESTAETIGT=true) und
    CENTRIC_IMPRESSUM_W_ID_NR (+ _BESTAETIGT=true). Gibt ohne gueltige,
    bestaetigte Kennung nichts aus (keine Platzhalter, keine Steuernummer).
    """
    _esc = lambda t: str(t).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;").replace("'", "&#x27;")
    kennungen = impressum_oeffentliche_kennungen_dict()
    zeilen = []
    if "ustId" in kennungen:
        zeilen.append(f"<p>Umsatzsteuer-Identifikationsnummer (§ 27a UStG): {_esc(kennungen['ustId'])}</p>")
    if "wirtschaftsIdNr" in kennungen:
        zeilen.append(f"<p>Wirtschafts-Identifikationsnummer (§ 139c AO): {_esc(kennungen['wirtschaftsIdNr'])}</p>")
    return "\n".join(zeilen)


def _impressum_klartext(html):
    text = re.sub(r"<br\s*/?>", " ", html, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = (text.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
            .replace("&quot;", '"').replace("&#x27;", "'").replace("&nbsp;", " "))
    return re.sub(r"\s+", " ", text).strip()


def _impressum_norm_text(wert):
    return re.sub(r"[^a-z0-9äöüß]+", " ", wert.lower()).strip()


def _impressum_norm_tel(wert):
    nur = re.sub(r"[\s/\-()]+", "", wert.strip())
    if nur.startswith("+49"):
        nur = "0" + nur[3:]
    elif nur.startswith("0049"):
        nur = "0" + nur[4:]
    return re.sub(r"\D+", "", nur)


def impressum_paritaet_pruefen(api_daten, build_kennungen=None, impressum_html=None):
    """Offline-Paritätscheck gegen das Allowlist-Schema von GET /api/impressum.

    Gibt niemals vertrauliche Werte zurück (nur Feldnamen bei unzulässigen Schlüsseln).
    """
    fehler = []
    warnungen = []
    if not isinstance(api_daten, dict):
        return {"ok": False, "fehler": ["Impressum-API-JSON muss ein Objekt sein."], "warnungen": [], "felder": []}

    if "impressum" in api_daten:
        unerlaubt_oben = sorted(k for k in api_daten if k not in _IMPRESSUM_TOP_LEVEL_ALLOWLIST)
        if unerlaubt_oben:
            fehler.append(f"Unerlaubte Felder auf oberster Ebene: {', '.join(unerlaubt_oben)}")
        if "ok" in api_daten and api_daten["ok"] is not True:
            fehler.append("Impressum-API-Antwort hat ok != true.")
        imp = api_daten["impressum"]
        if not isinstance(imp, dict):
            fehler.append("Feld 'impressum' muss ein Objekt sein.")
            return {"ok": False, "fehler": fehler, "warnungen": warnungen, "felder": []}
    else:
        if "ok" in api_daten:
            fehler.append("Feld 'impressum' fehlt in API-Antwort.")
            return {"ok": False, "fehler": fehler, "warnungen": warnungen, "felder": []}
        imp = api_daten

    unerlaubt = sorted(k for k in imp if k not in _IMPRESSUM_API_ALLOWLIST)
    if unerlaubt:
        fehler.append(f"Unzulässige/vertrauliche Felder im Impressum-Objekt: {', '.join(unerlaubt)}")

    bereinigt = {}
    for feld in _IMPRESSUM_API_TEXT_FELDER:
        if feld not in imp:
            continue
        wert = imp[feld]
        if not isinstance(wert, str):
            fehler.append(f"Feld '{feld}' muss ein Text sein.")
            continue
        if _IMPRESSUM_STEUERZEICHEN_RE.search(wert.replace("\r", "").replace("\n", "")):
            fehler.append(f"Feld '{feld}' enthält unzulässige Steuerzeichen.")
            continue
        t = wert.strip()
        if not t or _impressum_platzhalter(t):
            fehler.append(f"Feld '{feld}' enthält Platzhalter, 'in Beantragung' oder ist leer.")
            continue
        bereinigt[feld] = t

    if "ustId" in imp:
        wert = imp["ustId"]
        norm = _impressum_ust_id_pruefen(wert) if isinstance(wert, str) else None
        if not norm:
            fehler.append("Feld 'ustId' ist ungültig, Platzhalter, 'in Beantragung' oder falscher Kennungstyp.")
        else:
            bereinigt["ustId"] = norm

    if "wirtschaftsIdNr" in imp:
        wert = imp["wirtschaftsIdNr"]
        norm = _impressum_w_id_nr_pruefen(wert) if isinstance(wert, str) else None
        if not norm:
            fehler.append("Feld 'wirtschaftsIdNr' ist ungültig, Platzhalter, 'in Beantragung' oder falscher Kennungstyp.")
        else:
            bereinigt["wirtschaftsIdNr"] = norm

    if build_kennungen is None:
        build_kennungen = impressum_oeffentliche_kennungen_dict()
    if impressum_html is None:
        impressum_html = seiten["impressum.html"]["body"]

    for schluessel in ("ustId", "wirtschaftsIdNr"):
        api_wert = bereinigt.get(schluessel)
        build_wert = build_kennungen.get(schluessel)
        if schluessel in imp and not api_wert:
            continue
        if api_wert != build_wert:
            warnungen.append(
                f"Paritätsabweichung bei '{schluessel}': API={'gesetzt' if api_wert else 'fehlt'} vs. Build={'gesetzt' if build_wert else 'fehlt'}."
            )

    klartext = _impressum_klartext(impressum_html)
    norm_html = _impressum_norm_text(klartext)
    norm_tel_html = _impressum_norm_tel(klartext)
    for feld in _IMPRESSUM_API_TEXT_FELDER:
        if feld not in bereinigt:
            continue
        wert = bereinigt[feld]
        if feld == "telefon":
            if _impressum_norm_tel(wert) not in norm_tel_html:
                warnungen.append("Paritätsabweichung bei 'telefon' gegenüber impressum.html.")
        elif feld == "email":
            if wert.lower() not in klartext.lower():
                warnungen.append("Paritätsabweichung bei 'email' gegenüber impressum.html.")
        elif feld == "website":
            ziel_host = re.sub(r"^https?://", "", wert.lower()).rstrip("/")
            if ziel_host not in WEBSITE.lower() and ziel_host not in klartext.lower():
                warnungen.append("Paritätsabweichung bei 'website' gegenüber website/build.py.")
        else:
            if _impressum_norm_text(wert) not in norm_html:
                warnungen.append(f"Paritätsabweichung bei '{feld}' gegenüber impressum.html.")

    return {
        "ok": len(fehler) == 0 and len(warnungen) == 0,
        "fehler": fehler,
        "warnungen": warnungen,
        "felder": sorted(imp.keys()),
    }


def _impressum_api_json_pfad():
    args = sys.argv[1:]
    for i, a in enumerate(args):
        if a == "--impressum-api-json":
            if i + 1 >= len(args) or not args[i + 1].strip():
                raise SystemExit("Fehler: --impressum-api-json erwartet einen Dateipfad.")
            return args[i + 1].strip()
        if a.startswith("--impressum-api-json="):
            pfad = a.split("=", 1)[1].strip()
            if not pfad:
                raise SystemExit("Fehler: --impressum-api-json= erwartet einen Dateipfad.")
            return pfad
    return os.environ.get("CENTRIC_IMPRESSUM_API_JSON", "").strip() or None


# ── Rechtstexte ─────────────────────────────────────────────────────────────
_IMPRESSUM_KENNUNGEN_HTML = impressum_oeffentliche_kennungen()
seiten["impressum.html"] = dict(
    title="Impressum — CENTRIC",
    desc="Anbieterkennzeichnung nach § 5 DDG.",
    body=sect('<div class="sect-kopf"><h1>Impressum</h1></div>', "sect-titel") + sect(f'''<div class="recht">
<h2>Angaben nach § 5 DDG</h2>
<p>CENTRIC Dienstplanung<br>Einzelunternehmen — Inhaber: Rinat Schmidt (handelnd im eigenen Namen)<br>Berliner Straße 49<br>64839 Münster<br>Deutschland</p>
<h2>Register</h2><p>Eine Eintragung in das Handelsregister besteht nicht.</p>
{_IMPRESSUM_KENNUNGEN_HTML}
<h2>Kontakt</h2>
<p>Telefon: <a href="tel:+4917663872955">0176 63872955</a><br>
E-Mail: <a href="mailto:info@centric-dienstplanung.de">info@centric-dienstplanung.de</a></p>
<h2>Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h2>
<p>Rinat Schmidt, Anschrift wie oben.</p>
<h2>Verbraucherstreitbeilegung</h2>
<p>Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer
Verbraucherschlichtungsstelle teilzunehmen.</p>
<h2>Haftung für Inhalte und Links</h2>
<p>Als Diensteanbieter sind wir für eigene Inhalte auf diesen Seiten nach den allgemeinen
Gesetzen verantwortlich. Für Inhalte externer Links ist der jeweilige Anbieter
verantwortlich; zum Zeitpunkt der Verlinkung waren keine Rechtsverstöße erkennbar.</p>
<p class="klein muster">Hinweis: Dieser Text ist vorläufig und vor der endgültigen Veröffentlichung
noch gegen den aktuellen Register- und Steuerstatus abzugleichen.</p>
</div>''', "sect-titel"))

seiten["datenschutz.html"] = dict(
    title="Datenschutzerklärung — CENTRIC",
    desc="Wie wir mit personenbezogenen Daten auf dieser Website und in der Anwendung umgehen.",
    body=sect('<div class="sect-kopf"><h1>Datenschutzerklärung</h1></div>', "sect-titel") + sect('''<div class="recht">
<h2>1. Verantwortlicher</h2>
<p>CENTRIC Dienstplanung — Rinat Schmidt (Einzelunternehmen, handelnd im eigenen Namen),
Berliner Straße 49, 64839 Münster, Deutschland,
<a href="mailto:info@centric-dienstplanung.de">info@centric-dienstplanung.de</a>.</p>

<h2>2. Diese Website</h2>
<p>Beim Aufruf dieser Website werden die technisch notwendigen Zugriffsdaten verarbeitet
(IP-Adresse, Zeitpunkt, aufgerufene Adresse, Statuscode, Datenmenge, übermittelter Verweis,
Browser- und Betriebssystemkennung). Die Verarbeitung erfolgt zur Auslieferung der Seite und
zur Abwehr von Angriffen auf Grundlage von Artikel 6 Absatz 1 Buchstabe f DSGVO. Der
Reverse-Proxy (Caddy) führt laut geprüfter Serverkonfiguration (11.12.2026) kein eigenes Zugriffsprotokoll für die Website,
sondern allenfalls ein Betriebsprotokoll (Fehlerprotokolle auf drei Dateien zu je 10 MB
begrenzt, ohne feste Zeitfrist); etwaige Zugriffs- oder Fehlerprotokolle der Server- bzw.
Hosting-Infrastruktur unterliegen der Konfiguration des Hosters (eine feste Löschdauer
wird derzeit nicht zugesagt).</p>

<h2 id="cookies">3. Cookies, lokaler Speicher und optionale Erfolgsmessung</h2>
<p>Die Anwendung CENTRIC (<code>app.centric-dienstplanung.de</code>) enthält keinerlei
Tracking-, Analyse- oder Werbeskripte und setzt keine Werbe-Cookies. Diese öffentliche
Marketingwebsite (<code>centric-dienstplanung.de</code>) bindet keine externen Schriften,
Karten oder Videos ein und verwendet keine allgemeine Reichweitenmessung. Derzeit ist kein
optionales Tracking und kein Werbe-Cookie aktiv; daher wird beim Seitenaufruf kein
Einwilligungsbanner angezeigt.</p>
<p>Für eine optionale, derzeit deaktivierte Erfolgsmessung von Google-Ads-Anzeigen
(Google Ads Conversion-Tracking im Basic Consent Mode V2) gilt: Alle vier Signale des
Consent Mode V2 (<code>ad_storage</code>, <code>ad_user_data</code>,
<code>analytics_storage</code> und <code>ad_personalization</code>) stehen standardmäßig auf
<code>denied</code>; zusätzlich bleiben <code>allow_google_signals</code>,
<code>allow_ad_personalization_signals</code> und <code>allow_enhanced_conversions</code>
deaktiviert. Erst wenn diese Funktion betreiberseitig aktiviert ist <em>und</em> Sie über das
Einwilligungsbanner ausdrücklich einwilligen, werden ausschließlich <code>ad_storage</code> und
<code>ad_user_data</code> auf <code>granted</code> gesetzt (während
<code>analytics_storage</code> und <code>ad_personalization</code> dauerhaft auf
<code>denied</code> bleiben), das Google-Skript (<code>googletagmanager.com/gtag/js</code>)
nachgeladen und eine anonyme Conversion-Meldung nach abgesendeter Anfrage auf der
Bestätigungsseite ausgelöst (ohne Support-Anfragen, ohne Namen, E-Mail-Adressen oder
Nachrichteninhalte; etwaige Werbe-Cookies wie <code>_gcl_*</code> nur auf dem Host
<code>centric-dienstplanung.de</code>, nicht auf <code>app.centric-dienstplanung.de</code>).
Anbieter ist Google Ireland Limited (Irland) mit möglicher Übermittlung an Google LLC (USA;
EU-US Data Privacy Framework / Standardvertragsklauseln). Vor Ihrer Einwilligung werden keinerlei
Anfragen an Google gesendet und keine Werbe-Cookies gesetzt. Eine erteilte Einwilligung können
Sie jederzeit mit Wirkung für die Zukunft über den Link „Datenschutzeinstellungen“ im Footer
widerrufen; bei Widerruf werden die Signale zurückgesetzt, <code>_gcl_*</code>-Cookies
gelöscht und das Skript entfernt (Rechtsgrundlage: Art. 6 Abs. 1 lit. a DSGVO, § 25 Abs. 1 TDDDG).</p>
<p>Wählen Sie über den Darstellungsschalter ausdrücklich eine helle oder dunkle
Darstellung, legt der Browser diese Wahl im lokalen Speicher (<code>localStorage</code>) Ihres
Geräts ab (Schlüssel „centric.thema“). Sie wird nicht an uns übertragen. Im Serverweg des
Kontaktformulars speichert der Sitzungsspeicher (<code>sessionStorage</code>) nach einer
serverseitig bestätigten Formularanfrage kurzzeitig eine personenfreie Quittung (Schlüssel
„centric_anfrage_quittung“, Gültigkeit fünf Minuten) zur Anzeige der Bestätigungsseite sowie —
nur bei aktiver und eingewilligter Erfolgsmessung — bereits gemeldete Quittungskennungen als
Duplikatschutz (Schlüssel „centric_ads_fired“, höchstens 50 Einträge im
<code>sessionStorage</code>). Eine Einwilligungsentscheidung wird datensparsam im lokalen
Speicher (<code>localStorage</code>) unter „centric_consent_v1“ für 180 Tage gespeichert (ohne
IP-Adresse oder Nutzerprofil).</p>

<h2>4. Kontaktaufnahme</h2>
<p>Das Kontaktformular überträgt keine Daten an uns. Es stellt aus Ihren Eingaben eine
E-Mail in Ihrem eigenen Programm zusammen, die Sie selbst senden. Erst mit dem Senden
erhalten wir die Daten. Wir verarbeiten sie zur Bearbeitung Ihrer Anfrage nach Artikel 6
Absatz 1 Buchstabe b beziehungsweise f DSGVO und löschen sie, sobald der Vorgang
abgeschlossen ist und keine Aufbewahrungspflichten entgegenstehen.</p>

<h2>5. Testzugang</h2>
<p>Wer sich über die Anwendung einen Testbetrieb anlegt, gibt einen Betriebsnamen, eine
Branche und ein Bundesland (für die Feiertage) an und wählt die gewünschten Rollen,
wahlweise auch eine E-Mail-Adresse. Gespeichert werden außerdem der Zeitpunkt der Anlage,
das Ende der Testzeit und eine gekürzte, mit einem geheimen Schlüssel gebildete Prüfsumme
der IP-Adresse. Diese Daten nutzen wir, um den Zugang
bereitzustellen und bei Fragen erreichbar zu sein; Rechtsgrundlage ist Artikel 6 Absatz 1
Buchstabe b DSGVO (vorvertragliche Maßnahme). Für diese Verarbeitung sind wir
Verantwortlicher.</p>
<p>Über die Anwendung sind derzeit die öffentliche Test- und Demo-Registrierung sowie der Demozugang freigeschaltet; die kostenpflichtige Online-Selbstbuchung ist derzeit deaktiviert. Testbetriebe aus früherer Zeit können weiterhin gespeichert sein. Der öffentliche Demozugang der Anwendung führt in einen gemeinsamen Demobetrieb: Was dort eingegeben wird, speichert der Server, und andere Besucher können es sehen. Geben Sie dort keine echten Daten ein.</p>
<p>Einen Testbetrieb nutzen Sie bitte ausschließlich mit erfundenen Daten. Echte
Beschäftigtendaten gehören erst nach Abschluss der erforderlichen Vereinbarungen,
insbesondere des <a href="sicherheit.html#av">Vertrags zur Auftragsverarbeitung</a>, in die Anwendung. Die Anwendung prüft
das nicht technisch.</p>
<p>Ein selbst angelegter Testbetrieb kann dreißig Tage genutzt werden (nur Grundtarif).
Danach keine Anmeldung mehr; Daten bleiben weitere neunzig Tage gespeichert (Vertragsschluss/Rückfrage).
Ohne Vertrag ist die automatische Bereinigung für abgelaufene Testbetriebe vorgesehen;
der erweiterte Datenschutz-Löschlauf befindet sich derzeit im Prüfmodus (er löscht noch keine Daten automatisch). Pilotbetriebe: 60 Tage frei (Grundtarif, Pakete,
Intelligence; Echtdaten nur nach AVV). Missbrauchsschutz-Prüfwert (12 Monate, vorläufig)
und Nachfass-Kürzel (30 Tage, vorläufig) werden noch nicht automatisch gelöscht.
Sicherungskopien folgen dem Sicherungsplan; einzelne Betriebskopien sind ohne feste Frist.</p>

<h2 id="avv">6. Die Anwendung CENTRIC</h2>
<p>Innerhalb der Anwendung verarbeiten wir personenbezogene Daten von Beschäftigten im
Auftrag des jeweiligen Betriebs. Verantwortlich im Sinne der DSGVO ist
der Betrieb; Grundlage ist ein <a href="sicherheit.html#av">Vertrag zur Auftragsverarbeitung</a> nach Artikel 28 DSGVO.
Betroffene Personen wenden sich mit ihren Rechten an ihren Arbeitgeber. Welche Daten
zusätzlich in der Betreibersicht vorliegen, steht weiter unten in diesem Abschnitt.</p>
<p>Die Anmeldung ist auf zwei Wegen möglich. Mit einem Zugangscode ohne Benutzernamen:
gespeichert wird eine Prüfsumme des Codes, nie der Code selbst; dieser Weg setzt kein
Cookie, und das Sitzungsmerkmal behält der Browser nur auf ausdrücklichen Wunsch („Zugang
auf diesem Gerät merken“) über das Schließen hinaus. Mit E-Mail-Adresse und Passwort
(Konto): Dieser Weg setzt ein technisch notwendiges Sitzungs-Cookie
(„__Host-centric_konto“, nur über verschlüsselte Verbindungen, für Skripte der Seite nicht
lesbar), das nach zwölf Stunden abläuft und beim Abmelden gelöscht wird. Sitzungen enden
nach dreißig Minuten ohne Eingabe von selbst, spätestens nach zwölf Stunden.</p>
<p>Zur Abwehr automatisierter Versuche führt die Anwendung ein Sicherheitsprotokoll mit
Zeitpunkt, Vorgang, Ergebnis und einer gekürzten, mit einem geheimen Schlüssel gebildeten
Prüfsumme der IP-Adresse, je nach Vorgang auch dem Tag des Vorgangs, dem Anmeldeweg
und einer kurzen Angabe zum Vorgang; bei Vorgängen angemeldeter Personen kommen deren
Rolle, interne Kennung und die Kennung des Betriebs hinzu. Einträge, die älter als dreißig Tage sind, werden bei
Bereinigungsläufen entfernt. Diese Läufe finden derzeit nicht nach einem festen Zeitplan
statt; Einträge können deshalb auch länger als dreißig Tage gespeichert sein.</p>
<p>Auf dem Gerät legt die Anwendung außer dem Sitzungsmerkmal ab: die zuletzt geladene
Ansicht, damit sie ohne Verbindung lesbar bleibt (sie wird beim Abmelden gelöscht; endet
die Sitzung ohne Abmelden, bleibt sie auf dem Gerät, bis eine neue Anmeldung sie ersetzt,
und wird nur der Sitzung angezeigt, mit der sie geladen wurde); noch
nicht übertragene Zeitstempel (offline ggf. samt Koordinate bis zur Server-Rückmeldung
ohne Höchstdauer); Push-Adresse („centric:pushgeraet“); gewählte Darstellung und Bedienzustände
im lokalen bzw. Sitzungsspeicher („centric.thema“, „centric.glas“, „centric.seitenleiste“,
„centric.lesefenster“, „centric.tablet.nav“, „centric:sitzungsende“, „centric:anmeldeweg“).</p>
<p>Die Betreibersicht ist der Zugang, mit dem wir als Anbieter die Plattform verwalten.
Sie zeigt keine Namen, Dienstpläne, Arbeitszeiten oder Abwesenheiten der Beschäftigten.
Sie enthält: die Vertrags- und Abrechnungsangaben der Betriebe mit Ansprechperson,
Kontaktangabe, Anschrift und Umsatzsteuer-Identifikationsnummer; geänderte
Anmeldeadressen (alte und neue Adresse), um Kontoübernahmen zu erkennen; je Person ohne
Namen die Rolle, den Status sowie das Ein- und Austrittsdatum als Grundlage der
Abrechnung; die Liste der selbst angelegten Testbetriebe mit Betriebsname, Branche,
gegebenenfalls E-Mail-Adresse und der Prüfsumme der IP-Adresse (Abschnitt 5); sowie
Auszüge aus dem Sicherheitsprotokoll ohne Personenkennung. Die aktivierte
Lohnfreigabe durch einzeln benannte Personen und weitere optionale Funktionen können
zusätzliche Angaben bis zu Namen und Kontaktwegen zeigen.</p>
<p>Für den E-Mail-Versand aus der Anwendung ist der E-Mail-Dienst der IONOS SE eingerichtet
(SMTP). Darüber können versendet werden: Mitteilungen zum Konto — etwa zum Zurücksetzen des Passworts und Hinweise zur
Kontosicherheit, soweit die jeweilige Funktion eingeschaltet ist — sowie Benachrichtigungen über neue
Mitteilungen; welche Benachrichtigungen sie erhält, stellt jede Person in der Anwendung
ein. Eine Benachrichtigung enthält
einen allgemeinen Hinweis und den Namen des Betriebs, nicht den Inhalt der Mitteilung.
Verarbeitet werden dafür die E-Mail-Adresse der empfangenden Person und der Inhalt der
E-Mail.</p>
<p>Push-Mitteilungen sind in der Anwendung eingerichtet. Sie gehen nur an Geräte, auf
denen eine angemeldete Person sie selbst einschaltet und im Browser erlaubt; dafür
speichern wir die vom Browser vergebene Empfangsadresse des Geräts. Zugestellt werden sie
über den Push-Dienst des jeweiligen Browserherstellers (etwa Google, Mozilla, Apple oder
Microsoft). Eine Push-Mitteilung enthält einen allgemeinen Hinweis ohne Namen und ohne
Planinhalte.</p>
<p>Die Standortprüfung beim Stempeln ist je Betrieb voreingestellt aus und wird nur von
diesem eingeschaltet. Ist sie eingeschaltet, übermittelt das Gerät beim Stempeln eine
Position; der Server vergleicht sie mit dem hinterlegten Ort und speichert nur das Ergebnis
(innerhalb, außerhalb, nicht bewertbar), die gerundete Entfernung, die Messgenauigkeit und
den Bezugsort, nicht die Koordinate. Die Prüfung ist nie Voraussetzung für die Buchung der
Arbeitszeit.</p>

<h2>7. Aufbewahrung und Löschung</h2>
<p>Voreingestellt: Plan- und Zeitdaten 24 Monate, Stammdaten 6 Monate nach Austritt
(Anonymisierung), Abwesenheitsgründe 3 Monate, Änderungsübersicht 60 Tage. Automatische
Löschung ist aus („vorschau“); den Lauf löst die Leitung aus.</p>

<h2>8. Empfänger und Hosting</h2>
<p>Server: IONOS SE, Spanien (EU); AVV vom 09.12.2026 (V1.4, Stand 10/2026; Anhang 2 V4.6:
Arsys Internet S.L.U., Spanien; Acronis Germany GmbH, Cloud Backup, Region unbestätigt;
1&amp;1 Mail &amp; Media GmbH, E-Mail; Open-Xchange GmbH, Webmail soweit genutzt). Das
restic-Repository lag laut Prüfung 10.12.2026 auf dem Produktionsserver (kein externes Ziel
belegt).</p>
<p>E-Mail: IONOS SMTP (AVV V1.4 inkl. Anhang 1 § 2 und Anhang 2 V4.6 dokumentiert; offene Anbieterantwort zu Backup-Ländern, Supportwegen und Löschzusagen). Push: Browserhersteller (Abschnitt 6,
Drittland möglich). Google Ads (nur öffentliche Marketingwebsite, derzeit deaktiviert;
ausschließlich nach Einwilligung gemäß Abschnitt 3): Google Ireland Limited / Google LLC
(USA, Drittland möglich). Die Anwendung CENTRIC bleibt hiervon vollständig frei.</p>
<h3 id="ki">Optionale KI-Funktionen (CENTRIC Intelligence)</h3>
<p>Im Standardzustand ist die externe KI-Live-Anbindung in der Anwendung deaktiviert; ohne
ausdrückliche Aktivierung und Freigabe werden keine Daten an einen KI-Anbieter übermittelt.
Bei aktivierter Nutzung erfolgt die KI-Verarbeitung über die <strong>Google Gemini Developer API
(Paid Services)</strong> von <strong>Google Cloud EMEA Limited</strong> (DE-Ländertabelle) mit möglicher
Übermittlung an <strong>Google LLC</strong> (USA) — nicht über Anthropic/Claude.
Entwicklungswerkzeuge (Claude Code von Anthropic und Google Antigravity von Google) sind strikt
von der produktiven Kundendatenverarbeitung getrennt und keine Produktiv-KI-Anbieter der
Anwendung.</p>
<p>Für die Gemini Developer API (Paid Services) gilt: <strong>55 Tage</strong> Aufbewahrung
ausschließlich zur dokumentierten Missbrauchs- und Richtlinienprüfung durch Google (durch
Betreiberentscheidung vom 28.12.2026 akzeptiert); optionales API-Logging ist
<strong>ausgeschaltet</strong> (bei Aktivierung 7, 14, 28 oder 55 Tage wählbar);
<strong>kein Modelltraining</strong> mit Eingaben oder Ausgaben unter Paid Services. Es besteht
<strong>keine Zero-Data-Retention-Zusage</strong> (keine 0-Tage-Löschzusage) und
<strong>keine ausschließliche EU-Datenresidenz-Zusage</strong> (internationale Verarbeitung
außerhalb der EU, u. a. in den USA, ist möglich).</p>
<p>Übermittlungsgrundlage sind das Google Data Processing Addendum
(<a href="https://business.safety.google/processorterms/" rel="noopener noreferrer">business.safety.google/processorterms/</a>),
das EU-US Data Privacy Framework (DPF) / EU-Standardvertragsklauseln (SCCs) sowie technische
Schutzmaßnahmen: standardmäßige Pseudonymisierung (keine Klarnamen im Standardpfad), strikte
Eingabe-Positivliste und Leckprüfung sowie der Ausschluss von Gesundheitsdaten, Diagnosen,
Patientendaten und Bankdaten. KI-Ausgaben sind unverbindliche Vorschläge und Hinweise ohne
automatische Personalentscheidungen; fachliche Prüfung und Bestätigung bleiben Aufgabe
berechtigter Personen. Es wird kein bereits unterzeichnetes Google-AVV-Abschlussdatum
unterstellt; vor produktiver Nutzung mit Echtdaten sind die erforderlichen Vereinbarungen zu
prüfen und abzuschließen.</p>

<h2>9. Ihre Rechte</h2>
<p>Sie haben das Recht auf Auskunft (Artikel 15), Berichtigung (Artikel 16), Löschung
(Artikel 17), Einschränkung der Verarbeitung (Artikel 18), Datenübertragbarkeit
(Artikel 20) und Widerspruch (Artikel 21) sowie das Recht, sich bei einer
Aufsichtsbehörde zu beschweren. Aufsicht: Hessischer Beauftragter für Datenschutz und Informationsfreiheit, Wiesbaden.</p>

<h2>10. Änderungen</h2>
<p>Wir passen diese Erklärung an, wenn sich die Verarbeitung ändert. Stand: Dezember 2026.</p>
<p class="klein muster">Hinweis: Dieser Text ist eine Vorlage und vor der Veröffentlichung
rechtlich zu prüfen und an die tatsächlichen Verhältnisse anzupassen.</p>
</div>''', "sect-titel"))

seiten["agb.html"] = dict(
    title="Allgemeine Geschäftsbedingungen — CENTRIC",
    desc="Vertragsbedingungen für die Überlassung der Software CENTRIC im Abonnement.",
    body=sect('<div class="sect-kopf"><h1>Allgemeine Geschäftsbedingungen</h1></div>', "sect-titel") + sect(f'''<div class="recht">
<p class="muster" id="entwurf"><strong>Vertragsentwurf.</strong> In der Vorveröffentlichung gelten keine Zusagen;
Konditionen, Testphase, Laufzeit, Abrechnung und Datenmitnahme werden im Einzelvertrag vereinbart.</p>
<h2>§ 1 Geltungsbereich und Vertragspartner</h2>
<p>Gilt für CENTRIC (SaaS) von CENTRIC Dienstplanung — Rinat Schmidt (Einzelunternehmen,
handelnd im eigenen Namen), Berliner Straße 49, 64839 Münster, Deutschland, gegenüber
Unternehmern (§ 14 BGB). Abweichende Bedingungen nur bei schriftlicher Zustimmung.</p>

<h2>§ 2 Gegenstand des Vertrags</h2>
<p>Nutzung der aktuellen Software und Speicherung der Kundendaten; kein Quellcode-Anspruch.
Prüffunktionen sind Hinweise, keine Rechtsberatung. Optionale KI-Funktionen (CENTRIC
Intelligence) sind nur nach Aktivierung und Freigabe Vertragsbestandteil, liefern ausschließlich
unverbindliche Vorschläge ohne automatische Personalentscheidungen und nutzen im Produktivbetrieb
die Google Gemini Developer API (Paid Services; Details siehe
<a href="datenschutz.html#ki">Datenschutzerklärung</a>).</p>

<h2>§ 3 Testphase und Pilotzugang</h2>
<p>Die Testphase beträgt 30 Tage ab Bereitstellung (nur Grundtarif kostenlos; Pakete,
Intelligence, Zusatzkontingente, Support und Services separat). Pilotunternehmen erhalten
60 Tage frei (Grundtarif, Pakete, Intelligence inkl. Kontingent; Nachbuchungen/Services
separat). Keine automatische Umwandlung; keine Wartefrist vor regulären Kunden.</p>

<h2>§ 4 Preise und Zahlung</h2>
<p>Die Vergütung richtet sich nach Preisversion {PREISQUELLE.get("version", "2026-12-24")}
je Betrieb und Monat nach kundenweiter Zahl aktiver Beschäftigter (Basis bis 50, Business
bis 150, Enterprise bis 300, Corporate bis 500). Ab {int(KONTAKT_AB_MITARBEITER)} aktiven
Beschäftigten oder bei Sonderanforderungen: CENTRIC Individual (ab
{euro_de(INDIVIDUAL_AB) if INDIVIDUAL_AB is not None else "Vereinbarung"} netto/Monat, auf
Anfrage). Standortübergreifende Planung ab Basis; jeder weitere Standort
{euro_de(ZUSATZ_STANDORT) + " netto/Monat" if ZUSATZ_STANDORT is not None else "nach Preisliste"}.</p>
<p>Der erste aktive, planungsberechtigte Betriebsleiter ist zusätzlich inklusive. Weitere
Betriebsleiter {euro_de(ZUSATZ_BL) if ZUSATZ_BL is not None else "nach Preisliste"},
Zusatz-Planer {euro_de(ZUSATZ_PLANER) if ZUSATZ_PLANER is not None else "nach Preisliste"}
und Pakete getrennt{f" ({kennzeichnung(PLANER_BLOCK)})" if kennzeichnung(PLANER_BLOCK) else ""}. Enterprise: 2, Corporate: 3 Pakete inklusive (Specialized: Anrechnung
bis {euro_de(INKL_ANRECHNUNG) if INKL_ANRECHNUNG is not None else "Preisliste"} je Platz;
Klinik enthält Pflege).</p>
<p>Wachstumsschutz: {int(WACHSTUM_TAGE) if WACHSTUM_TAGE is not None else 14} Tage rollierend
(12 Monate je Tarif, {int(WACHSTUM_TOL) if WACHSTUM_TOL is not None else 10} % Toleranz);
keine rückwirkenden Gebühren, keine automatische Umstellung. Wechsel frühestens zum Ersten
des Folgemonats. Alle Preise verstehen sich netto zzgl. gesetzl. USt (Regelbesteuerung, derzeit 19 % im Inland), Rechnung monatlich im Voraus (SEPA geplant, noch aus).
Kostenpflichtige Online-Buchung ist derzeit deaktiviert; Jahresvorauszahlung und Pilot
(60 Tage frei, dann 20 % für 12 Monate) nicht kombinierbar.</p>

<h2>§ 5 Laufzeit und Kündigung</h2>
<p>Monatsvertrag zum Monatsende kündbar; Jahresvorauszahlung für 12 Monate, danach monatliche Fortsetzung zum regulären Preis, sofern keine Kündigung oder ausdrückliche erneute Jahresbuchung vorliegt. Außerordentliche Kündigung sowie zwingende Rechte nach dem EU Data
Act (VO (EU) 2023/2854), soweit anwendbar, bleiben unberührt.
[Entwurfshinweis: Vertragslaufzeit und Kündigungsfrist unterliegen der abschließenden Festlegung vor Vertragsaufnahme]</p>

<h2>§ 6 Verfügbarkeit</h2>
<p>Für entsprechend vereinbarte Verträge sind 99,5 % Verfügbarkeit je Betrieb und Kalenderjahr vorgesehen, anteilig während der Vertragslaufzeit. Reguläre Wartung wird mindestens 48 Stunden vorher angekündigt. Höchstens vier Stunden tatsächlicher geplanter Ausfall pro Kalendermonat sind ausgenommen. Dringende Sicherheitsmaßnahmen werden unverzüglich mitgeteilt. Keine automatische Vertragsstrafe oder Gutschrift. Bestehende Kundenrechte bleiben erhalten.</p>

<h2>§ 7 Pflichten des Kunden</h2>
<p>Verantwortung für Daten, Zugänge, Arbeits-, Tarif- und Mitbestimmungsrecht liegt beim
Kunden. Ein genehmigter Einrichtungszugriff endet nach max. vier Stunden oder sofort bei
Widerruf bzw. Übergabe.</p>

<h2>§ 8 Haftung</h2>
<p><strong>AGB-rechtlich zu prüfen; nicht vertragsreif.</strong> Unberührt bleiben Vorsatz,
grobe Fahrlässigkeit, Leben/Körper/Gesundheit, ProdHaftG, Garantien und zwingendes Recht.
Einfache Fahrlässigkeit wird bis zur Prüfung im Einzelvertrag geregelt.</p>

<h2>§ 9 Datenschutz</h2>
<p>Auftragsverarbeitung nur nach vorherigem Vertrag gemäß Artikel 28 DSGVO. Hinweise zur
optionalen KI-Verarbeitung (Google Gemini Developer API, Paid Services; 55 Tage
Missbrauchs- und Richtlinienprüfung, optionales API-Logging aus, kein Modelltraining, keine
ZDR- oder reine EU-Datenresidenz-Zusage, standardmäßige Pseudonymisierung) stehen in der
<a href="datenschutz.html#ki">Datenschutzerklärung</a>; es wird kein unterzeichnetes
Google-AVV-Abschlussdatum unterstellt.</p>

<h2>§ 10 Änderungen</h2>
<p>Wesentliche Vertrags- oder Preisänderungen nur mit ausdrücklicher Zustimmung;
Schweigen führt weder zu Zustimmung noch zu Verzug, Sperrung oder Kündigung. Ungeklärte Vorgänge besprechen wir persönlich.</p>

<h2>§ 11 Export und Vertragsende</h2>
<p>Export in CSV/JSON; Data-Act-Rechte bleiben unberührt. Löschung nach Weisung, soweit
belegt (Bestätigung nur über erfolgte Löschungen mit Ausnahmen). Sicherungskopien bis
zwölf monatliche Stände nach tatsächlichem Sicherungsplan. Regulär 30 Tage Lesen und Export, nach persönlicher Genehmigung einmalig bis zu 14 zusätzliche Tage kostenfrei. Löschziel Tag 60, vorbehaltlich zulässiger Fristen. Erinnerungen 14 und drei Tage vor Exportende, Warnung sieben Tage vor zulässiger Löschung. Aufbewahrungspflichten unberührt.</p>

<h2>§ 12 Nutzungsrechte</h2>
<p>Nicht ausschließliches Nutzungsrecht für die Vertragslaufzeit; Daten bleiben beim Kunden.</p>

<h2>§ 13 Schlussbestimmungen</h2>
<p>Deutsches Recht ohne UN-Kaufrecht; Gerichtsstand am Unternehmenssitz nur soweit gesetzlich zulässig.
Salvatorische Regelung.</p>
<p class="klein muster">Hinweis: Diese Vertragsbedingungen werden derzeit abschließend
geprüft und gelten erst mit ausdrücklicher Einbeziehung bei Vertragsschluss.</p>
</div>''', "sect-titel"))

seiten["barrierefreiheit.html"] = dict(
    title="Barrierefreiheit — CENTRIC",
    desc="Erklärung zur Barrierefreiheit dieser Website.",
    body=sect('<div class="sect-kopf"><h1>Erklärung zur Barrierefreiheit</h1></div>', "sect-titel") + sect('''<div class="recht">
<p class="lead">Ein Schichtbetrieb kennt keine Ausnahme. Wer nachts um drei den eigenen Plan
aufruft, muss ihn lesen können — mit müden Augen, auf einem kleinen Bildschirm, notfalls
mit einem Screenreader.</p>

<h2>Geltungsbereich</h2>
<p>Diese Erklärung bezieht sich auf diese öffentliche Website. Für die Anwendung CENTRIC
(Crystal 1.5) laufen automatisierte Barrierefreiheitsprüfungen (u. a. axe-core); eine
eigenständige vollständige Barrierefreiheitserklärung für die Anwendung liegt noch nicht vor.</p>

<h2>Anspruch</h2>
<p>Wir richten diese Website an den Web Content Accessibility Guidelines in Fassung 2.2,
Konformitätsstufe AA, aus.</p>

<h2>Was auf dieser Website umgesetzt ist</h2>
<ul class="tick gross">
<li>Der Akzentton ist auf hellen Flächen eigens abgedunkelt, damit Text und Bedienelemente
das Kontrastverhältnis 4,5:1 erreichen</li>
<li>Karten und Bedienflächen grenzen sich in Crystal 1.5 (Soft Apricot und Midnight Amber)
durch sichtbare Kanten vom Hintergrund ab und schalten bei reduziertem Transparenzbedarf oder
erhöhtem Kontrast auf opake Flächen um</li>
<li>Bedienbarkeit über die Tastatur, sichtbare Fokusanzeige, Sprungmarke zum Inhalt</li>
<li>Semantische Struktur mit Überschriftenhierarchie, Bereichsauszeichnungen und
beschrifteten Formularfeldern</li>
<li>Grafiken codieren nicht allein über Farbe: Schichtarten sind zusätzlich benannt</li>
<li>Bewegung wird bei aktivierter Systemeinstellung „Bewegung reduzieren“ unterdrückt</li>
</ul>

<h2>Bekannte Einschränkungen</h2>
<p>Website und Crystal-1.5-Oberfläche der Anwendung werden automatisiert geprüft (axe-core,
WCAG 2.2 A und AA, hell und dunkel, 320 bis 1280 Pixel Breite). Eine Prüfung mit Hilfsmitteln
wie Screenreadern durch Betroffene steht sowohl für die Website als auch für die Anwendung noch
aus.</p>

<h2>Rückmeldung</h2>
<p>Sind Ihnen Barrieren aufgefallen, schreiben Sie an
<a href="mailto:info@centric-dienstplanung.de">info@centric-dienstplanung.de</a>.</p>
<p class="klein muster">Stand: Dezember 2026. Diese Erklärung wird bei wesentlichen Änderungen
überprüft.</p>
</div>''', "sect-titel"))

seiten["404.html"] = dict(
    title="Seite nicht gefunden — CENTRIC",
    desc="Diese Seite existiert nicht.",
    body=sect('''<div class="vier">
<h1>Diese Seite gibt es nicht</h1>
<p class="lead">Fehler 404. Anders als ein Dienstplan lässt sich eine fehlende Seite nicht ausrechnen.
Vielleicht hilft einer dieser Wege weiter.</p>
<div class="hero-akt">
  <a class="btn btn-primary btn-gross" href="index.html">Zur Startseite</a>
  <a class="link-pfeil" href="funktionen.html">Funktionen</a>
  <a class="btn btn-ghost btn-gross" href="kontakt.html">Kontakt</a>
</div>
</div>''', "sect-titel"))


# ── Beispielseite (lokal, Crystal 1.5) ────────────────────
# demo.html: eigenständige Beispielansicht mit erfundenen Daten. Nicht in sitemap.xml, noindex (kopf_adressen), nicht in der
# Navigation; ohne Skript stehen Woche, Besetzung und alle Anträge im Text.
seiten["demo.html"] = dict(
    title="Beispielansicht — CENTRIC",
    desc="Beispielansicht mit erfundenen Daten: Wochenplan, Besetzung und Anträge. Keine Anwendung, keine Anmeldung, keine Buchung.",
    body=f"""
{sect(kopfzeile("Beispielansicht", "Plan, Besetzung und Anträge, an einem Beispiel",
                "So sehen die drei Ansichten aus. Alle Namen, Zahlen und Anträge sind erfunden.", tag="h1") +
      '<p class="demo-hinweis" role="note"><b>Beispiel, keine Anwendung.</b> Es gibt hier keine Anmeldung, keine Registrierung und keine '
      'Buchung. Eingaben und Entscheidungen bleiben in diesem Browserfenster und werden weder gespeichert noch gesendet.</p>', "sect-titel")}

{sect(kopfzeile("Wochenplan", "Der Plan wird gerechnet",
                "Aus Zyklus und Startpunkt jeder Gruppe wird jeder Tag berechnet, vorwärts wie rückwärts. Wechseln Sie die Woche mit "
                "den Knöpfen oder springen Sie um Jahre.") + plan_karte(), "", "plan")}

{sect(kopfzeile("Besetzung", "Lücken frühzeitig erkennen") + besetzung_karte(demo=True), "", "besetzung-demo")}

{sect(kopfzeile("Anträge", "Urlaub und Tausch an einer Stelle",
                "Wählen Sie einen Antrag mit Maus, Tastatur oder Berührung. Die Entscheidung gilt nur im Beispiel.") +
      antraege_karte(demo=True), "", "antraege-demo")}

{sect('<p>Mehr zu den Funktionen: <a class="link-pfeil" href="funktionen.html">Funktionen im Detail</a> · '
      '<a class="link-pfeil" href="kontakt.html#demo">Vorführung anfragen</a>'
      + (f' · <a class="link-pfeil" href="{app_einstieg_href(anliegen="vorfuehrung", demo=True)}">In der App fortfahren</a>'
         if APP_UEBERGABE_AKTIV else "")
      + '</p>', "")}
""")

# ── Bestätigungsseite (danke.html) ──────────────────────────────────────────
# Nicht in sitemap.xml, noindex/follow + no-referrer (kopf_adressen), nicht in Navigation/Footer.
# Ohne gültige Quittung (< 5 min in sessionStorage) wird neutraler Zustand ohne vorgetäuschte Übermittlung gezeigt.
seiten["danke.html"] = dict(
    title="Anfragebestätigung — CENTRIC",
    desc="Statusseite nach Übermittlung einer Anfrage über das CENTRIC-Kontaktformular.",
    body=sect('''<div class="danke-karte" data-danke-seite="1">
<h1 id="danke-titel">Keine aktuelle Anfrage übermittelt.</h1>
<div id="danke-leer">
  <p>Diese Seite zeigt die Bestätigung direkt nach dem Absenden unseres Kontaktformulars. Wenn Sie uns ein Anliegen senden möchten, nutzen Sie bitte das Formular.</p>
  <div class="danke-akt">
    <a class="btn btn-primary btn-gross" href="kontakt.html">Zum Kontaktformular</a>
    <a class="link-pfeil" href="funktionen.html">Funktionen entdecken</a>
    <a class="link-pfeil" href="preise.html">Preise ansehen</a>
    <a class="link-pfeil" href="index.html">Zur Startseite</a>
  </div>
</div>
<div id="danke-ok" hidden>
  <p class="lead">Ihre Anfrage ist erfolgreich bei uns eingegangen.</p>
  <p>Wir prüfen Ihr Anliegen und melden uns schnellstmöglich persönlich bei Ihnen. Ihre Anfrage ist unverbindlich. Es entstehen Ihnen dadurch keine Kosten oder vertraglichen Verpflichtungen.</p>
  <p data-danke-art="vorfuehrung" hidden>Sie haben eine Produktvorführung angefragt. Wir stimmen einen passenden Termin persönlich mit Ihnen ab.</p>
  <p data-danke-art="testzugang" hidden>Sie haben einen Testzugang angefragt. Ein Testzugang wird nicht automatisch angelegt; wir prüfen Ihre Anfrage und melden uns zum weiteren Vorgehen.</p>
  <p data-danke-art="angebot" hidden>Sie haben ein Angebot angefragt. Wir prüfen Ihre Angaben und melden uns persönlich für die weiteren Details.</p>
  <p data-danke-art="av" hidden>Sie haben AV-Unterlagen angefordert. Wir stellen Ihnen die angeforderten Unterlagen als Entwürfe zur Prüfung zusammen und melden uns bei Ihnen.</p>
  <p data-danke-art="kontakt" hidden>Sie haben eine allgemeine Kontaktanfrage gesendet. Wir bearbeiten Ihr Anliegen und antworten Ihnen persönlich.</p>
  <p data-danke-art="support" hidden>Sie haben eine Support-Anfrage gesendet. Wir sehen uns Ihr Anliegen an und melden uns persönlich bei Ihnen.</p>
  <p class="danke-zustellung" id="danke-zustellung-weitergeleitet" hidden>Zustellhinweis: Ihre Anfrage wurde verschlüsselt über unseren Server an unser Postfach weitergeleitet.</p>
  <p class="danke-zustellung" id="danke-zustellung-zwischengespeichert" hidden>Zustellhinweis: Da die direkte E-Mail-Weiterleitung derzeit nicht eingerichtet ist, wurde Ihre Anfrage sicher zwischengespeichert (nur für uns lesbar, höchstens 30 Tage).</p>
  <div class="danke-akt">
    <a class="btn btn-primary btn-gross" href="funktionen.html">Funktionen entdecken</a>
    <a class="btn btn-ghost btn-gross" href="preise.html">Preise ansehen</a>
    <a class="link-pfeil" href="index.html">Zur Startseite</a>
  </div>
</div>
</div>''', "sect-titel"))


# ════════════════════════════════════════════════════════════════════════════
# CSS
# ════════════════════════════════════════════════════════════════════════════

CSS = """/* Hallmark · v2.0.0 · theme: custom · posture: restrained · copy: verbatim · job: enquire, eine Vorführung anfragen */
/* Hallmark · reworded "Ein Rechenkern, mehrere Fachwelten" to "Ein Rechenkern, vier Fachpakete" · E6-4, die Pakete sind technisch fertig */
/* Hallmark · reworded "Branchenpakete: in Vorbereitung" to "Branchenpakete: Preis je Paket" · E6-4, Stand steht im Vorspann */
/* Hallmark · reworded "Artikel 28 — schriftlich, vor dem ersten Datensatz" to "Auftragsverarbeitung nach Artikel 28, schriftlich vor dem ersten Datensatz" · 54, der Kleintitel ist in die Überschrift gewandert */
/* Hallmark · waive 72 · div.instrument · der Dienstplan läuft bewusst über den Rahmen hinaus, denn ein gerechneter Plan hat kein Ende */
/* Hallmark · waive 79 · hero · unter der Handlung folgt der gerechnete Dienstplan als Instrument und füllt den ersten Bildschirm */
/* Hallmark · waive 77 · artikel-text und Kernplattform · Lesetext und die kurze Liste des gemeinsamen Kerns bleiben schmal, damit Zeilen lesbar bleiben */
/* Hallmark · waive 49b · Titel der Leitfäden · die Titel der Leitfäden sind Überschriften und brechen auf schmalen Telefonen um wie jede Überschrift */
/* Hallmark · waive 78 · Leitfäden und Artikel · Überschriften der Leitfäden sind Einträge einer Liste und keine Abschnittsköpfe */
/* ══════════════════════════════════════════════════════════════════════════
   CENTRIC — Website, Gestaltung Crystal 1.5 (Grundlage Hallmark-Überarbeitung 2026-12-03)

   Idee: der Plan als Bogen. Ein ruhiges Raster aus Linien
   und Weißraum über Crystal-1.5-Oberflächen. Kupfer/Amber ist
   die eine Akzentfarbe, Früh/Spät/Nacht sind die einzigen weiteren Töne.
   Hallmark · posture: sachlich, skandinavisch reduziert, B2B · job: Schichtbetriebe
   verstehen in Sekunden, was CENTRIC rechnet, und fragen eine Vorführung an.
   Hallmark · nav: Kopf opak, Marke links, Anmelden und Menü rechts, alle Ziele ≥ 44 px.
   Hallmark · hero: Überschrift, ein Satz, eine Handlung; darunter das Instrument.
   Hallmark · footer: Adresse, vier Spalten Verweise, eine Zeile Grundsätze.
   Hallmark · copy: verbatim · Preis-, Status- und Rechtswortlaute sind durch
   pruefungen/website-quelle.test.js gepinnt; Gedankenstriche darin bleiben.

   Dieselbe Marke und dieselben Tokens wie die Anwendung (src/v4/tokens.js). Die
   Rohwerte stehen nur im Token-Block :root; die Erscheinungsbilder setzen Verweise.
   Ohne Wahl folgt die Seite dem System; eine feste Wahl (Knopf im Kopf) hat Vorrang.
   Schrift: Geist (OFL 1.1), lokal. Abstände auf der 4-px-Skala, eine Spaltenlücke.
   ══════════════════════════════════════════════════════════════════════════ */

:root{
__TOKENS_ROH__
__TOKENS_HELL__
  --wrap:1200px;
  --pad:clamp(16px,4vw,40px);
  --spalt:clamp(24px,4vw,56px);
  --mass:62ch;
  --abschnitt:clamp(64px,8vw,112px);
  --r-klein:4px; --r-mittel:8px; --r-gross:12px;
  --ziel:44px;
  --schrift:Geist,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif;
  color-scheme:light;
}
@media (prefers-color-scheme:dark){
  :root:not([data-thema="hell"]){
__TOKENS_DUNKEL__
    color-scheme:dark;
  }
}
:root[data-thema="dunkel"]{
__TOKENS_DUNKEL__
  color-scheme:dark;
}

*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%; scroll-behavior:smooth; scroll-padding-top:80px; overflow-x:clip}
@media (prefers-reduced-motion:reduce){
  html{scroll-behavior:auto}
  *,*::before,*::after{animation:none!important; transition:none!important}
}

body{margin:0; overflow-x:clip; background:var(--grund); color:var(--text); font-family:var(--schrift);
  font-size:1.0625rem; font-weight:400; line-height:1.6; -webkit-font-smoothing:antialiased}
.tab,.ra-zeilen,.p-tag,.p-lab{font-variant-numeric:tabular-nums}

img,svg{max-width:100%}
p{margin:0 0 1em}
strong,b{font-weight:600}
ul{margin:0 0 1em; padding-left:1.1em}

h1,h2,h3{font-family:var(--schrift); font-weight:600; line-height:1.15; letter-spacing:-.02em;
  text-wrap:balance; margin:0 0 .4em; overflow-wrap:break-word; hyphens:manual; color:var(--text)}
h1{font-size:clamp(2.25rem,1.5rem + 3.2vw,4rem); letter-spacing:-.03em; line-height:1.05}
h2{font-size:clamp(1.625rem,1.3rem + 1.4vw,2.5rem)}
h3,.artikel-eintrag h2,h2.tf-name,.zelle h2{font-size:1.1875rem; line-height:1.3; letter-spacing:-.01em; margin-bottom:.4em}
.recht-kopf h1,.sect-titel h1{overflow-wrap:anywhere}
code{overflow-wrap:anywhere}

a{color:var(--akzent); text-decoration:none}
a:hover{text-decoration:underline; text-underline-offset:.2em; text-decoration-thickness:1px}
main p a:not(.btn),main li a:not(.btn),main dd a:not(.btn),main label a,.fuss-adr a{text-decoration:underline;
  text-underline-offset:.2em; text-decoration-thickness:1px}
:focus-visible{outline:3px solid var(--fokus); outline-offset:2px}

.skip{position:absolute; left:8px; top:-200px; background:var(--flaeche); color:var(--text);
  padding:12px 16px; z-index:100; font-weight:600; border:2px solid var(--fokus); border-radius:var(--r-mittel)}
.skip:focus{top:8px}

.wrap{max-width:var(--wrap); margin-inline:auto; padding-inline:var(--pad)}

.lead{font-size:clamp(1.125rem,1.05rem + .35vw,1.3125rem); line-height:1.5; color:var(--text-dim);
  max-width:60ch; margin-bottom:0}
.klein{font-size:.875rem; line-height:1.6; color:var(--text-schwach); max-width:52ch}
.klein.mitte{text-align:left}
.mehr{margin:32px 0 0}
.sect>.wrap>:last-child{margin-bottom:0}

/* ── Hinweis vor der Markteinführung: eine ruhige Zeile unter dem Kopf ── */
.hinweis-band{margin:0; background:var(--warn-flaeche); color:var(--text); font-size:.875rem; line-height:1.5}
.hinweis-band .wrap{padding-block:8px}
.hinweis-band strong{font-weight:600}

/* ══ Kopf ══════════════════════════════════════════════════════════════ */
.kopf{position:sticky; top:0; z-index:60; background:var(--grund); border-bottom:1px solid var(--linie)}
.kopf-in{display:flex; align-items:center; gap:16px; min-height:64px}
.marke{display:inline-flex; align-items:center; min-height:var(--ziel); color:var(--text); border-radius:var(--r-klein)}
.marke:hover{text-decoration:none}
.wortmarke{display:inline-flex; align-items:center; gap:12px}
.wortmarke .bildmarke{display:block; flex-shrink:0}
.wortmarke .wm{height:13px; width:auto}
.fuss-marke .wortmarke .wm{height:15px}
.wortmarke .wm-dunkel{display:var(--wm-dunkel)}
.wortmarke .wm-hell{display:var(--wm-hell)}
.nav{display:flex; gap:4px; margin-inline:auto}
.nav a{font-size:.9375rem; font-weight:400; color:var(--text-dim); padding:0 12px; min-height:var(--ziel);
  display:inline-flex; align-items:center; border-radius:var(--r-mittel)}
.nav a:hover{color:var(--text); background:var(--still); text-decoration:none}
.nav a[aria-current]{color:var(--text); font-weight:600; box-shadow:inset 0 -2px 0 var(--akzent);
  border-radius:0}
.kopf-akt{display:flex; align-items:center; gap:4px}

/* ── Knöpfe ── */
.btn{display:inline-flex; align-items:center; justify-content:center; gap:8px; min-height:var(--ziel);
  padding:0 20px; font-family:var(--schrift); font-size:.9375rem; font-weight:600; border:1px solid var(--steuer);
  color:var(--text); background:transparent; cursor:pointer; border-radius:var(--r-mittel); text-align:center;
  line-height:1.25; white-space:nowrap; transition:background-color .14s, color .14s, border-color .14s}
.btn:hover{background:var(--still); text-decoration:none}
.btn:active{transform:translateY(1px)}
.btn-voll-akzent,.btn-primary{background:var(--akzent); color:var(--auf-akzent); border-color:var(--akzent)}
.btn-voll-akzent:hover,.btn-primary:hover{background:var(--akzent-hell); border-color:var(--akzent-hell)}
.btn-gross{min-height:52px; padding:0 28px; font-size:1rem}
.btn-voll{width:100%; margin-top:20px}
.btn-kopf{padding:0 16px}
.link-pfeil{display:inline-flex; align-items:center; min-height:var(--ziel); font-weight:600; color:var(--text);
  text-decoration:underline; text-underline-offset:.25em; text-decoration-thickness:1px}
.link-pfeil::after{content:""; margin-left:8px}
.link-pfeil:hover{color:var(--akzent)}

/* Darstellung: ein Zeichen je Zustand (Kontrast = wie System, Sonne = hell, Mond = dunkel) */
.thema-knopf,.burger{display:inline-flex; align-items:center; justify-content:center; width:var(--ziel);
  height:var(--ziel); border:0; border-radius:var(--r-mittel); background:transparent; color:var(--text);
  cursor:pointer; padding:0}
.thema-knopf:hover,.burger:hover{background:var(--still)}
.thema-knopf[hidden]{display:none}
.thema-knopf svg{width:20px; height:20px; fill:none; stroke:currentColor; stroke-width:1.75; stroke-linecap:round; stroke-linejoin:round}
.tk-hell,.tk-dunkel{display:none}
:root[data-thema="hell"] .tk-system,:root[data-thema="dunkel"] .tk-system{display:none}
:root[data-thema="hell"] .tk-hell,:root[data-thema="dunkel"] .tk-dunkel{display:block}
.burger{display:none; flex-direction:column; gap:4px}
.burger span{display:block; width:20px; height:2px; border-radius:2px; background:var(--text)}
.burger[aria-expanded="true"] span:first-child{transform:translateY(3px) rotate(45deg)}
.burger[aria-expanded="true"] span:last-child{transform:translateY(-3px) rotate(-45deg)}

/* ══ Abschnitte ═══════════════════════════════════════════════════════ */
.sect{padding-block:var(--abschnitt); background:var(--grund); color:var(--text); position:relative}
.sect+.sect:not(.sect-hell):not(.dunkel):not(.sect-cta){border-top:1px solid var(--linie)}
.sect-kopf{max-width:64ch; margin-bottom:clamp(32px,4vw,56px)}
.sect-kopf>h1,.sect-kopf>h2{margin-bottom:.3em}
.sect-kopf>.lead{margin-top:.6em}
.sect-hell{background:var(--still); --text-schwach:var(--text-dim)}
.dunkel{}
.sect-titel{padding:clamp(48px,6vw,96px) 0 clamp(40px,4vw,64px)}
.sect-titel h1{font-size:clamp(2.25rem,1.6rem + 2.4vw,3.25rem)}
.sect-titel .sect-kopf{margin-bottom:0}
.sect-titel+.sect{padding-top:clamp(40px,4vw,64px); border-top:0!important}
.sect-titel .lead{margin-top:16px}

/* ══ Kopf der Startseite ═══════════════════════════════════════════════ */
.hero{padding-block:var(--abschnitt) 0}
.hero>.wrap{display:grid; grid-template-columns:minmax(0,1fr); column-gap:var(--spalt)}
.hero-text{max-width:44rem}
.hero-branchen{display:none}
@media (min-width:60rem){
  .hero>.wrap{grid-template-columns:minmax(0,1.4fr) minmax(0,1fr); align-items:end}
  .hero-branchen{display:block; border-top:1px solid var(--linie-stark); padding-top:16px}
}
.hb-titel{font-size:.9375rem; font-weight:600; margin:0 0 4px}
.hero-branchen ul{list-style:none; margin:0; padding:0}
.hero-branchen li{display:grid; grid-template-columns:minmax(0,auto) minmax(0,1fr); gap:4px 16px; align-items:baseline;
  padding:8px 0; border-bottom:1px solid var(--linie)}
main .hero-branchen a{font-weight:600; color:var(--text); text-decoration:none; min-height:var(--ziel); display:inline-flex;
  align-items:center}
.hero-branchen a::after{content:""; margin-left:8px}
.hero-branchen a:hover{color:var(--akzent)}
.hero-branchen span{font-size:.875rem; color:var(--text-dim); text-align:right}
.hb-fuss{font-size:.8125rem; color:var(--text-dim); margin:12px 0 0}
.hero h1{max-width:14ch; margin-bottom:.3em}
.hero .lead{max-width:40ch; color:var(--text-dim)}
.hero-akt{display:flex; gap:16px 24px; flex-wrap:wrap; align-items:center; margin-top:32px}
.vier .hero-akt{margin-top:28px}

/* ══ Listen mit Linien statt Karten ═══════════════════════════════════ */
.feld-3,.grid-3,.grid-4,.grid-2,.zahlen,.pruef-liste,.artikel-liste{display:grid;
  grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr)); gap:32px var(--spalt)}
.grid-4{grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr))}
.grid-2{grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr))}
.feld-3>*,.grid-3>*,.grid-4>*,.grid-2>*,.zahlen>*,.artikel-liste>*{border-top:1px solid var(--linie-stark);
  padding-top:20px; min-width:0}
.zelle,.karte{position:relative}
.zelle p,.karte p,.artikel-eintrag p{color:var(--text-dim); font-size:1rem; margin-bottom:0}
.zelle p+p,.karte p+p,.artikel-eintrag p+p{margin-top:.8em}
.artikel-eintrag .klein{font-size:.875rem; color:var(--text-schwach)}
.karte-link a{display:inline-flex; align-items:center; min-height:var(--ziel); margin-top:8px; font-weight:600;
  text-decoration:underline; text-underline-offset:.2em}
.karte>a.paket-verweis,main p>a[href^="mailto:"],main p>a[href^="tel:"]{display:inline-block; padding-block:2px; margin-block:-2px}
.artikel-eintrag h2 a{color:var(--text); text-decoration:none}
.artikel-eintrag h2 a:hover{color:var(--akzent); text-decoration:underline}
.preis-mini{font-size:.875rem; font-weight:600; color:var(--text)!important; margin-top:12px!important}

.tick{list-style:none; padding:0; margin:20px 0 0; display:grid; gap:8px}
.tick li{position:relative; padding-left:24px; color:var(--text-dim); font-size:1rem; line-height:1.5}
.tick li::before{content:""; position:absolute; left:0; top:.4em; width:8px; height:12px; border-radius:2px;
  background:var(--akzent)}
.tick.gross li{font-size:1.0625rem}

/* ══ Zweispalter ═══════════════════════════════════════════════════════ */
.split{display:grid; grid-template-columns:minmax(0,1fr) minmax(0,.9fr); gap:40px var(--spalt); align-items:center}
.split.umgekehrt>div:first-child{order:2}
.split h2{margin-bottom:.3em}
.split .lead{margin-bottom:1.2em}
.split .btn,.split .link-pfeil{margin-top:24px}
.ring{display:flex; flex-direction:column; gap:16px; align-items:center}
.bild-lab{font-size:.875rem; line-height:1.6; color:var(--text-schwach); text-align:center; max-width:44ch; margin:0}

/* ══ Branchen auf der Startseite ═════════════════════════════════════ */
.pakete-liste{list-style:none; margin:0; padding:0; border-top:1px solid var(--linie-stark)}
.pakete-liste li{display:grid; grid-template-columns:minmax(0,14rem) minmax(0,1fr) auto; gap:4px var(--spalt);
  align-items:baseline; padding:20px 0; border-bottom:1px solid var(--linie)}
.pakete-liste h3{margin:0; font-size:1.1875rem}
main .pakete-liste h3 a{color:var(--text); text-decoration:none}
.pakete-liste h3 a::after{content:""; margin-left:8px}
main .pakete-liste h3 a:hover{color:var(--akzent)}
.pakete-liste p{margin:0; color:var(--text-dim)}
.pakete-liste .pl-preis{display:grid; gap:4px; justify-items:end; text-align:right; min-width:14rem}
.pl-betrag{font-size:1.125rem; font-weight:600; white-space:nowrap; color:var(--text)}
.pl-kennz{font-size:.8125rem; line-height:1.4; color:var(--text-dim)}
.pl-stufe{white-space:nowrap}
.stand-satz{margin:24px 0 0; font-size:.875rem; line-height:1.5; color:var(--text-dim); max-width:52ch}
.stand-satz strong{color:var(--text)}
.pl-stand{margin:20px 0 0; font-size:.875rem; color:var(--text-schwach); max-width:var(--mass)}

/* ══ Branchenseite: ein Paket je Abschnitt ═══════════════════════════ */
.paket{display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.5fr); gap:32px var(--spalt)}
.paket-kopf h2{margin-bottom:12px}
.paket-preis{display:grid; gap:4px; margin:0 0 12px}
.pp-betrag{font-size:1.125rem; font-weight:600; color:var(--text); white-space:nowrap}
.pp-einheit{font-size:.875rem; color:var(--text-dim)}
.pp-rest{font-size:.8125rem; line-height:1.4; color:var(--text-dim)}
.paket-stand{font-size:.875rem; color:var(--text-schwach); margin:0}
.paket-umfang .lead{margin-bottom:20px}
.module{margin:20px 0 0; border-top:1px solid var(--linie-stark)}
.module>div{padding:16px 0; border-bottom:1px solid var(--linie)}
.module dt{font-weight:600}
.module dd{margin:4px 0 0; color:var(--text-dim)}
.paket-bild{grid-column:1/-1; margin:0}
.paket-bild figcaption{font-size:.875rem; color:var(--text-schwach); margin-bottom:12px}

/* ══ Schritte ══════════════════════════════════════════════════════════ */
.schritte{list-style:none; margin:0; padding:0; display:grid;
  grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr)); gap:32px var(--spalt); counter-reset:s}
.schritte li{border-top:1px solid var(--linie-stark); padding-top:20px}
.schritte .nr{display:block; font-weight:600; font-size:.875rem; color:var(--akzent); margin-bottom:12px}
.schritte h3{margin-bottom:.4em}
.schritte p{margin:0; font-size:1rem; color:var(--text-dim)}

/* ══ Prüfliste ═════════════════════════════════════════════════════════ */
.pruef-liste{gap:0 var(--spalt)}
.pruef-liste>div{padding:16px 0; display:grid; gap:4px; border-bottom:1px solid var(--linie)}
.pruef-liste strong{font-weight:600; font-size:1.0625rem; line-height:1.3}
.pruef-liste span{font-size:.9375rem; color:var(--text-dim)}

/* ══ Tafeln ════════════════════════════════════════════════════════════ */
.tabelle-w{overflow-x:auto; border-top:1px solid var(--linie-stark)}
.tabelle-w:focus-visible{outline:3px solid var(--fokus); outline-offset:2px}
.tab{width:100%; border-collapse:collapse; min-width:520px}
.tab th,.tab td{text-align:left; padding:12px 16px 12px 0; border-bottom:1px solid var(--linie); font-size:.9375rem;
  vertical-align:top}
.tab th{font-size:.875rem; font-weight:600; color:var(--text-dim)}
.tab strong{font-weight:600}
.kurz{display:inline-block; font-size:.8125rem; font-weight:600; color:var(--akzent)}

/* ══ Preise ════════════════════════════════════════════════════════════ */
.tarif-tafel{display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr)); gap:40px var(--spalt)}
.tf-sp{display:flex; flex-direction:column; border-top:2px solid var(--linie-stark); padding-top:24px}
.tf-sp-mitte{border-top-color:var(--akzent)}
h2.tf-name{margin:0 0 12px; font-size:1.375rem}
.tf-preis{display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 12px; margin:0 0 8px}
.tf-preis b{font-weight:600; font-size:clamp(2.5rem,2rem + 2vw,3.25rem); line-height:1; letter-spacing:-.03em; color:var(--text)}
.tf-preis span{font-size:.875rem; line-height:1.45; color:var(--text-schwach)}
.tf-hinweis,.stufen-kennz,.ra-kennz{font-size:.8125rem; line-height:1.5; margin:0 0 16px; color:var(--text-dim); max-width:65ch}
.tf-hinweis strong,.stufen-kennz strong,.ra-kennz strong{font-weight:600; color:var(--text)}
.ra-kennz{color:inherit; margin-top:12px}
.tf-claim{color:var(--text); font-size:1rem; margin-bottom:12px}
.tf-grenze{font-size:.875rem; color:var(--text-schwach); border-top:1px solid var(--linie); padding-top:12px; margin:16px 0 0}
.tabelle-w+.klein,.klein+.stufen-kennz{margin-top:12px}
.tf-sp .tick{flex:1; align-content:start; margin-top:8px}

.preis-teaser{border-top:1px solid var(--linie-stark)}
.pt-zeile{display:grid; grid-template-columns:minmax(0,1fr) auto; gap:4px 20px; padding:16px 0;
  border-bottom:1px solid var(--linie); align-items:baseline}
.pt-name{font-size:1.1875rem; font-weight:600}
.pt-preis{font-weight:600; font-size:1.5rem; line-height:1.1; letter-spacing:-.02em; color:var(--text); text-align:right}
.pt-bis{grid-column:1/-1; font-size:.875rem; color:var(--text-schwach)}
.preis-teaser .klein{margin:12px 0 0}
.pt-kennz{display:block; font-size:.75rem; font-weight:400; line-height:1.3; color:var(--text-schwach); letter-spacing:0}

/* ══ Rechner ═══════════════════════════════════════════════════════════ */
.rechner{display:grid; grid-template-columns:minmax(0,1.2fr) minmax(0,.8fr); align-items:start; column-gap:var(--spalt);
  border-top:1px solid var(--linie-stark); min-width:0; max-width:100%}
.rechner-ein{padding:28px 0; display:grid;
  grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr)); gap:32px var(--spalt); align-content:start; min-width:0; max-width:100%}
.feld{display:grid; grid-template-columns:minmax(0,1fr); gap:8px; min-width:0}
.feld[hidden]{display:none}
.feld-voll{grid-column:1/-1}
.feld label,.feld legend{font-size:.9375rem; font-weight:600; color:var(--text); padding:0; max-width:100%; overflow-wrap:break-word}
fieldset.feld{border:0; margin:0; padding:0; min-width:0}
input:not([type=checkbox]):not([type=radio]),select,textarea{font-family:var(--schrift); font-size:1rem;
  min-height:var(--ziel); padding:8px 12px; border:1px solid var(--steuer); border-radius:var(--r-mittel);
  background:var(--flaeche); color:var(--text); width:100%; min-width:0; max-width:100%}
select{text-overflow:ellipsis}
textarea{min-height:112px}
input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid var(--fokus); outline-offset:2px;
  border-color:var(--akzent)}
.ringfeld{gap:12px; align-content:start}
.ring-lab{font-size:.9375rem; font-weight:600; color:var(--text); line-height:1.3; min-height:2.6em}
.ringfeld .ring{display:grid; grid-template-columns:var(--ziel) minmax(0,176px) var(--ziel); justify-content:center;
  align-items:center; gap:8px 8px; width:100%}
.rr-scheibe{grid-column:2; grid-row:1; width:100%; aspect-ratio:1; border-radius:50%; cursor:pointer; touch-action:none}
.rr-scheibe:focus-visible{outline:3px solid var(--fokus); outline-offset:0}
.rr-scheibe:active{cursor:grabbing}
.ring-svg-regler{display:block; width:100%; height:100%; overflow:visible}
.rr-spur{fill:none; stroke:var(--linie); stroke-width:1}
.rr-stufe{fill:none; stroke-linecap:round; stroke:var(--linie-stark); transition:stroke .18s ease}
.rr-stufe.-belegt{stroke:var(--akzent)}
.rr-stufe.-griff{stroke:var(--akzent-hell)}
.rr-zahl{fill:var(--text); font-family:var(--schrift); font-weight:600; font-size:40px; letter-spacing:-.02em}
.rr-einheit{fill:var(--text-schwach); font-family:var(--schrift); font-size:12px; font-weight:400}
.rr-tasten{display:contents; font-size:.8125rem; color:var(--text-schwach)}
.rr-tasten button{grid-row:1; width:var(--ziel); height:var(--ziel); border:1px solid var(--steuer);
  background:var(--flaeche); color:var(--text); font-family:var(--schrift); font-size:1.25rem; line-height:1;
  border-radius:50%; cursor:pointer}
.rr-tasten button:first-child{grid-column:1}
.rr-tasten button:last-child{grid-column:3}
.rr-tasten button:hover:not(:disabled){background:var(--akzent-flaeche)}
/* Gesperrt in drei Kanälen: gestrichelter Rand, schwache Schrift, kein Zeiger */
.rr-tasten button:disabled{border-style:dashed; color:var(--text-schwach); background:transparent; cursor:not-allowed}
.rr-tasten span{grid-column:1/-1; grid-row:2; text-align:center; font-size:.8125rem; color:var(--text-schwach)}

.checks{display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr)); gap:8px; min-width:0; max-width:100%}
.checks .check{position:relative; cursor:pointer; min-width:0; max-width:100%}
.checks .check input{position:absolute; opacity:0; width:1px; height:1px}
.check-feld{display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:6px 12px; width:100%; min-width:0; padding:12px;
  border:1px solid var(--steuer); border-radius:var(--r-mittel); background:var(--flaeche)}
.check-feld b{font-weight:400; font-size:.9375rem; min-width:0; overflow-wrap:break-word}
.check-feld em{font-style:normal; font-size:.875rem; color:var(--text-schwach); margin-left:auto; white-space:nowrap}
.checks .check input:focus-visible + .check-feld{outline:3px solid var(--fokus); outline-offset:2px}
.checks .check input:checked + .check-feld{border-color:var(--akzent); background:var(--akzent-flaeche)}
.feld .check,.check{display:flex; align-items:flex-start; gap:12px; font-size:.9375rem; line-height:1.45;
  color:var(--text); cursor:pointer}
.check input{margin-top:-1px; accent-color:var(--akzent); width:24px; height:24px; flex-shrink:0}

#rechner{scroll-margin-top:88px}
.rechner-aus{background:var(--grund); color:var(--text); padding:28px 24px; margin-top:28px; align-self:start; min-width:0; max-width:100%}
.ra-innen{min-width:0}
.ra-lab{font-size:.9375rem; font-weight:600; color:var(--text); margin:0}
.ra-stufe{font-size:.875rem; color:var(--text-dim); margin:4px 0 16px}
.ra-summe{font-weight:600; font-size:clamp(2.75rem,2rem + 3vw,4rem); line-height:1; letter-spacing:-.03em;
  color:var(--text); margin:0 0 24px}
.ra-summe em{font-style:normal; font-size:.4em; font-weight:400; color:var(--text-dim)}
.ra-zeilen{margin:0 0 16px; padding-top:16px; border-top:1px solid var(--linie); display:grid;
  grid-template-columns:minmax(0,1fr) auto; gap:8px 16px; font-size:.9375rem; min-width:0}
.ra-zeilen[hidden]{display:none}
.ra-zeilen dt{color:var(--text-dim); min-width:0; overflow-wrap:anywhere}
.ra-zeilen dd{margin:0; text-align:right; color:var(--text); font-weight:600; white-space:nowrap}
.ra-kopf{font-size:.875rem; line-height:1.55; color:var(--text-dim); margin:0 0 20px}
.rechner-aus .btn-voll{margin-top:0}
.rechner+p,.rechner+.klein,.tarif-tafel+.klein{margin-top:24px}
@media (min-width:60rem){ .rechner-aus{position:sticky; top:96px} }

/* ══ Fragen ════════════════════════════════════════════════════════════ */
.faq{border-top:1px solid var(--linie-stark)}
/* Fragen: Kopf links, Antworten rechts; so steht jede Zwischenüberschrift bei ihren Fragen */
@media (min-width:60rem){
  .sect>.wrap:has(>.faq){display:grid; grid-template-columns:minmax(0,1fr) minmax(0,2fr); gap:56px var(--spalt); align-items:start}
  .sect>.wrap:has(>.faq)>h2{margin:0; padding-top:16px; font-size:1.5rem}
  .sect>.wrap:has(>.faq)>*{grid-column:2}
  .sect>.wrap:has(>.faq)>.sect-kopf,.sect>.wrap:has(>.faq)>h2{grid-column:1}
  .sect>.wrap:has(>.faq)>h2+.faq{margin-top:0}
  .sect>.wrap:has(>.faq)>.faq{margin-bottom:0}
}
.faq details{border-bottom:1px solid var(--linie)}
.faq summary{cursor:pointer; padding:16px 48px 16px 0; min-height:var(--ziel); position:relative; list-style:none;
  display:block; border-radius:var(--r-klein)}
.faq summary::-webkit-details-marker{display:none}
.faq summary span{font-weight:600; font-size:clamp(1.0625rem,1rem + .25vw,1.1875rem); line-height:1.35}
.faq summary:hover span{color:var(--akzent)}
.faq summary::after{content:""; position:absolute; right:8px; top:calc(50% - 1px); width:14px; height:2px;
  border-radius:2px; background:var(--akzent)}
.faq summary::before{content:""; position:absolute; right:14px; top:calc(50% - 7px); width:2px; height:14px;
  border-radius:2px; background:var(--akzent); transition:transform .2s,opacity .2s}
.faq details[open] summary::before{transform:scaleY(0); opacity:0}
.faq-a{padding:0 0 20px; color:var(--text-dim); max-width:68ch}
.faq+h2{margin-top:48px}

/* ══ Zahlen ════════════════════════════════════════════════════════════ */
.zahlen strong{display:block; font-weight:600; font-size:clamp(2.5rem,1.8rem + 2.4vw,3.25rem); line-height:1;
  letter-spacing:-.03em; color:var(--text)}
.zahlen span{display:block; margin-top:12px; font-size:1rem; color:var(--text-dim)}

/* ══ Artikel ═══════════════════════════════════════════════════════════ */
.artikel-text{max-width:var(--mass); font-size:1.0625rem}
.artikel-text h2{margin-top:1.8em; font-size:clamp(1.5rem,1.2rem + 1.2vw,2rem)}
.artikel-text p{color:var(--text-dim)}
.artikel-text strong{color:var(--text)}
.art-bild{margin:48px 0; text-align:center}
.art-bild .ring-svg{max-width:420px}
.art-bild figcaption{font-size:.875rem; line-height:1.6; color:var(--text-schwach); margin-top:16px}
.art-schluss{margin-top:2em; padding-top:1.2em; border-top:1px solid var(--linie); font-weight:600;
  font-size:clamp(1.3rem,1.1rem + .8vw,1.7rem); line-height:1.3; color:var(--text)!important}

/* ══ Kontakt ═══════════════════════════════════════════════════════════ */
.kontakt{display:grid; grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr); gap:40px var(--spalt); align-items:start}
.k-form{border-top:1px solid var(--linie-stark); padding-top:24px; display:grid;
  grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr)); gap:20px var(--spalt)}
.k-form h2,.k-form>.klein,.k-form>button,.k-hinweis{grid-column:1/-1}
.k-form h2{margin-bottom:0}
.k-hinweis{margin:0; font-size:.9375rem; font-weight:600; color:var(--akzent); min-height:1.5em}
.k-seite{display:grid; gap:0}
.k-seite .karte{border-top:1px solid var(--linie-stark); padding:20px 0 24px}
.k-seite p{font-size:1rem; color:var(--text-dim)}
.k-seite p:last-child{margin-bottom:0}

/* ══ Rechtstexte ═══════════════════════════════════════════════════════ */
.recht{max-width:54ch}
.recht h2{font-size:clamp(1.25rem,1.1rem + .6vw,1.5rem); margin-top:1.9em}
.recht p,.recht li{color:var(--text-dim)}
.muster{margin-top:2.4em; padding:16px; background:var(--warn-flaeche); border:1px solid var(--warn);
  color:var(--text)!important}
.vier{max-width:60ch}

/* ══ Band, Aufruf, Fuß ═════════════════════════════════════════════════ */
.band{list-style:none; margin:0; padding:0; display:flex; gap:8px 24px; flex-wrap:wrap; font-size:1rem; font-weight:600;
  color:var(--text-dim)}
.band li,.band span{display:inline-flex; align-items:center; gap:8px}
.band li::before{content:""; width:8px; height:12px; border-radius:2px; background:var(--akzent)}
.band-mitte{justify-content:center}

.sect-cta{background:var(--grund); color:var(--text)}
.cta{display:grid; grid-template-columns:minmax(0,1fr) auto; gap:24px var(--spalt); align-items:end}
.cta h2{margin-bottom:.25em}
.cta p{color:var(--text-dim); max-width:56ch; margin:0}
.cta-akt{display:flex; gap:12px; flex-wrap:wrap}

.fuss{background:var(--grund); color:var(--text-dim); border-top:1px solid var(--linie); --text-schwach:var(--text-dim);
  padding:clamp(48px,5vw,72px) 0 24px; font-size:.9375rem}
.fuss-oben{display:grid; grid-template-columns:minmax(0,.85fr) minmax(0,2fr); gap:40px var(--spalt);
  padding-bottom:32px; border-bottom:1px solid var(--linie)}
.fuss-marke p{max-width:48ch; margin:16px 0 0; color:var(--text-dim)}
.fuss-adr{display:block; margin-top:16px; font-style:normal; font-size:.875rem; line-height:1.7; color:var(--text-dim)}
.fuss a{color:var(--text-dim)}
.fuss a:hover{color:var(--akzent)}
.fuss-spalten{display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,11rem),1fr)); gap:24px var(--spalt)}
.fuss-spalten h2{font-size:.9375rem; font-weight:600; color:var(--text); margin-bottom:8px}
.fuss-spalten ul{list-style:none; padding:0; margin:0; display:grid; gap:0}
.fuss-spalten a{display:inline-flex; align-items:center; min-height:var(--ziel); min-width:var(--ziel); white-space:nowrap}
@media (min-width:72rem){
  .fuss-oben{grid-template-columns:minmax(0,1fr) minmax(0,3fr)}
  .fuss-spalten{grid-template-columns:repeat(4,auto); justify-content:space-between; column-gap:16px}
}
.fuss-unten{display:flex; justify-content:space-between; gap:16px; flex-wrap:wrap; padding-top:20px; font-size:.875rem}
.fuss-unten p{margin:0}

/* ══ Beispielbögen ═════════════════════════════════════════════════════ */
.karte-bild{border-top:1px solid var(--linie-stark); padding-top:20px}
.plan-kopf{display:flex; justify-content:space-between; align-items:baseline; gap:12px; flex-wrap:wrap; font-size:.875rem;
  font-weight:600; color:var(--text-dim); margin-bottom:16px}
.lab{color:var(--text-schwach); font-weight:400}
.plan-fuss{list-style:none; padding:0; display:flex; gap:8px 16px; flex-wrap:wrap; margin:16px 0 0; font-size:.875rem;
  color:var(--text-dim)}
.plan-fuss li,.plan-fuss span{display:inline-flex; align-items:center; gap:8px}
.pt{width:8px; height:12px; border-radius:2px; display:inline-block; background:var(--frei)}
.pt.f{background:var(--fruh)} .pt.s{background:var(--spat)}
.pt.n{background:var(--nachtm)}
.pt.o{background:none; box-shadow:inset 0 0 0 1px var(--frei)}

.plan-svg .f{fill:var(--fruh)}
.plan-svg .s{fill:var(--spat)}
.plan-svg .n{fill:var(--nachtm)}
.plan-svg .o{fill:none; stroke:var(--frei); stroke-width:.8}
.ring-svg .b{fill:none; stroke-linecap:round; stroke-width:var(--sw)}
.ring-svg .b.f{stroke:var(--fruh)}
.ring-svg .b.s{stroke:var(--spat)}
.ring-svg .b.n{stroke:var(--nachtm)}
.ring-svg .b.o{stroke:var(--frei); stroke-width:.9}
.ring-svg .mitte-ring{fill:none; stroke:var(--linie-stark); stroke-width:1.2}
.ring-svg .mitte{fill:var(--text); font-family:var(--schrift); font-weight:600}
.ring-svg .mitte-lab{fill:var(--text-schwach); font-family:var(--schrift); font-weight:400}

/* ══ Schmale Bildschirme ═══════════════════════════════════════════════ */
@media (max-width:1100px){ .nav a{padding:0 8px; font-size:.875rem} }
@media (max-width:1040px){
  .split,.rechner,.kontakt,.paket{grid-template-columns:minmax(0,1fr)}
  .split.umgekehrt>div:first-child{order:0}
  .fuss-oben{grid-template-columns:minmax(0,1fr)}
  .ring{max-width:400px; margin-inline:auto}
}
@media (max-width:900px){
  body{font-size:1rem}
  .nav{position:absolute; top:100%; left:0; right:0; background:var(--grund); border-bottom:1px solid var(--linie);
    flex-direction:column; gap:0; padding:8px var(--pad) 16px; display:none}
  .nav.offen{display:flex}
  .nav a{width:100%; border-bottom:1px solid var(--linie); border-radius:0}
  .nav a[aria-current]{box-shadow:inset 2px 0 0 var(--akzent); padding-left:12px}
  .burger{display:inline-flex}
  .kopf-akt{margin-left:auto}
  /* Ohne Skript: kein toter Menüknopf, die Navigation steht als umbrechende Zeile unter dem Kopf. */
  html:not(.js) .kopf{position:static}
  html:not(.js) .kopf-in{flex-wrap:wrap}
  html:not(.js) .burger{display:none}
  html:not(.js) .nav{display:flex; position:static; order:1; width:100%; flex-direction:row; flex-wrap:wrap; padding:0 0 8px; border:0; margin:0}
  html:not(.js) .nav a{width:auto; border:0}
  .pakete-liste li{grid-template-columns:minmax(0,1fr)}
  .pakete-liste .pl-preis{text-align:left; justify-items:start; min-width:0}
  .cta{grid-template-columns:minmax(0,1fr); align-items:start}
}
@media (max-width:600px){
  .hero-akt .btn{width:100%}
  /* Rechner: je Wert eine Zeile, Bezeichnung links, Stepper rechts */
  .rechner-ein{grid-template-columns:minmax(0,1fr); padding:8px 0 24px; gap:0}
  .ringfeld{grid-column:1/-1; grid-template-columns:minmax(0,1fr) var(--ziel) 84px var(--ziel); align-items:center; gap:0 4px;
    min-height:56px; padding:8px 0; border-bottom:1px solid var(--linie)}
  .ringfeld .ring{display:contents}
  .ring-lab{grid-column:1; grid-row:1; min-height:0; min-width:0; overflow-wrap:break-word}
  .rr-tasten span{grid-column:1; grid-row:2; text-align:left}
  .rr-tasten button:first-child{grid-column:2; grid-row:1/3}
  .rr-tasten button:last-child{grid-column:4; grid-row:1/3}
  .rr-scheibe{grid-column:3; grid-row:1/3; width:84px; min-height:var(--ziel); height:auto; aspect-ratio:auto; border-radius:var(--r-mittel);
    display:flex; flex-direction:column; align-items:center; justify-content:center; gap:1px; pointer-events:none}
  .rr-scheibe .ring-svg-regler{display:none}
  .rr-scheibe::before{content:attr(aria-valuenow); font-size:1.125rem; font-weight:600; line-height:1.1; font-variant-numeric:tabular-nums}
  .rr-scheibe[data-einheit]::after{content:attr(data-einheit); font-size:.75rem; font-weight:400; line-height:1.15; color:var(--text); text-align:center}
  .rechner-ein>.feld:not(.ringfeld):not(.feld-voll){padding-top:16px}
  .feld-voll{padding-top:16px}
  .rechner-aus{padding:20px 16px; margin-top:0}
  .rechner-aus .btn,.individual-band .btn,.tf-sp .btn,.vorschau-karte .btn{white-space:normal; padding-block:8px; max-width:100%}
  .ra-summe{font-size:clamp(2rem,1.4rem + 3vw,2.5rem); margin-bottom:16px; overflow-wrap:anywhere}
  .ra-zeilen{gap:8px 12px}
  .ra-stufe{margin-bottom:8px}
  /* Tafeln: jede Zeile ein Block, die Kennzeichnung klein unter dem Betrag */
  .tabelle-w{overflow:visible}
  .tab{min-width:0}
  .tab thead{position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%)}
  .tab,.tab tbody{display:block}
  .tab tr{display:grid; grid-template-columns:minmax(0,1fr) auto; gap:0 16px; padding:12px 0; border-bottom:1px solid var(--linie)}
  .tab td{border:0; padding:0}
  .tab td:nth-child(2){text-align:right; max-width:60vw}
  .tab-werte tr{grid-template-columns:minmax(0,1fr)}
  .tab-werte td:nth-child(2){text-align:left; max-width:none; margin-top:4px}
  .tab td:nth-child(3){grid-column:1/-1; font-size:.8125rem; color:var(--text-dim); margin-top:4px}
  /* Fuß: zwei Spalten, Zeilen 44 px */
  .fuss-spalten{grid-template-columns:repeat(2,minmax(0,1fr)); gap:24px 16px}
  .fuss-spalten a{white-space:normal}
}
@media (max-width:359px){
  :root{--pad:12px}
  .kopf-in{gap:8px}
  .kopf-akt{gap:0}
  .wortmarke{gap:8px}
  .wortmarke .bildmarke{width:24px; height:24px}
  .kopf .wortmarke .wm{height:11px}
  .btn-kopf{padding:0 8px; font-size:.8125rem}
  .ringfeld{grid-template-columns:minmax(0,1fr) var(--ziel) 76px var(--ziel)}
  .rr-scheibe{width:76px}
  .rechner-aus,.individual-band,.vorschau-band,.vorschau-karte,.tf-sp{padding-inline:14px}
}
"""

# ════════════════════════════════════════════════════════════════════════════
# V4-TOKENS — dieselben Werte wie die Anwendung
#
# Quelle: src/v4/tokens.js (V4_FARBEN, V4_GLAS, V4_VERLAUF, V4_SCHATTEN) nach
# design/v4-glass/DESIGNSYSTEM.md. Hier steht nur die Teilmenge, die die
# Website braucht, mit denselben Schlüsseln. pruefungen/website-quelle.test.js
# vergleicht jeden Wert mit der Anwendung: Ändert sich dort ein Ton, wird die
# Prüfung rot, bis er hier nachgezogen ist.
# ════════════════════════════════════════════════════════════════════════════
V4_FARBEN = {
    "hell": {
        "bg": "#f0ece5", "flaeche": "#fffbf5", "flaecheStill": "#f5f1e9", "text": "#302721",
        "dim": "#625950", "aus": "#63574e", "akzentAufDunkel": "#ffcdab", "line": "#d7cdc0",
        "lineSoft": "#e3dbd0", "lineStark": "#a38976", "steuer": "#886f5c", "accent": "#8f412b",
        "accentHi": "#823b2a", "accentDeep": "#5c2a1d", "accentLight": "#f7dece",
        "aufAkzent": "#fffcf8", "warn": "#69580d", "warnLight": "#fff1cd", "focus": "#006d91",
        "sidebar": "#321c16", "sidebarTief": "#281711", "frueh": "#1f4e99", "spaet": "#854078",
        "nacht": "#6049a3",
    },
    "dunkel": {
        "bg": "#060b13", "flaeche": "#101b2c", "flaecheStill": "#18263c", "text": "#f7f9ff",
        "dim": "#c2cede", "aus": "#bfcdde", "akzentAufDunkel": "#ffda8b", "line": "#34455d",
        "lineSoft": "#24344a", "lineStark": "#5b7598", "steuer": "#94a8c5", "accent": "#ffd88c",
        "accentHi": "#ffe4b4", "accentDeep": "#ffb56a", "accentLight": "#33241a",
        "aufAkzent": "#101520", "warn": "#ecee55", "warnLight": "#3b3611", "focus": "#75caf2",
        "sidebar": "#111e2f", "sidebarTief": "#080c13", "frueh": "#b1cdf7", "spaet": "#f6badc",
        "nacht": "#cec5f8",
    },
}
V4_GLAS = {"hell": "rgba(255,251,245,.78)", "dunkel": "rgba(16,27,44,.78)"}
V4_VERLAUF = {
    "hell": {"a": "rgba(255,181,125,.18)", "b": "rgba(215,155,130,.08)", "c": "rgba(120,169,231,.12)"},
    "dunkel": {"a": "rgba(116,172,255,.12)", "b": "rgba(255,161,66,.08)", "c": "rgba(48,86,138,.20)"},
}
V4_SCHATTEN_KARTE = {
    "hell": "0 1px 2px rgba(60,28,12,.05), 0 8px 22px rgba(60,28,12,.07)",
    "dunkel": "0 0 0 1px rgba(255,255,255,.05)",
}

# Schichtarten in den Grafiken (Website-eigene Zuordnung aus den V4-Tönen):
# Helligkeit fällt zur Nacht hin; „frei“ tritt als Umriss zurück. Die Grafiken
# tragen zusätzlich Beschriftungen, die Farbe allein unterscheidet nichts.
# V4-Tokens Version 3 (Designreferenz 2026-12-03): Früh/Spät/Nacht in den Schichttönen der Referenz (--f/--s/--n),
# wie im Monatsplan der Anwendung; vorher drei Türkis-/Grautöne. Nicht-textlich (Punkte, Balken, Ring): >= 3:1 auf
# Kachel und Grund in beiden Erscheinungsbildern (website-quelle.test.js).
SCHICHT_TOENE = {
    "hell": {"fruh": "frueh", "spat": "spaet", "nachtm": "nacht", "frei": "lineStark"},
    "dunkel": {"fruh": "frueh", "spat": "spaet", "nachtm": "nacht", "frei": "lineStark"},
}


# ═════════════════════════════════════════════════════════════════════════
# CRYSTAL 1.5 — die EINE Quelle aller Farben der Website (Crystal Light, Midnight Amber)
#
# Die Farb-, Signal-, Fokus- und Schichtwerte folgen src/v4/tokens.js der Anwendung (V4_FARBEN, V4_CRYSTAL; gebunden in
# pruefungen/website-crystal.test.js); nur Himmel, Bild, Knopfschatten, Haarlinie, Randtöne und die Markenkante sind Website-eigen.
# Alle Regeln der Gestaltung verwenden nur Variablen; die Rohwerte stehen genau einmal im Token-Block :root. Wer die Palette
# ändert, ändert nur diese Tabelle. Abgleich Website/App: web-app-palette-abgleich.md (lokal, vertraulich).
# ═════════════════════════════════════════════════════════════════════════
CRYSTAL = {
    # Crystal Light: Werte aus src/v4/tokens.js (V4_FARBEN.hell, V4_CRYSTAL.hell; Light bg #f0ece5, Primär #8f412b, Signal, Fokus, Schicht).
    # Hintergrund (himmel, bild) und knopf-schatten sind Website-eigen.
    "hell": {
        "grund": "#f0ece5", "flaeche": "#fffbf5", "still": "#f5f1e9", "feld": "#fffbf5",
        "text": "#302721", "text-dim": "#625950", "text-schwach": "#63574e",
        "linie": "#886f5c", "linie-weich": "#d7cdc0", "linie-stark": "#886f5c", "steuer": "#886f5c",
        "akzent": "#8f412b", "akzent-hell": "#823b2a", "akzent-tief": "#5c2a1d",
        "akzent-flaeche": "#f7dece", "auf-akzent": "#fffcf8",
        "warn": "#69580d", "warn-flaeche": "#fff1cd", "fokus": "#006d91", "fokus-innen": "#fffbf5",
        "ok": "#2a644a", "ok-flaeche": "#e6f2e8", "kritisch": "#a6204b", "kritisch-flaeche": "#ffeaec",
        "fruh": "#1f4e99", "spat": "#854078", "nachtm": "#6049a3", "frei": "#63574e",
        "fruh-flaeche": "#dfeafb", "fruh-text": "#1f4e99", "spat-flaeche": "#f7e3f0", "spat-text": "#854078",
        "nacht-flaeche": "#e8e2fa", "nacht-text": "#6049a3",
        "glas": "linear-gradient(134deg,#ffffff5c 0%,#fffdf875 50%,#fffaf5a6 100%)",
        "glas-karte": "radial-gradient(ellipse 42% 60% at 18% 0%,#fffcfbaa,transparent),linear-gradient(134deg,#ffffff6b 0%,#fffdf885 46%,#fffaf5a8 80%,#ffffffc7 100%)",
        "glas-stark": "radial-gradient(ellipse 42% 60% at 18% 0%,#fffcfbaa,transparent),linear-gradient(134deg,#ffffff8f 0%,#fffdf8b3 46%,#fffaf5cf 80%,#ffffffe6 100%)",
        "kante": "#fffdf5b3", "kante-innen": "inset 0 1px 0 #ffffffd4,inset 1px 0 0 #ffffff85,inset 1px 1px 2px -1px #9ec2ff3d,inset -1px -1px 2px -1px #ffb48730,inset 0 -6px 14px -10px #ffa87424",
        "haarlinie": "#572a122e", "tiefe": "0 2px 2px #59280810,0 14px 18px #50261124,0 28px 44px -18px #50261114",
        "rand-1": "#ffffffc9", "rand-2": "#ffffff00", "rand-3": "#ffc9a44d", "rand-4": "#ffffff8c",
        "glanz-a": "#8fc2ff48", "glanz-c": "#ffa66a4d",
        "knopf": "linear-gradient(154deg,#ab471f,#822f0f 61%,#60230f)", "knopf-text": "#fffaf6",
        "knopf-schatten": "inset 0 1px 1px #ffffff55,0 5px 14px #95462038",
        "himmel": "linear-gradient(168deg,#dfe4ee 0%,#f3e8e1 36%,#f8ece4 68%,#f0ece5 100%)",
        "bild": "radial-gradient(ellipse 38% 46% at 24% 18%,#fff9efd9,transparent 70%),radial-gradient(ellipse 46% 52% at 80% 24%,#ffaa7666,transparent 68%),radial-gradient(ellipse 52% 48% at 94% 66%,#ee956452,transparent 70%),radial-gradient(ellipse 36% 44% at 8% 72%,#c9daf266,transparent 72%),radial-gradient(ellipse 110% 56% at 18% 108%,#fbe0cf75,transparent 72%),radial-gradient(ellipse 88% 58% at 96% 98%,#f5cfb652,transparent 70%),linear-gradient(132deg,#dfe4ee 0%,#f8ece4 52%,#f9e6d6 100%)",
        "web-glas-karte": "linear-gradient(136deg,#fffefa69 0%,#fff9f047 48%,#ffefe366 100%)",
        "web-glas-stark": "linear-gradient(138deg,#fffefb99 0%,#fffaf275 48%,#fff1e594 100%)",
        "web-glas-kopf": "linear-gradient(180deg,#fff9f0b8,#fffcf459)",
        "web-kante": "#fffffff2",
        "web-kante-innen": "inset 0 1px 2px #ffffffd9,inset 1px 0 1px #ffffff8c,inset 0 -1px 2px #a460361f",
        "web-tiefe": "0 2px 6px #58280814,0 14px 34px -10px #60311a26",
        "web-feld": "#fffbf5c9",
        "web-scrim": "linear-gradient(90deg,#f0ece57a 0%,#f0ece54d 42%,#f0ece51f 74%,#f0ece500 100%)",
        "web-scrim-mobil": "#f0ece57a",
        "web-scrim-unter": "#f0ece57a",
        "web-hinweis": "#fff4d98c",
        "web-hinweis-rand": "#9a73222b",
        "web-glanz-licht": "#ffffff59",
        "web-glanz-warm": "#ffb4822e",
        "marke-kante": "transparent",
    },
    # Midnight Amber: Werte aus src/v4/tokens.js (V4_FARBEN.dunkel, V4_CRYSTAL.dunkel), Amber nur Marke und Interaktion.
    "dunkel": {
        "grund": "#060b13", "flaeche": "#101b2c", "still": "#18263c", "feld": "#101b2c",
        "text": "#f7f9ff", "text-dim": "#c2cede", "text-schwach": "#bfcdde",
        "linie": "#94a8c5", "linie-weich": "#34455d", "linie-stark": "#94a8c5", "steuer": "#94a8c5",
        "akzent": "#ffd88c", "akzent-hell": "#ffe4b4", "akzent-tief": "#ffb56a",
        "akzent-flaeche": "#33241a", "auf-akzent": "#101520",
        "warn": "#ecee55", "warn-flaeche": "#3b3611", "fokus": "#75caf2", "fokus-innen": "#060b13",
        "ok": "#9df6c3", "ok-flaeche": "#082419", "kritisch": "#ffbab8", "kritisch-flaeche": "#521f29",
        "fruh": "#b1cdf7", "spat": "#f6badc", "nachtm": "#cec5f8", "frei": "#bfcdde",
        "fruh-flaeche": "#16243a", "fruh-text": "#b1cdf7", "spat-flaeche": "#3a1b31", "spat-text": "#f6badc",
        "nacht-flaeche": "#231e3c", "nacht-text": "#cec5f8",
        "glas": "linear-gradient(142deg,#1424388a,#080f1c73 48%,#112036cf)",
        "glas-karte": "radial-gradient(ellipse 54% 46% at 1% 0%,#9ccdff1c,transparent),linear-gradient(142deg,#14243885,#080f1cbf 46%,#112036e0)",
        "glas-stark": "linear-gradient(142deg,#14243899,#080f1cd6 46%,#112036ed)",
        "kante": "#d5e6ff24", "kante-innen": "inset 0 1px 0 #dcebff54,inset 1px 0 0 #cde7ff29,inset 1px 1px 2px -1px #8fb8ff2e,inset -1px -1px 2px -1px #ffb86729,inset 0 -8px 16px -12px #ffb8671c",
        "haarlinie": "#d5e6ff47", "tiefe": "0 2px 6px #0106133d,0 12px 26px -8px #00081747,0 24px 48px -16px #00040d5c",
        "rand-1": "#e4f0ff59", "rand-2": "#cde7ff00", "rand-3": "#ffb8674f", "rand-4": "#cde7ff38",
        "glanz-a": "#cde7ff26", "glanz-c": "#ff974b3a",
        "knopf": "radial-gradient(ellipse 44% 55% at 9% 123%,#ffb8675c,transparent),linear-gradient(158deg,#544039,#253044 38%,#0b111d 72%,#35445c)",
        "knopf-text": "#fffaf1", "knopf-schatten": "inset 1px 1.5px 2px #dceaff95,inset -1px -1px 2px #ffcd937d,0 3px 9px #00072059",
        "himmel": "linear-gradient(180deg,#050910 0%,#0b1526 58%,#060b13 100%)",
        "bild": "radial-gradient(ellipse 46% 38% at 56% 6%,#274464c2,transparent 72%),radial-gradient(ellipse 56% 34% at 88% 62%,#213d5fb8,transparent 72%),radial-gradient(ellipse 48% 28% at 22% 46%,#1c35538c,transparent 72%),radial-gradient(ellipse 46% 36% at 10% 96%,#9b5429a0,transparent 72%),radial-gradient(ellipse 26% 16% at 42% 14%,#6946334a,transparent 72%),linear-gradient(155deg,#07101f 0%,#050910 56%,#0b1423 100%)",
        "web-glas-karte": "linear-gradient(142deg,#1d304754 0%,#0c142282 52%,#1c2e4666 100%)",
        "web-glas-stark": "linear-gradient(142deg,#1d304775 0%,#0c1422a8 52%,#18293f94 100%)",
        "web-glas-kopf": "linear-gradient(180deg,#101824bd,#0c142266)",
        "web-kante": "#d5e6ff42",
        "web-kante-innen": "inset 1px 1px 1.5px #cde7ff4d,inset -1px -1px 1px #b6d2fb26,inset 0 -8px 18px -12px #ff9b4b24",
        "web-tiefe": "0 3px 6px #01061342,0 16px 38px -12px #00081766",
        "web-feld": "#1420328a",
        "web-scrim": "linear-gradient(90deg,#060b136b 0%,#060b1340 42%,#060b131a 74%,#060b1300 100%)",
        "web-scrim-mobil": "#060b134d",
        "web-scrim-unter": "#060b1359",
        "web-hinweis": "#2f261280",
        "web-hinweis-rand": "#ffd88c2e",
        "web-glanz-licht": "#cde7ff1f",
        "web-glanz-warm": "#ff974b24",
        "marke-kante": "#adbed4",
    },
}


def _token_werte(thema):
    """Die Rohwerte der Website-Variablen für ein Erscheinungsbild (Liste aus Name und Wert)."""
    werte = list(CRYSTAL[thema].items())
    # Wortmarke: dunkle Schrift auf hellen Flächen, helle Schrift auf dunklen
    werte += [("wm-dunkel", "block" if thema == "hell" else "none"),
              ("wm-hell", "none" if thema == "hell" else "block")]
    return werte


# Präfixe der Rohwerte im Token-Block :root (h = hell, d = dunkel).
_ROH = (("h", dict(thema="hell")), ("d", dict(thema="dunkel")))


def token_roh(einzug="  "):
    """Alle Rohwerte genau einmal, im Token-Block :root. Die Erscheinungsbilder verweisen nur darauf."""
    z = []
    for p, kw in _ROH:
        z += [f"{einzug}--{p}-{k}:{w};" for k, w in _token_werte(**kw)]
    return "\n".join(z)


_NUR_ROH_TOKENS = frozenset({
    "feld", "linie-weich", "glas", "glas-karte", "glas-stark",
    "kante-innen", "tiefe", "glanz-a", "glanz-c", "marke-kante",
})


def token_css(praefix, thema="hell", einzug="  "):
    """Die Website-Variablen eines Erscheinungsbilds als Verweise auf die Rohwerte (`praefix` h oder d)."""
    kw = dict(_ROH)[praefix]
    return "\n".join(f"{einzug}--{k}:var(--{praefix}-{k});" for k, _ in _token_werte(**kw) if k not in _NUR_ROH_TOKENS)


def css_bauen():
    """Das Stylesheet mit eingesetzten Tokens."""
    css = (CSS.replace("__TOKENS_ROH__", token_roh())
              .replace("__TOKENS_HELL__", token_css("h"))
              .replace("__TOKENS_DUNKEL__", token_css("d", einzug="    ")))
    # Crystal 1.5: Die früheren dunklen Bänder tragen die Fläche der Seite (Klasse .dunkel bleibt als Auszeichnung).
    css += "\n" + open(os.path.join(QUELLE, "quelle", "crystal.css"), encoding="utf-8").read()
    css = kontakt_css(css)
    # Kommentare sind Quelltext-Dokumentation; die Auslieferung bleibt klein (Grenze website-leistung).
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    css = re.sub(r"\n{2,}", "\n", css)
    css = re.sub(r"\n[ \t]+", "\n", css)
    return "\n".join(l if (":focus-visible" in l or "animation:none!important" in l) else re.sub(r"; ", ";", l) for l in css.split("\n"))


JS = """/* CENTRIC — Website. Ohne Abhängigkeiten, ohne Tracking. */
(function () {
  "use strict";

  /* ── Navigation auf schmalen Bildschirmen ── */
  var burger = document.getElementById("burger");
  var nav = document.getElementById("nav");
  if (burger && nav) {
    var menue = function (offen) {
      nav.classList.toggle("offen", offen);
      burger.setAttribute("aria-expanded", String(offen));
      burger.setAttribute("aria-label", offen ? "Navigation schließen" : "Navigation öffnen");
    };
    burger.addEventListener("click", function () {
      menue(!nav.classList.contains("offen"));
    });
    /* Escape schließt das offene Menü; der Fokus kehrt zum Knopf zurück. */
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape" || !nav.classList.contains("offen")) return;
      menue(false);
      burger.focus();
    });
  }

__DEMO_JS__
  /* ── Ringregler ──
     Derselbe Aufbau wie das Bauteil für die Anwendung: der Ring ist unten
     offen, damit das Kleinste und das Größte nicht aneinanderstoßen; jede
     Raste ist einzeln antippbar; hell wird allein, was belegt ist; und ein
     Zug über mehr als die halbe Skala gilt als Überfahren des Anschlags,
     damit ein Daumen, der unten vorbeiwischt, nicht dreißig Standorte auf
     einen fallen lässt. */
  var LUECKE = 60, BOGEN = 300;

  function ringPunkt(r, grad) {
    var b = grad * Math.PI / 180;
    return [100 + r * Math.sin(b), 100 - r * Math.cos(b)];
  }
  function ringBogen(r, von, bis) {
    var a = ringPunkt(r, von), b = ringPunkt(r, bis);
    return "M " + a[0].toFixed(2) + " " + a[1].toFixed(2) + " A " + r + " " + r +
      " 0 " + (bis - von > 180 ? 1 : 0) + " 1 " + b[0].toFixed(2) + " " + b[1].toFixed(2);
  }
  function klemme(x, a, b) { return Math.min(b, Math.max(a, x)); }

  function ringregler(el, beiAenderung) {
    var min = Number(el.dataset.min), max = Number(el.dataset.max);
    var schritt = Number(el.dataset.schritt) || 1;
    var einheit = el.dataset.einheit || "";
    var einzahl = el.dataset.einzahl || "";
    var stufen = Math.max(1, Math.floor((max - min) / schritt) + 1);
    var index = klemme(Math.round((Number(el.dataset.wert) - min) / schritt), 0, stufen - 1);
    var letzter = index, gefasst = false, aktiv = false;

    var NS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 200 200");
    svg.setAttribute("class", "ring-svg-regler");
    var spur = document.createElementNS(NS, "path");
    spur.setAttribute("d", ringBogen(78, -BOGEN / 2, BOGEN / 2));
    spur.setAttribute("class", "rr-spur");
    svg.appendChild(spur);

    /* Strichstärke und Segmentlänge folgen der Teilung. Die runden Enden
       tragen je die halbe Strichstärke über den Bogen hinaus — wer das
       nicht abzieht, bekommt bei dreißig Rasten einen durchgehenden
       Klumpen statt einzelner Marken. */
    var teilung = 2 * Math.PI * 78 * (BOGEN / 360) / stufen;
    var gesamt = teilung * 0.62;
    var dicke = klemme(gesamt, 4.5, 14);
    var halb = Math.max(0.3, (gesamt - dicke) / 2 / 78 * 180 / Math.PI);
    var teile = [];
    for (var i = 0; i < stufen; i++) {
      var w = stufen > 1 ? -BOGEN / 2 + BOGEN * i / (stufen - 1) : 0;
      var pfad = document.createElementNS(NS, "path");
      pfad.setAttribute("d", ringBogen(78, w - halb, w + halb));
      pfad.setAttribute("class", "rr-stufe");
      svg.appendChild(pfad);
      teile.push(pfad);
    }
    var zahl = document.createElementNS(NS, "text");
    zahl.setAttribute("x", "100"); zahl.setAttribute("y", "106");
    zahl.setAttribute("text-anchor", "middle"); zahl.setAttribute("class", "rr-zahl");
    svg.appendChild(zahl);
    var eh = null;
    if (einheit) {
      eh = document.createElementNS(NS, "text");
      eh.setAttribute("x", "100"); eh.setAttribute("y", "128");
      eh.setAttribute("text-anchor", "middle"); eh.setAttribute("class", "rr-einheit");
      eh.textContent = einheit;
      svg.appendChild(eh);
    }

    var scheibe = document.createElement("div");
    scheibe.className = "rr-scheibe";
    scheibe.tabIndex = 0;
    scheibe.setAttribute("role", "slider");
    scheibe.setAttribute("aria-valuemin", min);
    scheibe.setAttribute("aria-valuemax", max);
    if (el.dataset.lab) scheibe.setAttribute("aria-labelledby", el.dataset.lab);
    scheibe.appendChild(svg);

    var tasten = document.createElement("div");
    tasten.className = "rr-tasten";
    var weniger = document.createElement("button");
    var mehr = document.createElement("button");
    var spanne = document.createElement("span");
    spanne.textContent = min + " bis " + max;
    /* Knopfname mit Feld (WCAG 2.4.6): sonst hört ein Screenreader dreimal nur „Erhöhen“. */
    var labEl = el.dataset.lab ? document.getElementById(el.dataset.lab) : null;
    var feld = labEl ? labEl.textContent.trim() : "";
    [weniger, mehr].forEach(function (t, n) {
      t.type = "button"; t.textContent = n ? "+" :"\u2212";
      t.setAttribute("aria-label", (feld ? feld + ": " : "") + (n ? "erhöhen" : "verringern"));
    });
    tasten.appendChild(weniger); tasten.appendChild(spanne); tasten.appendChild(mehr);

    el.appendChild(scheibe); el.appendChild(tasten);

    function wert() { return min + index * schritt; }
    function zeichne() {
      for (var i = 0; i < stufen; i++) {
        var belegt = i <= index, griff = i === index;
        teile[i].setAttribute("class",
          "rr-stufe" + (belegt ? " -belegt" : "") + (griff ? " -griff" : ""));
        teile[i].style.strokeWidth =
          belegt ? (griff ? dicke + 4 : dicke) + "px" : "2.2px";
      }
      svg.classList.toggle("-aktiv", aktiv);
      var eTxt = wert() === 1 && einzahl ? einzahl : einheit;
      if (eh) eh.textContent = eTxt;
      zahl.textContent = wert().toLocaleString("de-DE");
      scheibe.setAttribute("aria-valuenow", wert());
      scheibe.setAttribute("aria-valuetext", wert() + (eTxt ? " " + eTxt : ""));
      if (eTxt) scheibe.setAttribute("data-einheit", eTxt);
      else scheibe.removeAttribute("data-einheit");
      weniger.disabled = index <= 0; mehr.disabled = index >= stufen - 1;
    }
    function setze(i) {
      i = klemme(i, 0, stufen - 1);
      if (i === index) return;
      index = i; zeichne(); if (beiAenderung) beiAenderung(wert());
    }
    function ausZeiger(ev) {
      var k = svg.getBoundingClientRect();
      var a = Math.atan2(ev.clientX - (k.left + k.width / 2),
                         -(ev.clientY - (k.top + k.height / 2))) * 180 / Math.PI;
      a = klemme(a, -BOGEN / 2, BOGEN / 2);
      return stufen > 1 ? Math.round((a + BOGEN / 2) / BOGEN * (stufen - 1)) : 0;
    }

    scheibe.addEventListener("pointerdown", function (ev) {
      ev.preventDefault(); gefasst = true; aktiv = true;
      scheibe.setPointerCapture(ev.pointerId);
      letzter = ausZeiger(ev); setze(letzter); zeichne();
    });
    scheibe.addEventListener("pointermove", function (ev) {
      if (!gefasst) return;
      var i = ausZeiger(ev);
      if (Math.abs(i - letzter) > Math.max(2, stufen / 2)) {
        i = letzter < stufen / 2 ? 0 : stufen - 1;
      }
      letzter = i; setze(i);
    });
    ["pointerup", "pointercancel"].forEach(function (n) {
      scheibe.addEventListener(n, function () { gefasst = false; });
    });
    scheibe.addEventListener("focus", function () { aktiv = true; zeichne(); });
    scheibe.addEventListener("blur", function () { aktiv = false; gefasst = false; zeichne(); });
    scheibe.addEventListener("keydown", function (ev) {
      var d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[ev.key];
      if (d !== undefined) { ev.preventDefault(); setze(index + d); return; }
      if (ev.key === "PageUp") { ev.preventDefault(); setze(index + 5); return; }
      if (ev.key === "PageDown") { ev.preventDefault(); setze(index - 5); return; }
      if (ev.key === "Home") { ev.preventDefault(); setze(0); return; }
      if (ev.key === "End") { ev.preventDefault(); setze(stufen - 1); }
    });
    weniger.addEventListener("click", function () { setze(index - 1); });
    mehr.addEventListener("click", function () { setze(index + 1); });

    zeichne();
    return {
      wert: wert,
      setze: function (v) { var ni = klemme(Math.round((v - min) / schritt), 0, stufen - 1); if (ni !== index) { index = ni; zeichne(); } }
    };
  }

  /* ── Preisrechner ── (BE-02 / PREISARCHITEKTUR 2027, 2026-12-24) */
  var STUFEN = __STUFEN__;
  var BAENDER = __BAENDER__;
  var ZUSATZ_PLANER = __ZUSATZ_PLANER__;
  var ZUSATZ_STANDORT = __ZUSATZ_STANDORT__;
  var ZUSATZ_BL = __ZUSATZ_BL__;
  var INKL_ANRECHNUNG = __INKL_ANRECHNUNG__;
  var INDIVIDUAL_AB = __INDIVIDUAL_AB__;
  var JAHRES_RABATT = __JAHRES_RABATT__;
  var KONTAKT_AB_PLANER = __KONTAKT_AB_PLANER__;
  var KONTAKT_AB_STANDORTE = __KONTAKT_AB_STANDORTE__;
  var KONTAKT_AB_MA = __KONTAKT_AB_MA__;

  function standortZuschlag(personen) {
    if (!BAENDER.length) return 0;
    for (var i = 0; i < BAENDER.length; i++)
      if (BAENDER[i].bis === null || personen <= BAENDER[i].bis) return BAENDER[i].zuschlag;
    return BAENDER[BAENDER.length - 1].zuschlag;
  }
  function cent(n) { var v = Number(n) || 0; var r = Math.round(Number((Math.abs(v) * 100).toPrecision(12))); return r === 0 ? 0 : (v < 0 ? -r : r); }
  function eur(n) {
    return (cent(n) / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function paketkosten(gewaehlt, frei, inklusivPakete) {
    var eindeutig = [], gesehen = {};
    for (var u = 0; u < gewaehlt.length; u++) {
      if (!gewaehlt[u] || gesehen[gewaehlt[u].id]) continue;
      gesehen[gewaehlt[u].id] = true;
      eindeutig.push(gewaehlt[u]);
    }
    var hatKlinik = eindeutig.some(function (x) { return x.id === "klinik" || x.id === "krankenhaus"; });
    var zaehlend = [], enthalten = [];
    for (var i = 0; i < eindeutig.length; i++) {
      if (hatKlinik && (eindeutig[i].id === "pflege" || eindeutig[i].id === "pflegeeinrichtungen")) enthalten.push(eindeutig[i]);
      else zaehlend.push(eindeutig[i]);
    }
    var maxAnr = INKL_ANRECHNUNG > 0 ? INKL_ANRECHNUNG : Infinity;
    var sortiert = zaehlend.slice().sort(function (a, b) {
      return (Math.min(b.preis, maxAnr) - Math.min(a.preis, maxAnr)) || (b.preis - a.preis) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    var inklListe = Array.isArray(inklusivPakete) ? inklusivPakete : (inklusivPakete ? [inklusivPakete] : []);
    var wunsch = [];
    for (var w = 0; w < inklListe.length; w++) {
      if (sortiert.some(function (x) { return x.id === inklListe[w]; }) && wunsch.indexOf(inklListe[w]) < 0) wunsch.push(inklListe[w]);
    }
    var reihe = wunsch.length
      ? wunsch.map(function (id) { return sortiert.filter(function (x) { return x.id === id; })[0]; }).concat(sortiert.filter(function (x) { return wunsch.indexOf(x.id) < 0; }))
      : sortiert;
    var freiSet = {}, freiListe = reihe.slice(0, Math.max(0, frei));
    for (var f = 0; f < freiListe.length; f++) freiSet[freiListe[f].id] = true;
    var offen = [], angerechnet = [], summeCent = 0;
    for (var j = 0; j < sortiert.length; j++) {
      var p = sortiert[j];
      if (freiSet[p.id]) {
        var anr = Math.min(p.preis, maxAnr);
        var restCent = Math.max(0, cent(p.preis) - cent(anr));
        if (restCent > 0) {
          angerechnet.push({ id: p.id, name: p.name, preis: p.preis, anrechnung: anr, rest: restCent / 100 });
          summeCent += restCent;
        }
      } else {
        offen.push(p);
        summeCent += cent(p.preis);
      }
    }
    return { frei: freiListe, angerechnet: angerechnet, zahlend: offen, enthalten: enthalten, summe: summeCent / 100 };
  }
  function preisFuer(stufe, planer, standorte, pakete, inklusivPakete, betriebsleiter, extras) {
    extras = extras || {};
    var anzahlSt = standorte.length;
    var gesamtMA = 0;
    for (var m = 0; m < anzahlSt; m++) gesamtMA += standorte[m];
    var bl = Math.max(0, Math.round(Number(betriebsleiter) || 0));
    var blInkl = Math.max(0, Math.round(Number(stufe.blInkl) || 0));
    var zusatzBL = Math.max(0, bl - blInkl);
    var zusatzPlaner = Math.max(0, Math.round(Number(planer) || 0) - stufe.planerInkl);
    var zusatzSt = Math.max(0, anzahlSt - stufe.standorteInkl);
    var summePlanerCent = zusatzPlaner * cent(ZUSATZ_PLANER);
    var summeBlCent = zusatzBL * cent(ZUSATZ_BL);
    var posten = [];
    var summeStandorteCent = 0;
    if (BAENDER.length) {
      var sortiert = standorte.slice().sort(function (a, b) { return b - a; });
      posten = sortiert.slice(stufe.standorteInkl).map(function (n) { return { personen: n, zuschlag: standortZuschlag(n) }; });
      for (var i = 0; i < posten.length; i++) summeStandorteCent += cent(posten[i].zuschlag);
    } else if (zusatzSt > 0 && ZUSATZ_STANDORT !== null) {
      summeStandorteCent = zusatzSt * cent(ZUSATZ_STANDORT);
      for (var s = 0; s < zusatzSt; s++) posten.push({ personen: null, zuschlag: ZUSATZ_STANDORT });
    }
    var pk = paketkosten(pakete, stufe.paketeFrei, inklusivPakete);
    var addonCent = cent(extras.addonPreis || 0);
    var intelCent = cent(extras.intelPreis || 0);
    var supportCent = cent(extras.supportPreis || 0);
    var einrCent = cent(extras.einrichtungPreis || 0);
    var rabattBasisCent = cent(stufe.grund) + summePlanerCent + summeBlCent + summeStandorteCent + cent(pk.summe) + addonCent + supportCent;
    var monatOhneEinrCent = rabattBasisCent + intelCent;
    var jahrAktiv = extras.zahlweise === "jahr";
    var rabattCent = jahrAktiv ? Math.round(rabattBasisCent * JAHRES_RABATT / 100) : 0;
    var rabattJahrCent = jahrAktiv ? Math.round(rabattBasisCent * 12 * JAHRES_RABATT / 100) : 0;
    var monatEffCent = Math.max(0, monatOhneEinrCent - rabattCent);
    var jahresGesamtCent = Math.max(0, monatOhneEinrCent * 12 - rabattJahrCent);
    var ueberMA = KONTAKT_AB_MA !== null && gesamtMA >= KONTAKT_AB_MA;
    var ueberPlaner = KONTAKT_AB_PLANER !== null && (Math.round(Number(planer) || 0) + zusatzBL) >= KONTAKT_AB_PLANER;
    var ueberSt = KONTAKT_AB_STANDORTE !== null && anzahlSt >= KONTAKT_AB_STANDORTE;
    var freiMA = stufe.maxMA !== null ? Math.max(0, stufe.maxMA - gesamtMA) : null;
    var wachstum = stufe.maxMA !== null && gesamtMA > stufe.maxMA && stufe.wachstumMax !== null && gesamtMA <= stufe.wachstumMax && !ueberMA;
    var klaerung = stufe.wachstumMax !== null && gesamtMA > stufe.wachstumMax && !ueberMA;
    return {
      stufe: stufe, zusatzPlaner: zusatzPlaner, summePlaner: summePlanerCent / 100,
      zusatzBL: zusatzBL, summeBL: summeBlCent / 100, zusatzStandorte: zusatzSt,
      posten: posten, summeStandorte: summeStandorteCent / 100, pakete: pk,
      addon: addonCent / 100, intel: intelCent / 100, support: supportCent / 100, einrichtung: einrCent / 100,
      rabatt: rabattCent / 100, rabattJahr: rabattJahrCent / 100,
      gesamt: monatEffCent / 100, jahresGesamt: jahresGesamtCent / 100,
      gesamtMA: gesamtMA, freiMA: freiMA, wachstum: wachstum, klaerung: klaerung,
      kontakt: ueberMA || ueberPlaner || ueberSt
    };
  }
  function passendeStufe(planer, standorte) {
    var liste = Array.isArray(standorte) ? standorte : [];
    var gesamtMA = 0;
    for (var m = 0; m < liste.length; m++) gesamtMA += liste[m];
    if (KONTAKT_AB_MA !== null && gesamtMA >= KONTAKT_AB_MA) return STUFEN[STUFEN.length - 1];
    for (var j = 0; j < STUFEN.length; j++) {
      var s = STUFEN[j];
      if (s.maxMA !== null && gesamtMA <= s.maxMA) return s;
    }
    return STUFEN[STUFEN.length - 1];
  }

  var form = document.getElementById("preisrechner");
  if (form) {
    var elSumme = document.getElementById("summe");
    var elZeilen = document.getElementById("zeilen");
    var elKopf = document.getElementById("jekopf");
    var elStufe = document.getElementById("stufe");
    var elStufePraefix = document.getElementById("stufe-praefix");
    var maZahl = document.getElementById("rechner-ma-zahl");
    var blInput = document.getElementById("rechner-betriebsleiter");
    var selZahl = document.getElementById("rechner-zahlweise");
    var selIntel = document.getElementById("rechner-intel");
    var selSup = document.getElementById("rechner-support");
    var selEinr = document.getElementById("rechner-einrichtung");
    var inklWrap = document.getElementById("rechner-inklusiv");
    var inklGridEl = inklWrap ? inklWrap.querySelector(".checks") : null;
    var inklusivAuswahl = [], inklusivSignatur = "";
    var regler = {};
    form.querySelectorAll(".ring").forEach(function (el) {
      regler[el.id.replace("ring-", "")] = ringregler(el, function (val) {
        if (el.id === "ring-mitarbeiter" && maZahl) maZahl.value = String(val);
        rechne();
      });
    });
    if (maZahl) {
      maZahl.addEventListener("input", function () {
        var v = Math.max(1, Math.min(1000, Math.round(Number(maZahl.value) || 1)));
        if (regler.mitarbeiter && regler.mitarbeiter.setze) regler.mitarbeiter.setze(Math.min(600, v));
        rechne();
      });
    }
    var aktualisiereInklusivAuswahl = function (stufe, pakete) {
      if (!inklWrap || !inklGridEl) return [];
      var freiZahl = stufe && stufe.paketeFrei > 0 ? stufe.paketeFrei : 0;
      var hatKlinik = pakete.some(function (x) { return x.id === "klinik" || x.id === "krankenhaus"; });
      var eigen = pakete.filter(function (x) { return !(hatKlinik && (x.id === "pflege" || x.id === "pflegeeinrichtungen")); });
      var ids = eigen.map(function (x) { return x.id; });
      inklusivAuswahl = inklusivAuswahl.filter(function (id, i) { return id && ids.indexOf(id) >= 0 && inklusivAuswahl.indexOf(id) === i; }).slice(0, freiZahl);
      if (freiZahl <= 0 || !eigen.length) { inklWrap.hidden = true; return []; }
      inklWrap.hidden = false;
      var sig = freiZahl + "|" + hatKlinik + "|" + eigen.map(function (x) { return x.id + ":" + x.preis; }).join(",") + "|" + inklusivAuswahl.join(",");
      if (sig !== inklusivSignatur) {
        inklusivSignatur = sig;
        inklGridEl.innerHTML = "";
        for (var idx = 0; idx < freiZahl; idx++) {
          (function (si) {
            var fw = document.createElement("div"); fw.className = "feld";
            var lab = document.createElement("label"); lab.htmlFor = "rechner-inkl-" + si;
            lab.textContent = (si + 1) + ". Inklusivpaket";
            var sel = document.createElement("select"); sel.id = "rechner-inkl-" + si; sel.name = "inklusivPaket";
            var ao = document.createElement("option"); ao.value = ""; ao.textContent = "Automatisch (höchste Anrechnung)";
            sel.appendChild(ao);
            eigen.forEach(function (pk) {
              var o = document.createElement("option"); o.value = pk.id;
              o.textContent = pk.name + " (" + eur(pk.preis) + " \u20ac)";
              o.disabled = inklusivAuswahl.some(function (g, j) { return j !== si && g === pk.id; });
              sel.appendChild(o);
            });
            sel.value = inklusivAuswahl[si] || "";
            sel.addEventListener("change", function () {
              var nxt = [];
              inklGridEl.querySelectorAll("select[name=inklusivPaket]").forEach(function (s) { if (s.value && nxt.indexOf(s.value) < 0) nxt.push(s.value); });
              inklusivAuswahl = nxt;
              rechne();
            });
            fw.appendChild(lab); fw.appendChild(sel); inklGridEl.appendChild(fw);
          })(idx);
        }
      }
      return inklusivAuswahl.slice();
    };
    var rechne = function () {
      var ma = maZahl && maZahl.value !== "" ? Math.max(1, Math.round(Number(maZahl.value) || 1)) : (regler.mitarbeiter ? regler.mitarbeiter.wert() : 20);
      var n = regler.standorte ? regler.standorte.wert() : 1;
      var planer = regler.planer ? regler.planer.wert() : 2;
      var bl = blInput && blInput.value !== "" ? Math.max(0, Math.round(Number(blInput.value) || 0)) : 1;
      var standorte = [];
      for (var i = 0; i < n; i++) standorte.push(i === 0 ? ma : 0);
      var pakete = [];
      form.querySelectorAll("input[name=paket]:checked").forEach(function (c) {
        pakete.push({ id: c.value, preis: Number(c.dataset.preis), name: c.parentNode.querySelector("b").textContent.trim() });
      });
      var addonCent = 0, addonAb = false;
      form.querySelectorAll("input[name=addon]:checked").forEach(function (c) {
        addonCent += cent(c.dataset.preis || 0);
        if (c.dataset.ab) addonAb = true;
      });
      var stufe = passendeStufe(planer, standorte);
      var inkl = aktualisiereInklusivAuswahl(stufe, pakete);
      var intelOpt = selIntel && selIntel.selectedOptions ? selIntel.selectedOptions[0] : null;
      var supOpt = selSup && selSup.selectedOptions ? selSup.selectedOptions[0] : null;
      var einrOpt = selEinr && selEinr.selectedOptions ? selEinr.selectedOptions[0] : null;
      var r = preisFuer(stufe, planer, standorte, pakete, inkl, bl, {
        zahlweise: selZahl ? selZahl.value : "monat",
        addonPreis: addonCent / 100,
        intelPreis: intelOpt ? Number(intelOpt.dataset.preis || 0) : 0,
        supportPreis: supOpt ? Number(supOpt.dataset.preis || 0) : 0,
        einrichtungPreis: einrOpt ? Number(einrOpt.dataset.preis || 0) : 0,
      });
      if (elStufePraefix) elStufePraefix.textContent = r.kontakt ? "" : "Stufe ";
      if (elStufe) elStufe.textContent = r.kontakt ? "Individual" : stufe.name;
      elSumme.textContent = r.kontakt ? "ab " + eur(INDIVIDUAL_AB) + String.fromCharCode(160, 8364) : eur(r.gesamt);
      if (elSumme.parentNode) elSumme.parentNode.classList.toggle("ist-text", !!r.kontakt);
      if (r.kontakt) {
        elZeilen.innerHTML = "";
        elZeilen.hidden = true;
        elKopf.textContent = "Ab " + KONTAKT_AB_MA + " aktiven Mitarbeitenden" + (KONTAKT_AB_PLANER !== null ? " oder ab " + KONTAKT_AB_PLANER + " Planern" : "") + " gilt CENTRIC Individual (ab " + eur(INDIVIDUAL_AB) + " \u20ac netto/Mon., Preis auf Anfrage).";
        return;
      }
      elZeilen.hidden = false;
      var z = "<dt>Grundgeb\u00fchr " + stufe.name + "</dt><dd>" + eur(stufe.grund) + " \u20ac</dd>";
      if (r.zusatzStandorte > 0) z += "<dt>" + r.zusatzStandorte + " zus\u00e4tzl. Standort" + (r.zusatzStandorte === 1 ? "" : "e") + "</dt><dd>" + eur(r.summeStandorte) + " \u20ac</dd>";
      if (r.zusatzPlaner > 0) z += "<dt>" + r.zusatzPlaner + " zus\u00e4tzl. Planer</dt><dd>" + eur(r.summePlaner) + " \u20ac</dd>";
      if (r.zusatzBL > 0) z += "<dt>" + r.zusatzBL + " zus\u00e4tzl. Betriebsleiter</dt><dd>" + eur(r.summeBL) + " \u20ac</dd>";
      r.pakete.zahlend.forEach(function (p) { z += "<dt>Paket " + p.name + "</dt><dd>" + eur(p.preis) + " \u20ac</dd>"; });
      r.pakete.angerechnet.forEach(function (p) { z += "<dt>Paket " + p.name + " (abz. " + eur(p.anrechnung) + " \u20ac)</dt><dd>" + eur(p.rest) + " \u20ac</dd>"; });
      r.pakete.frei.forEach(function (p) { if (!r.pakete.angerechnet.some(function (a) { return a.id === p.id; })) z += "<dt>Paket " + p.name + " (inklusive)</dt><dd>" + eur(0) + " \u20ac</dd>"; });
      r.pakete.enthalten.forEach(function (p) { z += "<dt>Paket " + p.name + " (in Klinik enthalten)</dt><dd>" + eur(0) + " \u20ac</dd>"; });
      if (r.addon > 0) z += "<dt>Add-ons" + (addonAb ? " (ab)" : "") + "</dt><dd>" + eur(r.addon) + " \u20ac</dd>";
      if (r.intel > 0) z += "<dt>Intelligence" + (intelOpt && intelOpt.dataset.anfrage ? " (ab)" : "") + "</dt><dd>" + eur(r.intel) + " \u20ac</dd>";
      if (r.support > 0) z += "<dt>Support</dt><dd>" + eur(r.support) + " \u20ac</dd>";
      if (r.rabattJahr > 0) z += "<dt>Jahresrabatt " + JAHRES_RABATT + " % (12 Mon.)</dt><dd>\u2212" + eur(r.rabattJahr) + " \u20ac</dd>";
      if (selZahl && selZahl.value === "jahr") z += "<dt>Jahresbetrag (12 Mon.)</dt><dd>" + eur(r.jahresGesamt) + " \u20ac</dd>";
      if (r.einrichtung > 0) z += "<dt>Einrichtung (einmalig)</dt><dd>" + eur(r.einrichtung) + " \u20ac</dd>";
      elZeilen.innerHTML = z;
      var kap = r.freiMA !== null ? r.freiMA + " freie Mitarbeiterpl\u00e4tze im Tarif " + stufe.name + "." : "";
      if (r.wachstum) kap = "Wachstumsschutz aktiv (" + stufe.wachstumTage + " T., Toleranz bis " + stufe.wachstumMax + " MA).";
      if (r.klaerung) kap = "Oberhalb der Toleranz: Tarifkl\u00e4rung ohne automatische Umstellung.";
      elKopf.textContent = eur(r.gesamt / r.gesamtMA) + " \u20ac netto je aktivem Mitarbeitenden (" + r.gesamtMA + " gesamt, " + n + (n === 1 ? " Standort" : " Standorte") + "). " + kap;
    };
    form.addEventListener("input", rechne);
    form.addEventListener("change", rechne);
    form.addEventListener("submit", function (e) { e.preventDefault(); });
    rechne();
  }

  /* ── Kontaktformular: baut eine E-Mail, überträgt selbst nichts ── */
  var kform = document.getElementById("kform");
  if (kform) {
    /* Anliegen aus Hash (#av, #support, #demo) oder ?anliegen=angebot vorwählen (auch bei Wechsel auf derselben Seite). */
    var anliegenWaehlen = function () {
      var art = "";
      if (window.location.hash === "#av") art = "av";
      else if (window.location.hash === "#support") art = "support";
      else if (/[?&]anliegen=angebot(&|$)/.test(window.location.search)) art = "angebot";
      else if (window.location.hash === "#demo") art = "vorfuehrung";
      var wunsch = art && kform.querySelector('option[data-anliegen="' + art + '"]');
      if (wunsch) wunsch.selected = true;
    };
    anliegenWaehlen();
    window.addEventListener("hashchange", anliegenWaehlen);
    kform.addEventListener("submit", function (e) {
      e.preventDefault();
      var hinweis = document.getElementById("k-hinweis");
      var f = kform.elements;
      f.name.value = f.name.value.trim();
      if (!kform.checkValidity()) {
        kform.reportValidity();
        hinweis.textContent = "Bitte prüfen Sie die Pflichtfelder und Ihre Angaben.";
        return;
      }
      var zeilen = [
        "Anliegen: " + f.anliegen.value,
        "Name: " + f.name.value,
        "Betrieb: " + f.betrieb.value,
        "E-Mail: " + f.mail.value,
        "Telefon: " + (f.tel.value || "—"),
        "Branche: " + f.branche.value,
        "Standorte: " + f.standorte.value,
        "",
        f.text.value.replace(/\\r?\\n/g, "\\r\\n") || "—"
      ].join("\\r\\n");
      var url = "mailto:info@centric-dienstplanung.de" +
        "?subject=" + encodeURIComponent("CENTRIC — " + f.anliegen.value + " — " + (f.betrieb.value.trim() || f.name.value)) +
        "&body=" + encodeURIComponent(zeilen);
      window.location.href = url;
      hinweis.textContent = "Die Nachricht wurde an Ihr E-Mail-Programm übergeben. Bitte senden Sie sie dort ab. " +
        "Öffnet sich nichts, schreiben Sie an info@centric-dienstplanung.de.";
    });
  }
})();
"""


# ════════════════════════════════════════════════════════════════════════════
# SCHREIBEN
# ════════════════════════════════════════════════════════════════════════════

def js_daten():
    """Die Zahlen aus den Produktdaten in das Skript einsetzen.

    Nur, was der Rechner im Browser wirklich braucht — Namen, Kontingente
    und Beträge. Leistungstexte und Claims bleiben draußen; sie stehen im
    HTML und müssen nicht zweimal ausgeliefert werden.
    """
    zyklus = "[" + ",".join('"%s"' % x for x in CYCLE) + "]"
    js = JS.replace("__DEMO_JS__", open(os.path.join(QUELLE, "quelle", "demo.js"), encoding="utf-8").read())
    if not RECHNER_AN:
        # Ohne Freigabe kein Rechner und keine Beträge im Skript (Koordinator 03.12.2026).
        a = js.index("  /* \u2500\u2500 Preisrechner \u2500\u2500")
        b = js.index("  /* \u2500\u2500 Kontaktformular: baut eine E-Mail")
        return kontakt_js((js[:a] + js[b:]).replace("__ZYKLUS__", zyklus))
    stufen = "[" + ",".join(
        '{id:"%s",name:"%s",grund:%s,planerInkl:%d,standorteInkl:%d,paketeFrei:%d,maxMA:%s,wachstumMax:%s,wachstumTage:%s,blInkl:%d}'
        % (s["id"], s["name"], f'{s["grund"]:g}', s["planer_inkl"],
           s["standorte_inkl"], s["pakete_frei"],
           "null" if s.get("max_ma") is None else str(int(s["max_ma"])),
           "null" if s.get("wachstumsschutz_max") is None else str(int(s["wachstumsschutz_max"])),
           "null" if s.get("wachstumsschutz_tage") is None else str(int(s["wachstumsschutz_tage"])),
           int(s.get("bl_inkl") or 0))
        for s in STUFEN) + "]"
    baender = "[" + ",".join(
        '{bis:%s,zuschlag:%s}' % ("null" if bis is None else bis, f"{zu:g}")
        for bis, zu, _ in STANDORT_BAENDER) + "]"
    jv_pct = zahl(block("rabatte").get("jahresvorauszahlungProzent")) or 0
    return kontakt_js(js.replace("__STUFEN__", stufen)
              .replace("__BAENDER__", baender)
              .replace("__ZUSATZ_PLANER__", f"{ZUSATZ_PLANER:g}")
              .replace("__ZUSATZ_STANDORT__", "null" if ZUSATZ_STANDORT is None else f"{ZUSATZ_STANDORT:g}")
              .replace("__ZUSATZ_BL__", "0" if ZUSATZ_BL is None else f"{ZUSATZ_BL:g}")
              .replace("__INKL_ANRECHNUNG__", "0" if INKL_ANRECHNUNG is None else f"{INKL_ANRECHNUNG:g}")
              .replace("__INDIVIDUAL_AB__", "0" if INDIVIDUAL_AB is None else f"{INDIVIDUAL_AB:g}")
              .replace("__JAHRES_RABATT__", f"{jv_pct:g}")
              .replace("__KONTAKT_AB_PLANER__", "null" if KONTAKT_AB_PLANER is None else str(int(KONTAKT_AB_PLANER)))
              .replace("__KONTAKT_AB_STANDORTE__", "null" if KONTAKT_AB_STANDORTE is None else str(int(KONTAKT_AB_STANDORTE)))
              .replace("__KONTAKT_AB_MA__", "null" if KONTAKT_AB_MITARBEITER is None else str(int(KONTAKT_AB_MITARBEITER)))
              .replace("__ZYKLUS__", zyklus))


THEMA_JS = """/* CENTRIC — Erscheinungsbild (V4: System, Hell, Dunkel).
   Wie in der Anwendung: Ohne Wahl folgt die Seite dem System, auch späteren
   Änderungen; eine feste Wahl hat Vorrang und bleibt je Gerät gemerkt
   (localStorage, Schlüssel centric.thema). Ohne Skript gilt das System.
   Läuft im Kopf der Seite, damit eine feste Wahl ohne Aufblitzen gilt. */
(function () {
  "use strict";
  var SCHLUESSEL = "centric.thema";
  var FOLGE = ["system", "hell", "dunkel"];
  var NAME = { system: "wie System", hell: "hell", dunkel: "dunkel" };
  var wurzel = document.documentElement;
  /* Ohne Skript gibt es diese Klasse nicht; dann steht das Menü auf schmalen Bildschirmen offen. */
  wurzel.classList.add("js");
  function gemerkt() {
    try {
      var w = window.localStorage.getItem(SCHLUESSEL);
      return w === "hell" || w === "dunkel" ? w : "system";
    } catch (e) { return "system"; }
  }
  function merken(w) {
    try {
      if (w === "system") window.localStorage.removeItem(SCHLUESSEL);
      else window.localStorage.setItem(SCHLUESSEL, w);
    } catch (e) { /* ohne Speicher gilt die Wahl nur für diese Seite */ }
  }
  function istDunkel(w) {
    return w === "dunkel" || (w === "system" && window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
  function optikSync(w) {
    var dunkel = istDunkel(w);
    var aus = window.matchMedia && (
      window.matchMedia("(forced-colors: active)").matches ||
      window.matchMedia("(prefers-contrast: more)").matches ||
      window.matchMedia("(prefers-reduced-transparency: reduce)").matches);
    wurzel.classList.toggle("optik", !dunkel && !aus);
    var ziel = dunkel ? "assets/marke/amber-icon.svg" : "assets/marke/centric15-icon.svg";
    document.querySelectorAll('link[rel="icon"][type="image/svg+xml"]').forEach(function (ic) {
      ic.setAttribute("href", ziel);
    });
  }
  function anwenden(w) {
    if (w === "system") wurzel.removeAttribute("data-thema");
    else wurzel.setAttribute("data-thema", w);
    optikSync(w);
  }
  var wahl = gemerkt();
  anwenden(wahl);
  function knopfBeschriften(k) {
    var dunkel = istDunkel(wahl);
    k.setAttribute("aria-label", "Darstellung: " + NAME[wahl] +
      (wahl === "system" ? " (" + (dunkel ? "dunkel" : "hell") + ")" : "") + ". Wechseln");
    k.title = "Darstellung: " + NAME[wahl];
  }
  document.addEventListener("DOMContentLoaded", function () {
    optikSync(wahl);
    var k = document.getElementById("thema-knopf");
    if (!k) return;
    k.hidden = false;
    knopfBeschriften(k);
    k.addEventListener("click", function () {
      wahl = FOLGE[(FOLGE.indexOf(wahl) + 1) % FOLGE.length];
      merken(wahl);
      anwenden(wahl);
      knopfBeschriften(k);
    });
    if (window.matchMedia) {
      var mq = window.matchMedia("(prefers-color-scheme: dark)");
      var neu = function () { optikSync(wahl); knopfBeschriften(k); };
      if (mq.addEventListener) mq.addEventListener("change", neu);
      else if (mq.addListener) mq.addListener(neu);
    }
  });
})();
"""


def einzeldatei():
    """Die gesamte Website in einer Datei — zum Doppelklicken und zum Teilen.

    Jede Seite wird zu einem Abschnitt; ein kleiner Router im Browser blendet
    um, wenn ein interner Verweis angeklickt wird. Inhalt, Gestaltung und
    Verhalten sind identisch mit der mehrseitigen Fassung; Schrift und Marke
    sind eingebettet.
    """
    import base64
    reihenfolge = ["index.html", "funktionen.html", "branchen.html", "preise.html",
                   "sicherheit.html", "wissen.html", "wissen-rotation.html",
                   "ueber-uns.html", "kontakt.html", "faq.html", "impressum.html",
                   "datenschutz.html", "agb.html", "barrierefreiheit.html"]
    nav = "".join('<a href="%s">%s</a>' % (h, t) for h, t in NAV)

    seitenmarkup = "".join(
        f'<div class="seite" data-seite="{s}" data-titel="{seiten[s]["title"]}" hidden>'
        f'{seiten[s]["body"]}</div>' for s in reihenfolge)

    router = """
/* ── Router: eine Datei, vierzehn Seiten ── */
(function () {
  var seiten = Array.prototype.slice.call(document.querySelectorAll(".seite"));
  var links = Array.prototype.slice.call(document.querySelectorAll('a[href$=".html"]'));

  function zeige(slug, anker, scrollen) {
    var treffer = null;
    seiten.forEach(function (s) {
      var ist = s.dataset.seite === slug;
      s.hidden = !ist;
      if (ist) treffer = s;
    });
    if (!treffer) { zeige("index.html", "", scrollen); return; }
    document.title = treffer.dataset.titel;
    document.body.classList.toggle("start", slug === "index.html");
    links.forEach(function (a) {
      var ziel = a.getAttribute("href").split("#")[0];
      if (a.closest(".nav")) {
        if (ziel === slug) a.setAttribute("aria-current", "page");
        else a.removeAttribute("aria-current");
      }
    });
    var nav = document.getElementById("nav");
    if (nav) nav.classList.remove("offen");
    if (!scrollen) return;
    var el = anker ? treffer.querySelector("#" + CSS.escape(anker)) : null;
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    else window.scrollTo(0, 0);
  }

  function ausHash() {
    var h = decodeURIComponent(location.hash.replace(/^#/, ""));
    var teile = h.split("#");
    var slug = teile[0] || "index.html";
    if (slug.indexOf(".html") === -1) slug = "index.html";
    zeige(slug, teile[1] || "", true);
  }

  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href$=".html"], a[href*=".html#"]');
    if (!a || a.target === "_blank") return;
    var href = a.getAttribute("href");
    if (!href || /^(https?:|mailto:|tel:)/.test(href)) return;
    e.preventDefault();
    var teile = href.split("#");
    location.hash = "#" + teile[0] + (teile[1] ? "#" + teile[1] : "");
    zeige(teile[0], teile[1] || "", true);
  });

  window.addEventListener("hashchange", ausHash);
  if (location.hash) ausHash(); else zeige("index.html", "", false);
})();
"""

    # Ohne diese Angabe rät der Browser beim Öffnen der Datei von der
    # Platte, und die Umlaute brechen. Im Artefakt liefert die Hülle den
    # Kopf; hier muss die Datei für sich stehen.
    html = f"""<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<title>CENTRIC — Dienstplanung für rotierende Schichtbetriebe</title>
<meta name="description" content="{seiten['index.html']['desc']}">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="assets/marke/centric15-icon.svg" type="image/svg+xml">
<link rel="icon" href="assets/marke/amber-icon.svg" type="image/svg+xml" media="(prefers-color-scheme: dark)">
<style>
{schrift_css(True)}

{css_bauen().strip()}

{open(os.path.join(QUELLE, "quelle", "optik.css"), encoding="utf-8").read().strip()}

/* Einzeldatei: Seiten liegen übereinander, der Router blendet um. */
.seite[hidden]{{display:none}}
</style>
<script>
{THEMA_JS}
</script>
</head>
<body class="start">
<div class="horizont" aria-hidden="true"></div>
<a class="skip" href="#inhalt">Zum Inhalt springen</a>

{kopf_markup(nav)}

<main id="inhalt" tabindex="-1">{seitenmarkup}</main>

{fuss_markup(fuss_spalten())}

<script>
{js_daten()}
{open(os.path.join(QUELLE, "quelle", "optik.js"), encoding="utf-8").read()}
{router}
</script>
</body>
</html>
"""
    for datei in MARKE_DATEIEN:
        roh = open(os.path.join(ASSETS_QUELLE, "marke", datei), "rb").read()
        html = html.replace(f"assets/marke/{datei}",
                            "data:image/svg+xml;base64," + base64.b64encode(roh).decode())
    horizont_roh = open(os.path.join(ASSETS_QUELLE, "horizont.svg"), "rb").read()
    html = html.replace("url(horizont.svg)",
                        "url(data:image/svg+xml;base64," + base64.b64encode(horizont_roh).decode() + ")")
    return schreibe(os.path.join(OUT, "centric-website-einzeldatei.html"), html)


HILFE = """CENTRIC — Website-Generator

  python build.py                 die Website nach dist/ — das, was ausgeliefert wird
  python build.py --tarifvorschau zusätzlich die Tarifstruktur-Vorschau auf preise.html
  python build.py --app-uebergabe optional Allowlist-Übergabelinks (?anliegen=/?tarif=/?demo=1) an APP_EINSTIEG
  python build.py --impressum-api-json <pfad> offline Paritätscheck gegen GET /api/impressum Allowlist-JSON
  python build.py --einzeldatei   zusätzlich die ganze Website in einer Datei
  python build.py --brotli        zusätzlich deterministische .br-Zwillinge (Q11, optional)

Umgebung: CENTRIC_APP, CENTRIC_WEBSITE, CENTRIC_OUT, CENTRIC_TARIFVORSCHAU, CENTRIC_WEBSITE_APP_UEBERGABE, CENTRIC_IMPRESSUM_API_JSON, CENTRIC_WEBSITE_BROTLI (siehe README.md).
"""



# ════════════════════════════════════════════════════════════════════════════
# E-10 KONTAKTFORMULAR MIT SERVERWEG (Betreiberentscheidung 2026-12-03)
# ════════════════════════════════════════════════════════════════════════════
#
# CENTRIC_WEBSITE_KONTAKT=mailto (Vorgabe): nichts ändert sich, die Ausgabe ist byte-gleich zu DIST-SHA256.
# CENTRIC_WEBSITE_KONTAKT=server: Das Formular auf kontakt.html schickt Kontaktanfrage oder Anfrage einer
# Produktvorführung an den App-Server (POST /api/kontakt, server/funktionen/kontakt.mjs), prüft im Browser mit
# denselben Regeln und Texten wie der Server, und die Datenschutzerklärung trägt Abschnitt 4 in der neuen
# Fassung. Diese Fassung ist ein ENTWURF (docs/legal/KONTAKTFORMULAR-DATENSCHUTZ-ENTWURF.md): „server“ erst
# nach der Rechtsfreigabe, der Caddy-Änderung (docs/acc45/E10-KONTAKTFORMULAR.md) und mit
# CENTRIC_KONTAKTFORMULAR=true am App-Server bauen und ausliefern.
#
# CENTRIC_WEBSITE_KONTAKT_ZIEL: wohin gesendet wird. Vorgabe /api/kontakt auf derselben Adresse (Caddy reicht
# den Pfad der Hauptdomain an die App weiter; CSP connect-src 'self' bleibt). Eine volle Adresse
# (https://app.…/api/kontakt) geht auch, braucht dann aber connect-src für diese Adresse in der Website-CSP.

KONTAKT_WEG = os.environ.get("CENTRIC_WEBSITE_KONTAKT", "mailto").strip().lower()
if KONTAKT_WEG not in ("mailto", "server"):
    raise SystemExit(f"CENTRIC_WEBSITE_KONTAKT={KONTAKT_WEG!r}: erlaubt sind mailto und server")
KONTAKT_ZIEL = os.environ.get("CENTRIC_WEBSITE_KONTAKT_ZIEL", "/api/kontakt").strip().rstrip("/")
if not re.fullmatch(r"(https://[a-z0-9.-]+(:[0-9]{1,5})?)?/api/kontakt", KONTAKT_ZIEL):
    raise SystemExit(f"CENTRIC_WEBSITE_KONTAKT_ZIEL={KONTAKT_ZIEL!r}: erwartet /api/kontakt oder https://<host>/api/kontakt")

KONTAKT_FORM_ALT_ANFANG = '  <form class="k-form" id="kform" novalidate method="dialog">\n'
KONTAKT_FORM_ALT_ENDE = '  </form>\n'


def _fehlerzeile(ident):
    return f'<p class="k-fehler" id="{ident}-fehler" hidden></p>'


KONTAKT_FORM_SERVER = f'''  <form class="k-form" id="kform" novalidate method="dialog" data-kontakt-weg="server" data-kontakt-ziel="{KONTAKT_ZIEL}">
    <h2>Anfrage senden</h2>
    <noscript><p class="klein"><strong>Ohne JavaScript kann das Formular nichts senden.</strong> Schreiben Sie direkt an
      <a href="mailto:info@centric-dienstplanung.de">info@centric-dienstplanung.de</a>.</p></noscript>
    <p class="klein">Felder mit * sind nötig. Ihre Anfrage geht verschlüsselt an unseren Server. Ist die
      E-Mail-Zustellung eingerichtet, leitet er sie an unser Postfach weiter und speichert sie nicht; andernfalls
      speichert er sie, nur für uns lesbar, höchstens 30 Tage. Nach dem Senden steht hier, was von beidem geschehen
      ist. Mehr dazu in der <a href="datenschutz.html#kontakt">Datenschutzerklärung</a>.</p>
    <fieldset class="feld feld-voll"><legend>Worum geht es? *</legend>
      <div class="k-wahl">
        <label class="check"><input type="radio" name="anliegen" value="vorfuehrung" id="k-art-vorfuehrung">
          <span>Vorführung anfragen</span></label>
        <label class="check"><input type="radio" name="anliegen" value="testzugang" id="k-art-testzugang">
          <span>Testzugang anfordern</span></label>
        <label class="check"><input type="radio" name="anliegen" value="angebot" id="k-art-angebot">
          <span>Angebot anfordern</span></label>
        <label class="check"><input type="radio" name="anliegen" value="av" id="k-art-av">
          <span>AV-Unterlagen anfordern</span></label>
        <label class="check"><input type="radio" name="anliegen" value="support" id="k-art-support">
          <span>Support</span></label>
        <label class="check"><input type="radio" name="anliegen" value="kontakt" id="k-art-kontakt" checked>
          <span>Allgemeine Kontaktanfrage</span></label>
      </div></fieldset>
    <div class="feld"><label for="k-name">Name *</label>
      <input id="k-name" name="name" type="text" required maxlength="100" autocomplete="name"
        aria-describedby="k-name-fehler">{_fehlerzeile("k-name")}</div>
    <div class="feld"><label for="k-betrieb">Betrieb</label>
      <input id="k-betrieb" name="betrieb" type="text" maxlength="120" autocomplete="organization"
        aria-describedby="k-betrieb-fehler">{_fehlerzeile("k-betrieb")}</div>
    <div class="feld"><label for="k-mail">E-Mail *</label>
      <input id="k-mail" name="mail" type="email" required maxlength="200" autocomplete="email"
        aria-describedby="k-mail-fehler">{_fehlerzeile("k-mail")}</div>
    <div class="feld"><label for="k-tel">Telefon</label>
      <input id="k-tel" name="tel" type="tel" maxlength="40" autocomplete="tel"
        aria-describedby="k-tel-fehler">{_fehlerzeile("k-tel")}</div>
    <div class="feld"><label for="k-branche">Branche</label>
      <select id="k-branche" name="branche" aria-describedby="k-branche-fehler">
        <option value="">Bitte wählen</option>
        <option>Sicherheitsdienst</option><option>Pflege</option><option>Klinik</option>
        <option>Industrie und Anlagen</option><option>Andere</option></select>{_fehlerzeile("k-branche")}</div>
    <div class="feld"><label for="k-standorte">Standorte</label>
      <input id="k-standorte" name="standorte" type="number" min="1" max="9999" inputmode="numeric"
        aria-describedby="k-standorte-fehler">{_fehlerzeile("k-standorte")}</div>
    <div class="feld feld-voll" data-nur="vorfuehrung" hidden><label for="k-termin">Terminwunsch</label>
      <input id="k-termin" name="termin" type="text" maxlength="200"
        placeholder="Zum Beispiel: dienstags vormittags, ab der zweiten Januarwoche"
        aria-describedby="k-termin-fehler">{_fehlerzeile("k-termin")}</div>
    <div class="feld feld-voll"><label for="k-text">Ihr Anliegen *</label>
      <textarea id="k-text" name="nachricht" rows="5" maxlength="4000" required aria-describedby="k-text-fehler"
        placeholder="Zum Beispiel: 24-Tage-Zyklus, sechs Gruppen, Versatz vier Tage, drei Objekte."></textarea>{_fehlerzeile("k-text")}</div>
    <div class="k-honig" aria-hidden="true"><label for="k-website">Dieses Feld bitte leer lassen</label>
      <input id="k-website" name="website" type="text" tabindex="-1" autocomplete="off"></div>
    <div class="feld feld-voll"><div class="check check-ds"><label class="check-box" for="k-ds"><input type="checkbox" id="k-ds" name="einwilligung" required
        aria-labelledby="k-ds-text" aria-describedby="k-ds-fehler"></label>
      <span class="check-text" id="k-ds-text"><a href="datenschutz.html#kontakt">Datenschutzerklärung</a> zur Kenntnis genommen (Art. 6 Abs. 1 lit. b/f DSGVO, keine Einwilligung). *</span></div>{_fehlerzeile("k-ds")}</div>
    <button class="btn btn-primary btn-gross" type="submit">Anfrage senden</button>
    <p class="k-hinweis" id="k-hinweis" role="status" tabindex="-1"></p>
  </form>
'''

DATENSCHUTZ_KONTAKT_ALT = """<h2>4. Kontaktaufnahme</h2>
<p>Das Kontaktformular überträgt keine Daten an uns. Es stellt aus Ihren Eingaben eine
E-Mail in Ihrem eigenen Programm zusammen, die Sie selbst senden. Erst mit dem Senden
erhalten wir die Daten. Wir verarbeiten sie zur Bearbeitung Ihrer Anfrage nach Artikel 6
Absatz 1 Buchstabe b beziehungsweise f DSGVO und löschen sie, sobald der Vorgang
abgeschlossen ist und keine Aufbewahrungspflichten entgegenstehen.</p>
"""

# ENTWURF, Rechtsfreigabe offen (docs/legal/KONTAKTFORMULAR-DATENSCHUTZ-ENTWURF.md).
DATENSCHUTZ_KONTAKT_SERVER = """<h2 id="kontakt">4. Kontaktaufnahme und Kontaktformular</h2>
<p>Über das Kontaktformular können Sie uns eine Kontaktanfrage schicken oder eine Vorführung
anfragen. Wir erhalten dabei Ihren Namen, Ihre E-Mail-Adresse und Ihre Nachricht, wahlweise
auch Betrieb, Telefonnummer, Branche, Zahl der Standorte und einen Terminwunsch. Die Angaben
werden verschlüsselt an unseren Server übertragen. Ist die E-Mail-Zustellung eingerichtet, leitet
der Server sie als E-Mail an unser Postfach bei unserem E-Mail-Anbieter (IONOS SE, Montabaur; Unterauftragnehmer 1&1 Mail & Media GmbH gemäß IONOS-AVV Anhang 2)
weiter und speichert den Inhalt Ihrer Anfrage nicht. Ist keine E-Mail-Zustellung eingerichtet,
speichert der Server die Anfrage in einer Ablage, die nur wir lesen können, und löscht sie
spätestens nach 30 Tagen; die Bestätigung nach dem Senden nennt, welcher der beiden Wege galt.
Im Browser wird dazu lediglich kurzzeitig die personenfreie Quittung „centric_anfrage_quittung“
im Sitzungsspeicher abgelegt (Gültigkeit fünf Minuten; siehe Abschnitt 3).</p>
<p>Zum Schutz vor Missbrauch verarbeitet der Server kurzzeitig Ihre IP-Adresse: Sie wird zu
einem gekürzten Prüfwert umgerechnet, mit dem wir zählen, wie oft von einer Adresse
gesendet wird. Ein Protokolleintrag ohne Inhalt (Zeitpunkt, Prüfwert, Ergebnis) wird bei
Bereinigungsläufen entfernt, sobald er älter als 30 Tage ist; diese Läufe finden derzeit
nicht nach einem festen Zeitplan statt. Im Rahmen des Kontaktformulars selbst werden keine Cookies
gesetzt und keine Dienste Dritter eingebunden; eine optionale, derzeit deaktivierte
Google-Ads-Erfolgsmessung auf der anschließenden Bestätigungsseite erfolgt ausschließlich nach
gesonderter Einwilligung (siehe Abschnitt 3).</p>
<p>Rechtsgrundlage ist Artikel 6 Absatz 1 Buchstabe b DSGVO, soweit Ihre Anfrage auf einen
Vertrag zielt, sonst Artikel 6 Absatz 1 Buchstabe f DSGVO (unser Interesse, Anfragen zu
beantworten und das Formular vor Missbrauch zu schützen). Die E-Mail mit Ihrer Anfrage
löschen wir, sobald der Vorgang abgeschlossen ist, spätestens nach sechs Monaten ohne
weiteren Kontakt, soweit keine gesetzlichen Aufbewahrungspflichten entgegenstehen.
Sie können uns auch direkt per E-Mail oder Telefon erreichen.</p>
"""

KONTAKT_CSS = """
/* ══ E-10 Kontaktformular mit Serverweg ═══════════════════════════════════ */
.k-wahl{display:flex; flex-wrap:wrap; gap:10px 22px}
.k-wahl .check{min-height:var(--ziel); align-items:center}
.k-wahl .check input{margin-top:0}
.k-fehler{margin:0; font-size:.86rem; font-weight:600; color:var(--text); padding-left:10px;
  border-left:3px solid var(--warn)}
.k-form [aria-invalid="true"]{border-color:var(--warn); box-shadow:0 0 0 1px var(--warn)}
.k-honig{position:absolute; left:-10000px; top:auto; width:1px; height:1px; overflow:hidden}
.k-form{position:relative}
.k-form .feld{align-content:start}
.k-hinweis.fehler{color:var(--text); background:var(--warn-flaeche); padding:10px 12px;
  border-radius:var(--r-klein); font-weight:600}
.k-hinweis:focus{outline:none}
.k-hinweis:focus-visible{outline:3px solid var(--fokus); outline-offset:2px}
.k-form button[aria-busy="true"]{opacity:.7; cursor:progress}
@media (max-width:760px){ .k-wahl{flex-direction:column; gap:4px} }
"""

KONTAKT_JS_SERVER = r"""  /* ── Kontaktformular (E-10): prüft hier und am Server, sendet an /api/kontakt ── */
  var kform = document.getElementById("kform");
  if (kform && kform.getAttribute("data-kontakt-weg") === "server") {
    var ziel = kform.getAttribute("data-kontakt-ziel");
    var hinweis = document.getElementById("k-hinweis");
    var knopf = kform.querySelector("button[type=submit]");
    var POST = "info@centric-dienstplanung.de";
    var marke = null, markeZeit = 0, sendet = false;
    var MINDEST = 3500;
    /* Unter MARKE_HOECHST_MS (server/lib/kontakt.mjs): Eine ältere Marke verwirft der Server still. */
    var HOECHST = 110 * 60 * 1000;
    var TEXTE = {
      anliegen: "Bitte wählen Sie, worum es geht.",
      name: "Bitte geben Sie Ihren Namen an (2 bis 100 Zeichen).",
      betrieb: "Der Betriebsname ist zu lang (höchstens 120 Zeichen).",
      mail: "Bitte geben Sie eine gültige E-Mail-Adresse an.",
      tel: "Bitte nur Ziffern, Leerzeichen und + ( ) / - . verwenden.",
      standorte: "Bitte eine Zahl von 1 bis 9999 angeben.",
      nachricht: "Bitte beschreiben Sie Ihr Anliegen in mindestens einem kurzen Satz.",
      einwilligung: "Bitte bestätigen Sie, dass Sie die Datenschutzhinweise gelesen haben."
    };
    var FELD = { name: "k-name", betrieb: "k-betrieb", mail: "k-mail", tel: "k-tel", branche: "k-branche",
      standorte: "k-standorte", termin: "k-termin", nachricht: "k-text", einwilligung: "k-ds" };

    function markeHolen() {
      return fetch(ziel + "/marke", { credentials: "omit", cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { if (d && d.marke) { marke = d.marke; markeZeit = Date.now(); } })
        .catch(function () { /* beim Senden noch einmal */ });
    }
    markeHolen();

    function art() { var a = kform.querySelector("input[name=anliegen]:checked"); return a ? a.value : ""; }
    function artZeigen() {
      var a = art();
      var teile = kform.querySelectorAll("[data-nur]");
      for (var i = 0; i < teile.length; i++) teile[i].hidden = teile[i].getAttribute("data-nur") !== a;
    }
    /* Anliegen beim Einstieg und beim Wechsel innerhalb der Seite vorwählen.
       Die Preisseite verwendet ?anliegen=angebot#demo. Eigene Texte bleiben erhalten. */
    var angebotText = "Bitte senden Sie mir ein Angebot. ";
    var angebotVorgabe = false;
    function anliegenVorwaehlen() {
      var zielArt = "";
      if (location.hash === "#av") zielArt = "av";
      else if (location.hash === "#support") zielArt = "support";
      else if (/[?&]anliegen=angebot(&|$)/.test(location.search)) zielArt = "angebot";
      else if (location.hash === "#demo") zielArt = "vorfuehrung";
      if (!zielArt) return;
      var r = document.getElementById("k-art-" + zielArt);
      if (!r) return;
      r.checked = true;
      var tf = document.getElementById("k-text");
      if (tf && zielArt === "angebot" && !tf.value) {
        tf.value = angebotText;
        angebotVorgabe = true;
      }
      artZeigen();
    }
    function angebotHinweis() {
      var tf = document.getElementById("k-text");
      if (tf && angebotVorgabe && art() !== "angebot") {
        if (tf.value === angebotText) tf.value = "";
        angebotVorgabe = false;
      }
    }
    var texteingabe = document.getElementById("k-text");
    if (texteingabe) texteingabe.addEventListener("input", function () { angebotVorgabe = false; });
    window.addEventListener("hashchange", function () { anliegenVorwaehlen(); angebotHinweis(); });
    /* Verweise im Fuß der Angebotsseite würden sonst beim Entfernen des
       Abfrageparameters das gesamte Formular samt Eingaben neu laden. */
    document.addEventListener("click", function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      var a = e.target.closest && e.target.closest("a[href]");
      if (!a || a.target || a.hasAttribute("download") || a.origin !== location.origin ||
          a.pathname !== location.pathname || a.search || !/^#(demo|support|av)$/.test(a.hash)) return;
      if (location.search && !/[?&]anliegen=angebot(&|$)/.test(location.search)) return;
      if (location.search) {
        try { history.pushState(history.state, "", a.href); } catch (err) { return; }
        e.preventDefault();
        var abschnitt = document.getElementById(a.hash.slice(1));
        if (abschnitt) abschnitt.scrollIntoView();
      }
      if (a.hash === location.hash) { anliegenVorwaehlen(); angebotHinweis(); }
    });
    kform.addEventListener("change", angebotHinweis);
    anliegenVorwaehlen();
    artZeigen();
    var arten = kform.querySelectorAll("input[name=anliegen]");
    for (var j = 0; j < arten.length; j++) arten[j].addEventListener("change", artZeigen);

    function fehlerSetzen(name, text) {
      var feld = document.getElementById(FELD[name]);
      var zeile = document.getElementById(FELD[name] + "-fehler");
      if (!feld || !zeile) return;
      if (text) { feld.setAttribute("aria-invalid", "true"); zeile.textContent = text; zeile.hidden = false; }
      else { feld.removeAttribute("aria-invalid"); zeile.textContent = ""; zeile.hidden = true; }
    }
    function status(text, fehler) {
      hinweis.textContent = text;
      hinweis.className = "k-hinweis" + (fehler ? " fehler" : "");
    }

    function werte() {
      var f = kform.elements;
      return { anliegen: art(), name: f.name.value.trim(), betrieb: f.betrieb.value.trim(),
        mail: f.mail.value.trim(), tel: f.tel.value.trim(), branche: f.branche.value,
        standorte: f.standorte.value.trim(), termin: art() === "vorfuehrung" ? f.termin.value.trim() : "",
        nachricht: f.nachricht.value.trim(), einwilligung: f.einwilligung.checked, website: f.website.value };
    }
    /* Dieselben Regeln wie server/lib/kontakt.mjs (pruefen); der Server entscheidet. */
    function pruefen(w) {
      var e = {};
      if (!/^(kontakt|vorfuehrung|testzugang|angebot|av|support)$/.test(w.anliegen)) e.anliegen = TEXTE.anliegen;
      if (w.name.length < 2 || w.name.length > 100) e.name = TEXTE.name;
      if (w.betrieb.length > 120) e.betrieb = TEXTE.betrieb;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(w.mail) || /\.$/.test(w.mail)) e.mail = TEXTE.mail;
      if (w.tel && !/^[+0-9 ()\/.\-]{5,40}$/.test(w.tel)) e.tel = TEXTE.tel;
      if (w.standorte && !(/^\d{1,4}$/.test(w.standorte) && +w.standorte >= 1)) e.standorte = TEXTE.standorte;
      if (w.nachricht.length < 10) e.nachricht = TEXTE.nachricht;
      if (!w.einwilligung) e.einwilligung = TEXTE.einwilligung;
      return e;
    }
    function fehlerZeigen(e) {
      var erstes = null;
      for (var n in FELD) { fehlerSetzen(n, e[n] || ""); if (e[n] && !erstes) erstes = document.getElementById(FELD[n]); }
      if (e.anliegen) { erstes = erstes || document.getElementById("k-art-kontakt"); }
      return erstes;
    }
    function besetzt(an) {
      knopf.disabled = an;
      knopf.setAttribute("aria-busy", an ? "true" : "false");
      knopf.textContent = an ? "Wird gesendet …" : "Anfrage senden";
    }
    function ausweichen(text) {
      status(text + " Sie erreichen uns auch unter " + POST + ".", true);
      hinweis.focus();
    }

    kform.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (sendet) return;
      var w = werte();
      var e = pruefen(w);
      var erstes = fehlerZeigen(e);
      if (erstes) {
        status("Bitte prüfen Sie die markierten Felder.", true);
        erstes.focus();
        return;
      }
      var rumpf = { anliegen: w.anliegen, name: w.name, betrieb: w.betrieb, mail: w.mail, tel: w.tel,
        branche: w.branche, standorte: w.standorte ? +w.standorte : "", termin: w.termin,
        nachricht: w.nachricht, einwilligung: true, website: w.website };
      sendet = true;
      besetzt(true);
      status("Ihre Anfrage wird gesendet …", false);
      if (Date.now() - markeZeit > HOECHST) marke = null;
      (marke ? Promise.resolve() : markeHolen()).then(function () {
        if (!marke) throw new Error("ohne-marke");
        rumpf.marke = marke;
        /* Die Marke gilt erst nach wenigen Sekunden; wer sehr schnell ist, wartet kurz, statt verworfen zu werden. */
        var rest = MINDEST - (Date.now() - markeZeit);
        return new Promise(function (ok) { setTimeout(ok, rest > 0 ? rest : 0); });
      }).then(function () {
        return fetch(ziel, { method: "POST", credentials: "omit", cache: "no-store",
          headers: { "content-type": "application/json" }, body: JSON.stringify(rumpf) });
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) { return { resOk: !!r.ok, status: r.status, d: d || {} }; });
      }).then(function (a) {
        if (a.resOk && a.d.ok === true && typeof a.d.quittung === "string" && a.d.quittung.length >= 16 && /^[A-Za-z0-9._-]{16,128}$/.test(a.d.quittung)) {
          var zRaw = a.d.zustellung;
          var zNorm = (zRaw === "gespeichert" || zRaw === "zwischengespeichert" || zRaw === "ablage") ? "zwischengespeichert" : (zRaw === "weitergeleitet" || zRaw === "mail" ? "weitergeleitet" : "zugestellt");
          var consentAtSubmit = !!(window.CENTRIC_CONSENT && typeof window.CENTRIC_CONSENT.hasAdsConsent === "function" && window.CENTRIC_CONSENT.hasAdsConsent() === true);
          var gespeichert = false;
          try {
            window.sessionStorage.setItem("centric_anfrage_quittung", JSON.stringify({ q: a.d.quittung, a: w.anliegen, z: zNorm, ts: Date.now(), c: false, consentAtSubmit: consentAtSubmit }));
            gespeichert = true;
          } catch (err) {
            gespeichert = false;
          }
          if (gespeichert) {
            window.location.assign("danke.html");
            return;
          }
          sendet = false;
          besetzt(false);
          kform.reset();
          artZeigen();
          marke = null;
          markeHolen();
          status(a.d.hinweis || "Vielen Dank. Ihre Anfrage ist bei uns angekommen.", false);
          hinweis.focus();
          return;
        }
        sendet = false;
        besetzt(false);
        if (a.resOk && a.d.ok === true) {
          kform.reset();
          artZeigen();
          marke = null;
          markeHolen();
          status(a.d.hinweis || "Vielen Dank. Ihre Anfrage ist bei uns angekommen.", false);
          hinweis.focus();
          return;
        }
        if (a.status === 400 && a.d.felder) {
          var erstes2 = fehlerZeigen(a.d.felder);
          status(a.d.hinweis || "Bitte prüfen Sie die markierten Felder.", true);
          if (erstes2) erstes2.focus();
          return;
        }
        if (a.status === 429) { ausweichen(a.d.hinweis || "Bitte versuchen Sie es später erneut."); return; }
        ausweichen(a.d.hinweis || "Ihre Anfrage konnte gerade nicht gesendet werden.");
      }).catch(function () {
        sendet = false;
        besetzt(false);
        ausweichen("Das Formular ist gerade nicht erreichbar. Bitte versuchen Sie es später erneut.");
      });
    });
  }
"""


def kontakt_js(js):
    """Im Serverweg ersetzt der neue Formularteil den mailto-Teil; sonst bleibt das Skript unverändert."""
    if KONTAKT_WEG != "server":
        return js
    anfang = js.index("  /* ── Kontaktformular: baut eine E-Mail")
    ende = js.index("})();", anfang)
    return js[:anfang] + KONTAKT_JS_SERVER + js[ende:]


def kontakt_css(css):
    return css + KONTAKT_CSS if KONTAKT_WEG == "server" else css


def kontakt_seiten_anwenden():
    """Formular und Abschnitt 4 der Datenschutzerklärung im Serverweg austauschen (je genau einmal)."""
    if KONTAKT_WEG != "server":
        return
    k = seiten["kontakt.html"]["body"]
    a = k.index(KONTAKT_FORM_ALT_ANFANG)
    e = k.index(KONTAKT_FORM_ALT_ENDE, a) + len(KONTAKT_FORM_ALT_ENDE)
    assert k.count(KONTAKT_FORM_ALT_ANFANG) == 1
    seiten["kontakt.html"]["body"] = k[:a] + KONTAKT_FORM_SERVER + k[e:]
    d = seiten["datenschutz.html"]["body"]
    assert d.count(DATENSCHUTZ_KONTAKT_ALT) == 1, "Abschnitt 4 der Datenschutzerklärung nicht gefunden"
    seiten["datenschutz.html"]["body"] = d.replace(DATENSCHUTZ_KONTAKT_ALT, DATENSCHUTZ_KONTAKT_SERVER)
    if KONTAKT_ZIEL != "/api/kontakt":
        dk = seiten["danke.html"]["body"]
        assert dk.count('data-danke-seite="1"') == 1, "danke-karte nicht gefunden"
        seiten["danke.html"]["body"] = dk.replace(
            'data-danke-seite="1"',
            f'data-danke-seite="1" data-quittung-ziel="{KONTAKT_ZIEL}/quittung"',
        )


kontakt_seiten_anwenden()


def _kompaktiere_css(text):
    """Entfernt Blockkommentare, Einrückung und Leerzeilen; Zeilenumbrüche vor `}` bleiben für Tests erhalten."""
    import re
    ohne = re.sub(r"/\*[\s\S]*?\*/", "", text)
    zeilen = [z.strip() for z in ohne.splitlines()]
    return "\n".join(z for z in zeilen if z)


def _kompaktiere_js(text):
    """Entfernt reine Blockkommentare und Leerzeilen; Einrückung bleibt für bestehende Prüfanker erhalten."""
    import re
    ohne = re.sub(r"/\*[\s\S]*?\*/", "", text)
    zeilen = [z.rstrip() for z in ohne.splitlines()]
    return "\n".join(z for z in zeilen if z.strip()) + "\n"


def _kompaktiere_js_abschnitt(text):
    """Entfernt sichere Leerzeichen/Zeilenumbrüche außerhalb von Strings und Regexes."""
    teile = re.split(r'("(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\')', text)
    for idx in range(0, len(teile), 2):
        t = re.sub(r"\s*\n\s*", "", teile[idx])
        t = re.sub(r" (===|!==|<=|>=|&&|\|\||\+=|-=|[=+\-*/<>!&|?:,;{}()]) ", r"\1", t)
        t = re.sub(r"\b(function|if|for|while|switch|catch) \(", r"\1(", t)
        t = re.sub(r"\} else \{", "}else{", t)
        t = re.sub(r"([,;{}()]) ", r"\1", t)
        t = re.sub(r" ([{}=])", r"\1", t)
        teile[idx] = t
    return "".join(teile)


def _kuerze_js_einrueckung(text):
    """Entfernt überflüssige Leerzeichen außerhalb des Preisrechner-Ankerblocks (AST-identisch)."""
    start_anker = "  var STUFEN = "
    ende_anker = '  var form = document.getElementById("preisrechner");'
    a = text.find(start_anker)
    b = text.find(ende_anker)
    if a >= 0 and b > a:
        ende = b + len(ende_anker)
        teile = (text[:a], text[a:ende], text[ende:].lstrip("\n"))
    else:
        teile = (text, "", "")

    vor = _kompaktiere_js_abschnitt(teile[0])
    nach = _kompaktiere_js_abschnitt(teile[2])
    # Prüfanker in pruefungen/website-crystal.test.js:177-178 wörtlich erhalten.
    nach = nach.replace(
        'elStufePraefix.textContent=r.kontakt?"":"Stufe ";',
        'elStufePraefix.textContent = r.kontakt ? "" : "Stufe ";',
    ).replace(
        'if(r.kontakt){elZeilen.innerHTML="";elZeilen.hidden=true;',
        'if (r.kontakt) { elZeilen.innerHTML = ""; elZeilen.hidden = true;',
    ).replace(
        'if (r.kontakt){elZeilen.innerHTML="";elZeilen.hidden=true;',
        'if (r.kontakt) { elZeilen.innerHTML = ""; elZeilen.hidden = true;',
    )
    if teile[1]:
        kern = teile[1]
        if kern.endswith(ende_anker):
            rumpf = kern[:-len(ende_anker)]
            fn_start = rumpf.find("\n  function standortZuschlag(")
            if fn_start > 0:
                kopf = re.sub(r"\n[ \t]+", "\n", rumpf[:fn_start])
                fns = _kompaktiere_js_abschnitt(rumpf[fn_start:])
                kern = kopf + "\n" + fns + "\n" + ende_anker
            else:
                kern = re.sub(r"\n[ \t]+", "\n", rumpf) + ende_anker
        return vor + "\n" + kern.rstrip("\n") + "\n" + nach + "\n"
    return vor + "\n"


def _kompaktiere_style_css(text):
    """Entfernt unnötige Zeilenumbrüche und horizontale Leerzeichen in style.css; erhält `:root{...\\n}`."""
    css = re.sub(r";\n(?!\})", ";", text)
    css = re.sub(r"\{\n", "{", css)
    css = re.sub(r"\}\n", "}", css)
    css = re.sub(r",\n", ",", css)
    css = re.sub(r";[ \t]+", ";", css)
    css = re.sub(r":[ \t]+", ":", css)
    css = re.sub(r"\{[ \t]+", "{", css)
    # Prüfanker in pruefungen/website-crystal.test.js:345,435 wörtlich erhalten.
    css = css.replace(
        "animation:none!important;transition:none!important",
        "animation:none!important; transition:none!important",
    ).replace(
        ":focus-visible{outline:3px solid var(--fokus);outline-offset:2px;box-shadow:0 0 0 2px var(--fokus-innen)}",
        ":focus-visible{outline:3px solid var(--fokus); outline-offset:2px; box-shadow:0 0 0 2px var(--fokus-innen)}",
    )
    return css


def main():
    """Ohne Argument die Website — und nichts weiter.

    Die Einzeldatei ist ein Werkzeug zum Zeigen und Prüfen, kein Teil der
    Auslieferung: Sie wiegt allein mehr als die ganze Website und ist von
    keiner Seite verlinkt. Wer sie braucht, ruft sie ausdrücklich ab.
    """
    if "--hilfe" in sys.argv or "--help" in sys.argv or "-h" in sys.argv:
        print(HILFE)
        return

    imp_api_pfad = _impressum_api_json_pfad()
    if imp_api_pfad:
        try:
            with open(imp_api_pfad, encoding="utf-8") as _imp_f:
                imp_api_daten = json.load(_imp_f)
        except (OSError, json.JSONDecodeError) as exc:
            raise SystemExit(f"Fehler beim Lesen von --impressum-api-json ({type(exc).__name__}).")
        imp_ergebnis = impressum_paritaet_pruefen(imp_api_daten)
        for msg in imp_ergebnis["fehler"]:
            print(f"FEHLER (Impressum-Parität): {msg}", file=sys.stderr)
        for msg in imp_ergebnis["warnungen"]:
            print(f"WARNUNG (Impressum-Parität): {msg}", file=sys.stderr)
        if not imp_ergebnis["ok"]:
            raise SystemExit(1)
        print(f"Impressum-Parität OK ({len(imp_ergebnis['felder'])} Allowlist-Felder geprüft).")

    os.makedirs(ASSETS, exist_ok=True)

    # Schrift und Marke mit ins Ergebnis — dist/ soll ohne die Quelle
    # auskommen. Der Lizenztext der Schrift reist mit.
    for ordner in ("fonts", "marke"):
        shutil.copytree(os.path.join(ASSETS_QUELLE, ordner),
                        os.path.join(ASSETS, ordner), dirs_exist_ok=True)
    for asset in ("horizont.svg", "apple-touch-icon.png", "favicon-16.png", "favicon-32.png", "vorschau.png"):
        shutil.copy2(os.path.join(ASSETS_QUELLE, asset), os.path.join(ASSETS, asset))
    shutil.copy2(os.path.join(QUELLE, "manifest.webmanifest"), os.path.join(OUT, "manifest.webmanifest"))

    schreibe(os.path.join(ASSETS, "style.css"),
             _kompaktiere_style_css(schrift_css(False) + "\n" + _kompaktiere_css(css_bauen())) + "\n")
    optik_css = _kompaktiere_css(open(os.path.join(QUELLE, "quelle", "optik.css"), encoding="utf-8").read())
    tablet_css_pfad = os.path.join(QUELLE, "quelle", "tablet.css")
    if os.path.isfile(tablet_css_pfad):
        tablet_css_roh = re.sub(r"/\*.*?\*/", "", open(tablet_css_pfad, encoding="utf-8").read(), flags=re.S)
        tablet_css = _kompaktiere_css(tablet_css_roh)
        if tablet_css:
            optik_css += tablet_css
    optik_css = re.sub(r"; ", ";", re.sub(r"\n+", "", optik_css))
    schreibe(os.path.join(ASSETS, "optik.css"), optik_css + "\n")
    schreibe(os.path.join(ASSETS, "site.js"), _kuerze_js_einrueckung(_kompaktiere_js(js_daten())))
    optik_js = _kompaktiere_js(open(os.path.join(QUELLE, "quelle", "optik.js"), encoding="utf-8").read())
    optik_teile = re.split(r'("(?:\\.|[^"\\])*")', optik_js)
    for idx in range(0, len(optik_teile), 2):
        t = re.sub(r"\s*\n\s*", "", optik_teile[idx])
        t = re.sub(r" ([=+\-*/<>!&|?:,;{}()]) ", r"\1", t)
        t = re.sub(r"([,;{}()]) ", r"\1", t)
        t = re.sub(r" ([{}=])", r"\1", t)
        optik_teile[idx] = t
    schreibe(os.path.join(ASSETS, "optik.js"), "".join(optik_teile) + "\n")
    schreibe(os.path.join(ASSETS, "thema.js"), _kuerze_js_einrueckung(_kompaktiere_js(THEMA_JS)))
    schreibe(os.path.join(ASSETS, "ads-config.js"), ads_config_js())
    schreibe(os.path.join(ASSETS, "consent-ads.js"),
             _kompaktiere_js(open(os.path.join(QUELLE, "quelle", "consent-ads.js"), encoding="utf-8").read()))

    # OP-09. Nur die ausdrücklich redaktionell veröffentlichte Ausgabe übernehmen.
    # Vorher bleiben die bisherigen öffentlichen Seiten einschließlich B-04 bestehen.
    from pathlib import Path as RechtPfad
    from hashlib import sha256 as recht_sha
    from html import escape as text_html
    quelle_recht = RechtPfad(QUELLE).parent
    ausgabe = json.loads((quelle_recht / "src/lib/rechtstext-ausgabe.json").read_text(encoding="utf-8"))
    stand = ausgabe["stand"]
    if stand is not None:
        if not re.fullmatch(r"R[0-9][0-9.]{0,20}-[0-9a-f]{8}", stand):
            raise ValueError("Ungültige Rechtstextfassung")
        namen = {"impressum": "Impressum", "datenschutz": "Datenschutzerklärung",
                 "agb": "Allgemeine Geschäftsbedingungen", "avv": "Auftragsverarbeitung"}
        recht_links = " · ".join(f'<a href="{k}.html">{v}</a>' for k, v in namen.items())
        for kennung, titel in namen.items():
            datei = "auftragsverarbeitung" if kennung == "avv" else kennung
            roh = (quelle_recht / "rechtliches" / (datei + ".md")).read_bytes()
            if (recht_sha(roh).hexdigest() != ausgabe["dateien"][kennung]["sha256"]
                    or roh != (quelle_recht / "rechtliches/fassungen" / stand / (kennung + ".md")).read_bytes()):
                raise ValueError("Nicht abgezeichnete Änderung an " + kennung)
            download = kennung + "-" + stand + ".md"
            (RechtPfad(OUT) / download).write_bytes(roh)
            inhalt = []
            for zeile in roh.decode("utf-8").splitlines():
                h = re.match(r"^(#{1,4}) (.+)$", zeile)
                if h:
                    ebene = len(h[1])
                    inhalt.append(f"<h{ebene}>{text_html(h[2])}</h{ebene}>")
                elif zeile.strip():
                    inhalt.append("<p>" + text_html(zeile) + "</p>")
            if kennung == "impressum":
                inhalt.append(_IMPRESSUM_KENNUNGEN_HTML)
            if kennung == "datenschutz":
                for sprung in ("kontakt", "ki", "cookies"):
                    wo = next((i for i, t in enumerate(inhalt) if sprung in t.lower() and t.startswith("<h")), 0)
                    inhalt[wo] = f'<span id="{sprung}"></span>' + inhalt[wo]
            seiten[kennung + ".html"] = dict(title=titel, desc=titel + " · CENTRIC",
                body='<article class="wrap"><nav aria-label="Rechtstexte">' + recht_links
                + f'</nav><p>Fassung {stand} · <a download href="{download}">Text herunterladen</a></p>'
                + "".join(inhalt) + '</article>')

    for slug, s in seiten.items():
        html = re.sub(r"\n{2,}", "\n", re.sub(r"\n[ \t]+", "\n", layout(slug, s["title"], s["desc"], s["body"])))
        html = re.sub(r"[ \t]{2,}", " ", html)
        he = html.find("</head>")
        if he > 0:
            html = html[:he].replace("\n", "") + html[he:]
        html = re.sub(r"(</(?:div|section|header|footer|nav|main|aside|ul|ol|li|h[1-6]|p|tr|td|th|table|thead|tbody|form|figure|figcaption|details|summary|address|article|dl|dt|dd|noscript|head|body|html|script|style)>)\n(?=<)", r"\1", html)
        html = re.sub(r"(<(?:div|section|header|footer|nav|main|aside|ul|ol|li|table|thead|tbody|form|figure|dl|noscript|body|html)(?: [^>]*)?>)\n(?=<)", r"\1", html)
        html = re.sub(r"(<meta[^>]*>|<link[^>]*>|<title>[^<]*</title>)\n", r"\1", html)
        if slug == "404.html":
            html = re.sub(r'(\s(?:href|src)=")(?:\./)?(?!/|https?:|mailto:|data:|#|tel:)([^"]+)"', r'\1/\2"', html)
        if slug == "impressum.html" and _IMPRESSUM_VERBOTENE_MUSTER_RE.search(_impressum_klartext(html)):
            raise SystemExit("impressum.html enthält ein verbotenes B-04-/Platzhaltermuster.")
        schreibe(os.path.join(OUT, slug), html)

    # Sitemap und robots
    urls = "".join(f"  <url><loc>{seiten_adresse(s)}</loc></url>\n"
                   for s in seiten if s not in ("404.html", "demo.html", "danke.html"))
    schreibe(os.path.join(OUT, "sitemap.xml"),
             '<?xml version="1.0" encoding="UTF-8"?>\n'
             '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
             f'{urls}</urlset>\n')
    schreibe(os.path.join(OUT, "robots.txt"),
             f"User-agent: *\nAllow: /\nSitemap: {WEBSITE}/sitemap.xml\n")

    print(f"{len(seiten)} Seiten erzeugt in {OUT}")
    for s in sorted(seiten):
        print("  ·", s)

    if "--einzeldatei" in sys.argv:
        einzel = einzeldatei()
        print(f"Einzeldatei: {einzel} "
              f"({os.path.getsize(einzel)/1024:.0f} kB)")

    if "--brotli" in sys.argv or os.environ.get("CENTRIC_WEBSITE_BROTLI") == "1":
        _brotli_vorkomprimieren(OUT)


_BROTLI_ENDUNGEN = (".html", ".css", ".js", ".svg", ".xml", ".webmanifest", ".txt")
_BROTLI_NODE_SKRIPT = (
    'const fs=require("node:fs"),p=require("node:path"),z=require("node:zlib");'
    'if(typeof z.brotliCompressSync!=="function")process.exit(2);'
    'const root=process.argv[1],exts=new Set([".html",".css",".js",".svg",".xml",".webmanifest",".txt"]);'
    'const list=[];'
    'const walk=(d)=>{for(const e of fs.readdirSync(d,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){'
    'const f=p.join(d,e.name);if(e.isDirectory())walk(f);else if(e.isFile()&&!e.name.endsWith(".br")&&exts.has(p.extname(e.name)))list.push(f);}};'
    'walk(root);let n=0;'
    'for(const f of list){const raw=fs.readFileSync(f);'
    'const br=z.brotliCompressSync(raw,{params:{[z.constants.BROTLI_PARAM_QUALITY]:z.constants.BROTLI_MAX_QUALITY,[z.constants.BROTLI_PARAM_SIZE_HINT]:raw.length}});'
    'if(br.length<raw.length){fs.writeFileSync(f+".br",br);n++;}}'
    'console.log("Brotli-Vorkomprimierung (node:zlib): "+n+" .br-Dateien erzeugt");'
)


def _brotli_dateien(ziel_ordner):
    gefunden = []
    for wurzel, ordner, dateien in os.walk(ziel_ordner):
        ordner.sort()
        for name in sorted(dateien):
            if not name.endswith(".br") and name.endswith(_BROTLI_ENDUNGEN):
                gefunden.append(os.path.join(wurzel, name))
    return gefunden


def _brotli_vorkomprimieren(ziel_ordner):
    """Erzeugt deterministische .br-Zwillinge (Q11) mit Python brotli oder Node node:zlib; fällt sauber zurück."""
    if os.environ.get("CENTRIC_BROTLI_OHNE_PYTHON") != "1":
        try:
            br_mod = __import__("brotli")
        except ImportError:
            br_mod = None
        if br_mod is not None and hasattr(br_mod, "compress"):
            anzahl = 0
            for pfad in _brotli_dateien(ziel_ordner):
                with open(pfad, "rb") as ein:
                    roh = ein.read()
                komp = br_mod.compress(roh, quality=11)
                if len(komp) < len(roh):
                    with open(pfad + ".br", "wb") as aus:
                        aus.write(komp)
                    anzahl += 1
            print(f"Brotli-Vorkomprimierung (python-brotli): {anzahl} .br-Dateien erzeugt")
            return anzahl

    node_kandidat = os.environ.get("CENTRIC_BROTLI_NODE", "").strip()
    if node_kandidat:
        node_pfad = node_kandidat if os.path.isfile(node_kandidat) and os.access(node_kandidat, os.X_OK) else shutil.which(node_kandidat)
    else:
        node_pfad = shutil.which("node")
    if node_pfad:
        try:
            rc = os.spawnv(os.P_WAIT, node_pfad, [node_pfad, "-e", _BROTLI_NODE_SKRIPT, ziel_ordner])
            if rc == 0:
                return sum(1 for _, _, ds in os.walk(ziel_ordner) for n in ds if n.endswith(".br"))
        except OSError:
            pass

    print("Brotli-Vorkomprimierung übersprungen: weder Python-Modul brotli noch Node zlib.brotliCompressSync verfügbar.")
    return 0


if __name__ == "__main__":
    main()
