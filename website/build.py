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
# „Grenzen der Umsetzung“): Die Website zeigt die Beträge der Quelle mit ihrem
# Stufenhinweis. Solange ein Block nicht „buchbar“ ist, trägt jeder Betrag
# sichtbar die Kennzeichnung „<Stufe> – noch nicht buchbar“ und den Hinweis der
# Quelle, damit nichts wie ein buchbares Angebot wirkt. Intelligence und das
# Credit-Paket stehen nicht in preise.json und erscheinen nicht.
# Fail-closed (W14): Fehlt ein Block oder trägt er eine unbekannte Stufe, bricht
# der Bau mit Fehler ab (rc ≠ 0) — eine Seite mit erratener Stufe geht nicht
# hinaus. Ein fehlender oder ungültiger Betrag erscheint nicht.
# ════════════════════════════════════════════════════════════════════════════
with open(os.path.join(QUELLE, "preise.json"), encoding="utf-8") as _datei:
    PREISQUELLE = json.load(_datei)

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
    """„Technisch verfügbar – noch nicht buchbar“ usw.; leer nur für einen buchbaren Block."""
    if buchbar(b):
        return ""
    st = stufe_von(b)
    return f"{st[0].upper()}{st[1:]} – noch nicht buchbar"


def hinweis(b):
    """Hinweistext der Quelle (nur, solange der Block nicht buchbar ist)."""
    if buchbar(b):
        return ""
    h = b.get("hinweis")
    return h if isinstance(h, str) and h else "Noch nicht buchbar."


def kennz_html(b, klasse="stufen-kennz"):
    """Die sichtbare Kennzeichnung eines Betrags — leer für einen buchbaren Block. Der Hinweistext der Quelle steht
    nicht an jedem Betrag, sondern einmal je Seite (hinweis_satz), damit der Stand nicht doppelt dasteht."""
    if buchbar(b):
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
    return f"{n:g} €"


TARIFE = block("tarife")
STAFFEL = block("standortStaffel")
PLANER_BLOCK = block("zusatzPlaner")
INDIVIDUELL = block("individuellAb")
TARIF_KENNZ = kennzeichnung(TARIFE)

# Kurztext je Stufe (Werbung, keine Zahl); Kontingente und Leistungen aus der Quelle.
CLAIMS = {
    "basis": "Eine Planung, ein Standort. Für den Betrieb, der an einem Ort arbeitet.",
    "pro": "Der Regelfall: mehrere Planende, geprüfte Arbeitszeit, Lohnübergabe.",
    "enterprise": "Verteilte Betriebe, Auftraggeber-Nachweise, Auftragsverarbeitung.",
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
         bl_inkl=zahl(t.get("kostenloseBetriebsleiter")) or 0,
         claim=CLAIMS.get(t["id"], ""),
         leistungen=[leistungszeile(z) for z in PREISQUELLE.get("leistungen", {}).get(t["id"], [])])
    for t in TARIFE.get("liste", [])
]

# Zusätzliche Standorte, gestaffelt nach ihrer eigenen Größe: (bis, zuschlag, label);
# bis=None heißt „und darüber". Leer in Preisversion 2026-12-19 (keine Standortpauschalen).
STANDORT_BAENDER = [(z.get("bis"), zahl(z.get("zuschlag")), z["label"]) for z in STAFFEL.get("liste", [])]

# Ein Planer-Zugang über dem Kontingent.
ZUSATZ_PLANER = zahl(PLANER_BLOCK.get("preis"))

# Ab hier individuelles Angebot, „ab" heißt ≥. Schwellen, keine Beträge.
KONTAKT_AB_PLANER = zahl(INDIVIDUELL.get("planer"))
KONTAKT_AB_STANDORTE = zahl(INDIVIDUELL.get("standorte"))
KONTAKT_AB_MITARBEITER = zahl(INDIVIDUELL.get("aktiveMitarbeiter"))
KONTAKT_AB_ZUSCHLAGSSTANDORTE = zahl(INDIVIDUELL.get("zuschlagspflichtigeStandorte"))

# Der Rechner braucht jede Zahl, mit der er rechnet; fehlt eine, steht dort nur der Hinweis.
_HAT_GRENZEN = (KONTAKT_AB_STANDORTE is not None and KONTAKT_AB_MITARBEITER is not None)
_HAT_STAFFEL = (bool(STANDORT_BAENDER) and all(z is not None for _, z, _l in STANDORT_BAENDER)
                and KONTAKT_AB_ZUSCHLAGSSTANDORTE is not None)
RECHNER_AN = (bool(STUFEN) and all(x["grund"] is not None for x in STUFEN)
              and (_HAT_GRENZEN or _HAT_STAFFEL)
              and ZUSATZ_PLANER is not None
              and KONTAKT_AB_PLANER is not None)
# Kennzeichnung des Rechners: die „schwächste“ Stufe der Blöcke, mit denen er rechnet.
_RB = [TARIFE, STAFFEL, PLANER_BLOCK]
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
    return f"+ {euro(pr)} je Monat und Betrieb" + (f" · {k}" if k else "")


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
    "bereichsplan": "„Wachabteilung“ ist die Bezeichnung der Einheit im Rettungsdienst; eine eigene "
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
        return "Buchbar" if buchbar(TARIFE) else "Geplantes Angebot (Online-Buchung deaktiviert)"
    return PAKET_TESTBETRIEB if paket_im_testbetrieb(p) else PAKET_VORB


def _paket_stand_satz():
    """Stand aller Pakete in einem Satz für Übersichten; uneinheitlich = vorsichtig „In Vorbereitung“."""
    staende = {paket_stand(dict(id=i)) for i in PAKET_DATEN} or {PAKET_VORB}
    return staende.pop() if len(staende) == 1 else PAKET_VORB


_PAKET_FREI = any(paket_buchbar(dict(id=i)) for i in PAKET_DATEN)
PAKET_STAND_SATZ = _paket_stand_satz()
_ENTERPRISE = next((x for x in STUFEN if x["id"] == "enterprise"), None)
_N_INKL = _ENTERPRISE["pakete_frei"] if _ENTERPRISE else 0
PAKET_HINWEIS_ENTERPRISE = (
    (f"Im Tarif Enterprise {'ist ein Branchenpaket' if _N_INKL == 1 else f'sind {_N_INKL} Branchenpakete'} "
     "nach Wahl enthalten.") if _PAKET_FREI and _N_INKL
    else "Die Branchenpakete sind noch nicht buchbar. "
         "Ein genannter Betrag ist der Preis der Anwendung mit seiner Stufe, kein Angebot; "
         "gebucht werden kann ein Paket erst, wenn es freigegeben und buchbar ist.")


# Weitere Konditionen (Rabatte, Einrichtung, Testbetrieb) — Zeilen nur aus vorhandenen Zahlen.
def konditionen_zeilen():
    z = []
    r = block("rabatte")
    jv = zahl(r.get("jahresvorauszahlungProzent"))
    if jv is not None:
        z.append((r, "Jahresvorauszahlung", f"{jv:g} % Nachlass auf die rabattfähigen Bestandteile (Grundtarif, Planer, Standorte, Branchenpakete)"))
    pi = r.get("pilot") if isinstance(r.get("pilot"), dict) else {}
    pp, pm = zahl(pi.get("prozent")), zahl(pi.get("monate"))
    if pp is not None and pm is not None:
        z.append((r, "Pilotbetrieb", f"{pp:g} % Nachlass für {pm:g} Monate"
                  + ("; nicht mit anderen Nachlässen kombinierbar" if r.get("kumulierbar") is False else "")))
    e = block("einrichtung")
    es, ep = zahl(e.get("selbst")), zahl(e.get("persoenlichAb"))
    if es is not None:
        z.append((e, "Einrichtung durch den Betrieb selbst", euro(es)))
    if ep is not None:
        z.append((e, "Persönliche Einrichtung", f"ab {euro(ep)}"))
    if isinstance(e.get("migration"), str) and e.get("migration"):
        z.append((e, "Datenübernahme", e["migration"]))
    t = block("testbetrieb")
    tt, tk = zahl(t.get("tage")), zahl(t.get("kosten"))
    if tt is not None and tk is not None:
        z.append((t, "Testbetrieb", f"{tt:g} Tage, {euro(tk)}"
                  + (", ohne Zahlungsdaten" if t.get("zahlungsdaten") is False else "")
                  + (", endet ohne automatische Verlängerung" if t.get("automatischeVerlaengerung") is False else "")))
    return z


def testbetrieb_satz():
    """Der Testbetrieb wie in der Konditionen-Tabelle (W14: FAQ angleichen) — aus der Quelle, gekennzeichnet."""
    t = block("testbetrieb")
    tt, tk = zahl(t.get("tage")), zahl(t.get("kosten"))
    if tt is None or tk is None:
        return "Einen Testzugang fragen Sie über das Kontaktformular an."
    # Betreiber 08.12.2026 (RECHT-1): Testbetriebe nur mit erfundenen Daten.
    return (f"Der Testbetrieb: {tt:g} Tage, {euro(tk)}"
            + (", ohne Zahlungsdaten" if t.get("zahlungsdaten") is False else "")
            + (", endet ohne automatische Verlängerung" if t.get("automatischeVerlaengerung") is False else "")
            + (f" ({kennzeichnung(t)})." if kennzeichnung(t) else ".")
            + " Bitte nur mit erfundenen Daten nutzen.")


def einrichtung_satz():
    """Die Einrichtung wie in der Konditionen-Tabelle (P-6) — aus der Quelle, gekennzeichnet."""
    e = block("einrichtung")
    es, ep = zahl(e.get("selbst")), zahl(e.get("persoenlichAb"))
    if es is None or ep is None:
        return "Die Konditionen der Einrichtung stehen in der Konditionentabelle."
    return (f"Einrichtung durch den Betrieb selbst: {euro(es)}. Persönliche Einrichtung: ab {euro(ep)}"
            + (f"; Datenübernahme {e['migration']}" if isinstance(e.get("migration"), str) and e.get("migration") else "")
            + (f" ({kennzeichnung(e)})." if kennzeichnung(e) else "."))


def mehrzahl(n, eins, viele):
    """„1 Standort", aber „2 Standorte" — Kontingente stehen oft bei eins."""
    return f"{n} {eins if n == 1 else viele}"

PAKETE = [
    # Kurztext je Paket für Übersichten; der vollständige Umfang kommt aus der Registry (paket_module).
    dict(id="sicherheit", name="Sicherheitsdienst",
         kurz="Objektbezogene Posten, Wachbuch und Objektbericht für den Auftraggeber."),
    dict(id="pflege", name="Pflege",
         kurz="Bereichs- und Wachabteilungsplanung, Pflegequalifikationen; Übergabeprotokoll."),
    dict(id="klinik", name="Klinik",
         kurz="Enthält das Paket Pflege ohne Doppelberechnung (Bereichs- und Wachabteilungsplanung, Pflegequalifikationen); "
              "dazu Bereitschaftsdienst und Rufbereitschaft mit Anrechnung, geteilte Dienste, Funktionsdienste, Rotationen; "
              "Übergabeprotokoll."),
    dict(id="industrie", name="Industrie und Anlagen",
         kurz="Anlagenbindung, Maschinenqualifikationen, Kontischichtmodelle mit Stufenversatz."),
]


def _namen_liste(namen):
    """Lesbare Aufzählung; vermeidet doppeltes „und“, wenn ein Name bereits „und“ enthält."""
    if not namen:
        return ""
    if len(namen) == 1:
        return namen[0]
    if any(" und " in n for n in namen):
        return ", ".join(namen)
    return ", ".join(namen[:-1]) + " und " + namen[-1]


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
    on = _namen_liste([p["name"] for p in offen])
    fv = "ist" if len(frei) == 1 else "sind"
    ov = "ist" if len(offen) == 1 else "sind"
    return f"{fn} {fv} buchbar; {on} {ov} noch nicht buchbar."


def paket_status_meta():
    """Kompakter Statussatz für Meta-Beschreibungen (≤ 300 Zeichen)."""
    frei, offen = _paket_gruppen()
    if not frei:
        return "Branchenpakete sind noch nicht buchbar."
    if not offen:
        return "Alle Branchenpakete sind buchbar." if buchbar(TARIFE) else "Geplantes Angebot zum Kundenstart."
    return f"Pakete: {len(frei)} buchbar ({_namen_liste([p['name'] for p in frei])}), {len(offen)} noch nicht buchbar."


def paket_stand_satz():
    """Stand aller Pakete in einem Satz für Übersichten; bei Teilfreigabe klar getrennt."""
    staende = {paket_stand(p) for p in PAKETE} or {PAKET_VORB}
    if len(staende) == 1:
        return staende.pop()
    frei, offen = _paket_gruppen()
    if frei and offen:
        fn = _namen_liste([p["name"] for p in frei])
        on = _namen_liste([p["name"] for p in offen])
        offen_staende = {paket_stand(p) for p in offen}
        osatz = offen_staende.pop() if len(offen_staende) == 1 else PAKET_VORB
        return f"Buchbar: {fn}. {osatz}: {on}"
    return PAKET_VORB


def paket_hinweis_enterprise():
    frei, offen = _paket_gruppen()
    if not (frei and _N_INKL):
        return PAKET_HINWEIS_ENTERPRISE
    satz = (f"Im Tarif Enterprise {'ist ein Branchenpaket' if _N_INKL == 1 else f'sind {_N_INKL} Branchenpakete'} "
            "nach Wahl enthalten.")
    if not offen:
        return satz
    return (f"{satz} Aktuell buchbar: {_namen_liste([p['name'] for p in frei])}; "
            f"noch nicht buchbar: {_namen_liste([p['name'] for p in offen])}.")


def paket_branchen_einleitung():
    frei, offen = _paket_gruppen()
    if not frei:
        return ("Die Branchenpakete sind noch nicht buchbar: "
                "Ein genannter Betrag ist der Preis der Anwendung mit seiner Stufe, kein Angebot; gebucht "
                "werden kann ein Paket erst, wenn es freigegeben und buchbar ist.")
    if not offen:
        if buchbar(TARIFE):
            return "Alle Branchenpakete sind buchbar."
        return ("Die vier Branchenpakete sind Teil des geplanten Angebots zum Kundenstart "
                "(kostenpflichtige Online-Buchung ist derzeit deaktiviert). Klinik enthält Pflege ohne Doppelberechnung.")
    return (f"{paket_status_kurz()} Für noch nicht buchbare Pakete gilt: "
            "Ein genannter Betrag ist der Preis der Anwendung mit seiner Stufe, kein Angebot; gebucht "
            "werden kann ein Paket erst, wenn es freigegeben und buchbar ist.")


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
        return ("Branchenpakete für Sicherheitsdienst, Pflege, Klinik sowie Industrie und Anlagen. "
                "Ein Rechenkern, fachliche Erweiterungen darüber.")
    return (f"Branchenpakete für Sicherheitsdienst, Pflege, Klinik sowie Industrie und Anlagen: "
            f"{paket_status_kurz()} Ein Rechenkern, fachliche Erweiterungen darüber.")


def paket_rechner_satz():
    frei, offen = _paket_gruppen()
    if not frei:
        return "Branchenpakete sind noch nicht buchbar und nicht Teil der Rechnung."
    if not offen:
        if buchbar(TARIFE):
            return "Buchbare Branchenpakete sind im Rechner wählbar und werden je Betrieb hinzugerechnet."
        return "Branchenpakete sind als geplantes Angebot im Rechner wählbar (Klinik enthält Pflege ohne Doppelberechnung)."
    return (f"Buchbar und im Rechner wählbar: {_namen_liste([p['name'] for p in frei])}. "
            f"Noch nicht buchbar und nicht Teil der Rechnung: {_namen_liste([p['name'] for p in offen])}.")


def paket_abrechnung_zusatz():
    frei, offen = _paket_gruppen()
    if not frei:
        return "noch nicht buchbar"
    if not offen:
        return "sofern gebucht" if buchbar(TARIFE) else "geplantes Angebot zum Kundenstart"
    return (f"buchbar: {_namen_liste([p['name'] for p in frei])}; "
            f"noch nicht buchbar: {_namen_liste([p['name'] for p in offen])}")


def paket_zahlen_text():
    frei, offen = _paket_gruppen()
    if not frei:
        return "Branchenpakete auf einem gemeinsamen Rechenkern, noch nicht buchbar"
    if not offen:
        return ("Branchenpakete auf einem gemeinsamen Rechenkern"
                if buchbar(TARIFE)
                else "Branchenpakete auf einem gemeinsamen Rechenkern (geplantes Angebot zum Kundenstart)")
    return (f"Branchenpakete auf einem gemeinsamen Rechenkern "
            f"({len(frei)} buchbar, {len(offen)} noch nicht buchbar)")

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
    "kalender": '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M8 14h2m4 0h2m-8 3h2"/>',
    "zurueck": '<path d="m15 6-6 6 6 6"/>',
    "weiter": '<path d="m9 6 6 6-6 6"/>',
    "pfeil": '<path d="M4 12h16m-7-7 7 7-7 7"/>',
    "rotation": '<path d="M3 10a9 9 0 0 1 15-5l3 3m0-5v5h-5m5 6a9 9 0 0 1-15 5l-3-3m0 5v-5h5"/>',
    "team": '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20v-1a6.5 5 0 0 1 13 0v1M16 5a3.5 3.5 0 0 1 0 6.5M18 15a5 5 0 0 1 3.5 5"/>',
    "antrag": '<rect x="5" y="4.5" width="14" height="17" rx="2.5"/><rect x="9" y="2.5" width="6" height="4" rx="1"/><path d="m9 14 2 2 4-5"/>',
    "haken": '<path d="m5 12 4 4L19 6"/>',
    "warnung": '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 10v4m0 3v.2"/>',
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
        for w, t in (("-3650", "−10 Jahre"), ("-28", "−4 Wochen"), ("jahreswechsel", "Zum Jahreswechsel"),
                     ("28", "+4 Wochen"), ("3650", "+10 Jahre"), ("heute", "Heute")))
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


def plan_strip(days=28, w=520, dark=False):
    """Der ausgerollte Plan: sechs Gruppen, ein Versatz von vier Tagen.

    Die Marken tragen Klassen statt fester Farben — so nimmt der Bogen die
    Werte der Fläche an, auf der er liegt (Nacht oder Papier).
    Je Klasse wird ein einzelnes <path>-Element erzeugt statt 144 <rect>-Knoten.
    """
    pitch, rp, mh, mw = w / days, 22.0, 15.0, 9.2
    r = mw / 2
    s = mh - mw
    h = rp * GROUPS + 8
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
    o = [f'<svg class="plan-svg" viewBox="0 0 {w} {h:.0f}" width="100%" role="img" '
         f'aria-label="Schichtplan: sechs Gruppen, jede um vier Tage versetzt">']
    for k in reihenfolge:
        o.append(f'<path class="{k}" d="{"".join(pfade[k])}"/>')
    o.append("</svg>")
    return "".join(o)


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
               ("kontakt.html#support", "Support"), ("sicherheit.html#av", "AV-Vertrag"),
               ("wissen.html", "Leitfäden")]),
    ("Rechtliches", [("impressum.html", "Impressum"), ("datenschutz.html", "Datenschutz"),
                     ("agb.html", "AGB"), ("barrierefreiheit.html", "Barrierefreiheit"),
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

# Sachlicher Hinweis vor der Markteinführung — auf jeder Seite unter dem Kopf.
HINWEIS_VORABFASSUNG = ("<strong>Geplantes Angebot zum Kundenstart:</strong> Kostenpflichtige Online-Buchung "
                        "ist derzeit deaktiviert. Die Preisangaben dienen der Vorabinformation vor Vertragsschluss.")

THEMA_KNOPF = ('<button class="thema-knopf" id="thema-knopf" type="button" hidden '
               'aria-label="Darstellung: wie System">'
               # Drei Zeichen, eines sichtbar (style.css): Halbkreis = wie System, Sonne = hell, Mond = dunkel.
               '<svg class="tk-system" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
               '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.8"/>'
               '<path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>'
               '<svg class="tk-hell" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
               '<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/>'
               '<path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8'
               'M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" stroke="currentColor" stroke-width="1.8" '
               'stroke-linecap="round"/></svg>'
               '<svg class="tk-dunkel" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
               '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" fill="none" stroke="currentColor" '
               'stroke-width="1.8" stroke-linejoin="round"/></svg></button>')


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
        <address class="fuss-adr">Rinat Schmidt<br>Berliner Straße 49<br>64839 Münster<br>
           <a href="mailto:info@centric-dienstplanung.de">info@centric-dienstplanung.de</a></address>
      </div>
      <div class="fuss-spalten">{cols}</div>
    </div>
    <div class="fuss-unten">
      <p>© 2026 Rinat Schmidt</p>
      <p>Ohne Tracker, ohne Werbe-Cookies, Server in der EU.</p>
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
        f'<meta property="og:image:width" content="1200">'
        f'<meta property="og:image:height" content="630">'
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
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{desc}">
<meta name="twitter:image" content="{WEBSITE}/assets/vorschau.png">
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

<main id="inhalt">
{body}
</main>

{fuss_markup(fuss_spalten())}

<script src="assets/site.js" defer></script>
<script src="assets/optik.js" defer></script>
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

# Die drei Regler des Preisrechners — dieselben drei Größen wie im
# Rechner der Anwendung. Planer-Zugänge und Standorte in ganzen
# Schritten; die Personenzahl in Fünferschritten, damit die Bandgrenzen
# bei 15, 40, 80 und 150 auf einer Raste liegen.
RINGE = [
    dict(id="planer", titel="Planer-Zugänge", einheit="Zugänge", einzahl="Zugang",
         min=1, max=20, schritt=1, wert=1),
    dict(id="standorte", titel="Standorte", einheit="Standorte", einzahl="Standort",
         min=1, max=30, schritt=1, wert=3),
    dict(id="personen", titel="Personen je Standort", einheit="Personen", einzahl="Person",
         min=5, max=300, schritt=5, wert=45),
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
    """Branchenpakete als Schalter — nur Pakete im Zustand 5. Wenn keines buchbar ist,
    steht an dieser Stelle der Hinweis „noch nicht buchbar“, kein Schalter, kein Preis.
    Bei Teilfreigabe erscheinen die buchbaren Pakete als Schalter und die übrigen als Hinweis."""
    o = []
    offen = []
    for p in PAKETE:
        if not paket_buchbar(p):
            offen.append(p["name"])
            continue
        o.append(
            f'<label class="check"><input type="checkbox" name="paket" '
            f'value="{p["id"]}" data-preis="{paket_preis(p)}">'
            f'<span class="check-feld"><b>{p["name"]}</b>'
            f'<em>+{euro(paket_preis(p))}</em></span></label>')
    if not o:
        return ('<p class="klein">Branchenpakete: noch nicht buchbar. '
                'Sie sind im Preisrechner nicht w\u00e4hlbar und nicht Teil der Rechnung.</p>')
    rest = (f'<p class="klein">Noch nicht buchbar und nicht im Preisrechner w\u00e4hlbar: '
            f'{_namen_liste(offen)}.</p>' if offen else "")
    return f'<div class="checks">{"".join(o)}</div>{rest}'


TEASER_STUFEN = (" · ".join(f'{x["name"]} {euro(x["grund"])}' for x in STUFEN if x["grund"] is not None)
                 + " je Monat für den Betrieb" + (f" ({TARIF_KENNZ})" if TARIF_KENNZ else ""))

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
      <p class="lead">CENTRIC speichert Zyklus und Startpunkt jeder Gruppe und rechnet daraus
        jeden Tag, vorwärts wie rückwärts.</p>
      <div class="hero-akt">
        <a class="btn btn-primary btn-gross" href="kontakt.html#demo">Vorführung anfragen</a>
        <a class="link-pfeil" href="funktionen.html">Funktionen ansehen</a>
      </div>
    </div>
    <div class="hero-branchen">
      <p class="hb-titel">Ein Rechenkern, vier Branchenpakete</p>
      <ul>{"".join(f'<li><a href="branchen.html#{p["id"]}">{p["name"]}</a><span>{re.sub(r"\s*\([^)]*\)", "", p["kurz"].split(";")[0]).split(",")[0]}</span></li>' for p in PAKETE)}</ul>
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

{sect(kopfzeile("Branchen", "Ein Rechenkern, vier Fachpakete",
                "Was eine Branche zusätzlich braucht, kommt als Paket. "
                + paket_status_kurz() + " Bewusst grob geschnitten: "
                f"{len(PAKETE)} Pakete statt fünfzig einzelner Schalter.") +
      '<ul class="pakete-liste">' + "".join(
          f'<li><h3><a href="branchen.html#{p["id"]}">{p["name"]}</a></h3><p>{p["kurz"]}</p>'
          + (f'<p class="pl-preis"><span class="pl-betrag">+ {euro(paket_preis(p))}</span>'
             f'<span class="pl-kennz">je Monat und Betrieb</span>'
             f'<span class="pl-kennz pl-stufe">{paket_kennz(p) or ("Buchbar" if buchbar(TARIFE) else "Geplantes Angebot")}</span></p>'
             if paket_preis(p) is not None else f'<p class="pl-preis"><span class="pl-kennz">{PAKET_VORB}</span></p>')
          + '</li>'
          for p in PAKETE) + "</ul>" + f'<p class="pl-stand">Stand der Pakete: {paket_stand_satz()}.</p>',
      "", "branchen-start")}

{sect(f'''<div class="split split-preis">
  <div>
    <h2>Klare Standardtarife ohne Standortpauschalen.</h2>
    <p class="lead">Der Tarif richtet sich nach Standorten, aktiven Beschäftigten und
      Planer-Zugängen — der erste Betriebsleiter ist zusätzlich inklusive. Nachlässe,
      Einrichtung und Testbetrieb stehen auf der Preisseite.</p>
    <ul class="tick">
      <li>Keine zusätzlichen Standortpauschalen innerhalb der Standardtarife</li>
      <li>Geplantes Angebot zum Kundenstart: kostenpflichtige Online-Buchung ist deaktiviert</li>
    </ul>
    <a class="link-pfeil" href="preise.html">Preise und Rechner</a>
  </div>
  <div class="preis-teaser">
    {"".join(f'<div class="pt-zeile"><span class="pt-name">{s["name"]}</span><span class="pt-preis">'
             f'{euro(s["grund"]) if s["grund"] is not None else ""}'
             f'{f" <small class=\"pt-kennz\">{TARIF_KENNZ}</small>" if TARIF_KENNZ and s["grund"] is not None else ""}'
             f'</span><span class="pt-bis">'
             f'{mehrzahl(s["planer_inkl"], "Planer", "Planer")}, '
             f'{mehrzahl(s["standorte_inkl"], "Standort", "Standorte")}'
             + (f', bis {int(s["max_ma"])} MA' if s.get("max_ma") is not None else "")
             + '</span></div>' for s in STUFEN)}
    <p class="klein">Je Monat und Betrieb, zuzüglich Umsatzsteuer. {hinweis(TARIFE)}</p>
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
    "Branchen", "Ein Rechenkern, vier Fachpakete",
    "Der Kern ist für alle Betriebe derselbe: Schichtplanung, Anträge, Zeiten, "
    "Stundenkonten, Qualifikationen, Auswertungen. Was darüber hinaus fachlich nötig ist, "
    "kommt als Paket. " + paket_branchen_einleitung()
    + (" Modulstatus: vorläufig — fachliche Abnahme offen."
       if any(m.get("status") == "vorlaeufig" for p in PAKETE for m in paket_module(p)) else ""), tag="h1")
    + hinweis_satz(*[paket_info(p["id"]) for p in PAKETE], vorne=paket_branchen_preise_vorne()), "sect-titel")]


def paket_preis_html(p):
    """Zeile aus paket_status(): Betrag hervorgehoben, Kennzeichnung klein darunter (ein Absatz, ein Satz)."""
    betrag, _, kz = paket_status(p).partition(" · ")
    zahl, _, rest = betrag.partition(" je ")
    rest = f"je {rest}" if rest else ""
    return (f'<p class="paket-preis"><span class="pp-zeile"><span class="pp-betrag">Paketpreis {zahl}</span>'
            f'<span class="pp-einheit"> {rest}</span></span><span class="pp-rest">{kz}</span></p>')


def paket_abschnitt(i, p):
    """Ein Paket: Name, Preis mit Kennzeichnung, Stand, Umfang aus der Registry, Auszug eines Plans."""
    mods = paket_module(p)
    umfang = ("".join(
        f'<div><dt>{m.get("name", "")}</dt><dd>{m.get("beschreibung", "")}'
        + (f' {MODUL_ZUSATZ[m["id"]]}' if m.get("id") in MODUL_ZUSATZ else "")
        + (' (vorläufig)' if m.get("status") == "vorlaeufig" else "")
        + '</dd></div>'
        for m in mods))
    v = paket_verfuegbar(p)
    stand = paket_stand(p)
    return sect(f'''<div class="paket">
  <div class="paket-kopf">
    <h2>{p["name"]}</h2>
    {paket_preis_html(p)}
    <p class="paket-stand">{stand}.</p>
  </div>
  <div class="paket-umfang">
    <p class="lead">{p["kurz"]}</p>
    {f'<p>Dazu im Paket: {v}</p>' if v else ""}
    {f'<dl class="module">{umfang}</dl>' if umfang else ""}
  </div>
  <figure class="paket-bild">
    <figcaption><span>Auszug, 24 Tage</span></figcaption>
    {plan_strip(24, 480, dark=False)}
    <ul class="plan-fuss" aria-label="Legende"><li><i class="pt f"></i> Früh</li><li><i class="pt s"></i> Spät</li>
      <li><i class="pt n"></i> Nacht</li><li><i class="pt o"></i> frei</li></ul>
  </figure>
</div>''', "sect-hell" if i % 2 else "", p["id"])


for i, p in enumerate(PAKETE):
    branchen_body.append(paket_abschnitt(i, p))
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
# Die Preisliste ist eine Liste — also wird sie als Tafel gesetzt, Spalte je
# Stufe, Haarlinien dazwischen, Ziffern in der Festbreitenschrift.
def tarif_tafel():
    """Je Stufe: Name, Monatspreis, enthaltene Planer und Standorte, die Kennzeichnung des Betrags (klein),
    Leistungen, Weiterleitung. Der Hinweistext der Quelle steht einmal unter der Tafel statt dreimal."""
    kz = kennzeichnung(TARIFE)
    sp = "".join(
        f'<div class="tf-sp{" tf-sp-mitte" if s["id"] == "pro" else ""}">'
        f'<h2 class="tf-name">{s["name"]}</h2>'
        + (f'<p class="tf-preis"><b>{s["grund"]:g}</b><span>€ je Monat<br>für den Betrieb</span></p>'
           if s["grund"] is not None else "")
        + (f'<p class="tf-hinweis"><strong>{kz}</strong></p>' if kz else "")
        + f'<p class="tf-umfang">{mehrzahl(s["planer_inkl"], "Planer-Zugang", "Planer-Zugänge")}'
        f' und {mehrzahl(s["standorte_inkl"], "Standort", "Standorte")}'
        + (f', bis {int(s["max_ma"])} aktive MA' if s.get("max_ma") is not None else "")
        + (f' (bei 2 St. max. {int(s["max_ma_pro_standort"])}/St.)' if s.get("max_ma_pro_standort") is not None else "")
        + (f' · {int(s["bl_inkl"])} Betriebsleiter zusätzlich frei' if s.get("bl_inkl") else "")
        + '</p>'
        f'<p class="tf-claim">{s["claim"]}</p>'
        f'<ul class="tick">{"".join(f"<li>{x}</li>" for x in s["leistungen"])}</ul>'
        f'<a class="btn {"btn-primary" if s["id"] == "pro" else ""} btn-voll" '
        f'href="kontakt.html?anliegen=angebot#demo">Angebot anfragen</a></div>'
        for s in STUFEN)
    unten = '<p class="klein tf-fuss">Alle Beträge je Monat und Betrieb, zuzüglich Umsatzsteuer.</p>'
    return f'<div class="tarif-tafel">{sp}</div>{unten}'

def rechner_abschnitt():
    """Der Preisrechner mit den Zahlen der Quelle. Solange Tarife, Planer-Pauschale oder Staffel nicht
    buchbar sind, heißt das Ergebnis „Geplanter Monatsbetrag“ und trägt Kennzeichnung und Hinweis."""
    if not RECHNER_AN:
        return sect(kopfzeile("Rechner", "Ihr Preis für Ihren Betrieb",
                              "Den Preisrechner zeigen wir, sobald alle Preise der Quelle vorliegen. "
                              + hinweis(RECHNER_BLOCK)) +
                    '<p><a class="btn btn-primary" href="kontakt.html?anliegen=angebot#demo">Angebot anfragen</a></p>',
                    "sect-hell", "rechner")
    return sect(f'''{kopfzeile("Rechner", "Was kostet CENTRIC für Ihren Betrieb?",
      "Dieselbe Rechnung wie in der Anwendung: passender Standardtarif nach Standorten, "
      "aktiven Beschäftigten und Planer-Zugängen — ohne zusätzliche Standortpauschalen. "
      + paket_rechner_satz())}
<div class="rechner">
  <form class="rechner-ein" id="preisrechner">
    <noscript><p class="klein">Der Preisrechner braucht JavaScript. Die Beträge stehen auf dieser Seite auch ohne ihn.</p></noscript>
    {ring_felder()}
    <fieldset class="feld feld-voll">
      <legend>Branchenpakete</legend>
      {paket_schalter()}
    </fieldset>
  </form>
  <aside class="rechner-aus dunkel" aria-live="polite"><div class="ra-innen">
    <p class="ra-lab">{"Monatsbetrag" if RECHNER_BUCHBAR else "Geplantes Angebot (Monatsnetto)"}</p>
    <p class="ra-stufe"><span id="stufe-praefix">Stufe </span><span id="stufe">Basis</span>, zuzüglich Umsatzsteuer</p>
    <p class="ra-summe"><span id="summe">—</span> <em>€</em></p>
    <dl class="ra-zeilen" id="zeilen"></dl>
    <p class="ra-kopf" id="jekopf"></p>
    {kennz_html(RECHNER_BLOCK, "ra-kennz")}
    <a class="btn btn-primary btn-voll" href="kontakt.html?anliegen=angebot#demo">Angebot anfragen</a>
  </div></aside>
</div>
<p class="klein">Vorgeschlagen wird der kleinste passende Standardtarif für Ihre Standorte,
aktiven Beschäftigten und Planer-Zugänge (erster Betriebsleiter zusätzlich inklusive).
Der Rechner nimmt alle Standorte gleich groß an; in der Anwendung wird jeder Standort einzeln
geprüft (Business bei 2 Standorten: höchstens 100 aktive Beschäftigte je Standort). Ab 501
aktiven Beschäftigten, 5 Standorten oder 16 gezählten Planern erstellen wir ein individuelles Angebot.</p>''', "sect-hell", "rechner")

def tarif_vorschau_abschnitt():
    """Geplantes Angebot zum Kundenstart aus tarife-vorschau.json (CENTRIC_TARIFVORSCHAU=1 oder --tarifvorschau).

    Gebunden an Preisversion 2026-12-19 (server/lib/preise.mjs / website/preise.json); Buchung bleibt deaktiviert.
    """
    if os.environ.get("CENTRIC_TARIFVORSCHAU") != "1" and "--tarifvorschau" not in sys.argv:
        return ""
    pfad = os.path.join(QUELLE, "tarife-vorschau.json")
    if not os.path.exists(pfad):
        return ""
    with open(pfad, encoding="utf-8") as _tv:
        daten = json.load(_tv)
    if daten.get("buchungAktiv") is not False:
        raise SystemExit("tarife-vorschau.json: buchungAktiv muss false sein (kostenpflichtige Online-Buchung ist deaktiviert)")
    esc = lambda t: str(t).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
    karten_html = []
    for t in daten.get("tarife", []):
        preis = zahl(t.get("grund"))
        if t.get("preisStatus") == "bestaetigt" and preis is not None:
            preis_zeile = f'<p class="vorschau-preis">{euro(preis)} <span>netto je Monat (bestätigt)</span></p>'
        elif preis is not None:
            preis_zeile = f'<p class="vorschau-preis">{euro(preis)} <span>Bestandswert — endgültiger Tarif noch offen</span></p>'
        else:
            preis_zeile = '<p class="vorschau-preis">offen <span>noch nicht festgelegt</span></p>'
        punkte = []
        if zahl(t.get("standorte")) is not None:
            punkte.append(mehrzahl(int(t["standorte"]), "Standort", "Standorte"))
        if zahl(t.get("aktiveMaMax")) is not None:
            punkte.append(f'bis {int(t["aktiveMaMax"])} aktive Mitarbeitende')
        if zahl(t.get("planerInklusive")) is not None:
            punkte.append(f'{int(t["planerInklusive"])} Planer inklusive')
        if zahl(t.get("betriebsleiterInklusive")) is not None:
            n_bl = int(t["betriebsleiterInklusive"])
            punkte.append(f'{mehrzahl(n_bl, "zusätzlicher Betriebsleiter", "zusätzliche Betriebsleiter")} inklusive (ohne Aufpreis)')
        if zahl(t.get("paketeInklusive")) is not None and int(t["paketeInklusive"]) > 0:
            punkte.append(f'{int(t["paketeInklusive"])} frei wählbare Inklusivpakete')
        if t.get("hinweis"):
            punkte.append(t["hinweis"])
        li = "".join(f"<li>{esc(p)}</li>" for p in punkte)
        karten_html.append(f'<article class="vorschau-karte"><h3>{esc(t["name"])}</h3>{preis_zeile}<ul class="vorschau-liste">{li}</ul></article>')
    buchung_text = esc(daten.get("buchungHinweis", "Kostenpflichtige Online-Buchung ist deaktiviert."))
    zp = zahl(daten.get("zusatzPlanerNetto"))
    zp_text = f"{euro(zp)} netto je zusätzlichem Planer und Monat" if zp is not None else ""
    staffel = daten.get("standortStaffel")
    staffel_text = ""
    if isinstance(staffel, list) and staffel:
        teile = []
        for s in staffel:
            z = zahl(s.get("zuschlag"))
            if z is not None and s.get("label"):
                teile.append(f'{s["label"]}: {euro(z)}')
        staffel_text = ", ".join(teile)
    jv_prozent = zahl(daten.get("jahresvorauszahlungProzent"))
    jv_text = daten.get("jahresvorauszahlungHinweis", "")
    if jv_prozent is not None and not jv_text:
        jv_text = f"{jv_prozent:g} % Nachlass bei Jahresvorauszahlung"
    gk_text = daten.get("grosskundenHinweis", "")
    meta_eintraege = (
        ("Zusatz-Planer", zp_text),
        ("Standortzuschläge", staffel_text),
        ("Jahresvorauszahlung", jv_text),
        ("Großkunden", gk_text),
    )
    meta = "".join(
        f"<p><strong>{lab}:</strong> {esc(txt)}</p>"
        for lab, txt in meta_eintraege if txt
    )
    return (
        '<section class="sect" id="tarifstruktur-vorschau" aria-labelledby="tv-titel">'
        '<div class="wrap"><div class="vorschau-band">'
        '<h2 id="tv-titel">Vorbereitete neue Tarifstruktur (Vorschau)</h2>'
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
            ma_t = f'bis {int(st["max_ma"])} aktive MA'
            if st.get("max_ma_pro_standort") is not None:
                ma_t += f' (bei 2 St. max. {int(st["max_ma_pro_standort"])}/St.)'
            zusatz.append(ma_t)
        zusatz.append(f'{st["planer_inkl"]} Planer')
        if st.get("pakete_frei"):
            zusatz.append(f'{st["pakete_frei"]} Branchenpakete nach Kundenwahl inklusive')
        return f'{st["name"]} ({euro(st["grund"])} netto/Monat{kz}, {", ".join(zusatz)})'
    teile = [_t(st) for st in STUFEN if st.get("grund") is not None]
    satz = (", ".join(teile[:-1]) + " und " + teile[-1]) if len(teile) > 1 else (teile[0] if teile else "")
    pkz = kennzeichnung(PLANER_BLOCK)
    pkz_t = f" · {pkz}" if pkz else ""
    zp = f' Zusatzplaner kosten {euro(ZUSATZ_PLANER)} netto/Monat{pkz_t}; der erste Betriebsleiter ist zusätzlich inklusive.' if ZUSATZ_PLANER is not None else ""
    return satz + "." + zp


def pakete_faq_satz():
    teile = []
    for p in PAKETE:
        pr = paket_preis(p)
        if pr is not None:
            extra = " (ohne Doppelberechnung von Pflege)" if p["id"] == "klinik" else ""
            pk = paket_kennz(p)
            pk_t = f" · {pk}" if pk else ""
            teile.append(f'{p["name"]} {euro(pr)}{pk_t}{extra}')
    return (", ".join(teile[:-1]) + " und " + teile[-1] + " netto/Monat.") if len(teile) > 1 else ""


def rabatte_faq_satz():
    r = block("rabatte")
    jv = zahl(r.get("jahresvorauszahlungProzent"))
    pi = r.get("pilot") if isinstance(r.get("pilot"), dict) else {}
    pp = zahl(pi.get("prozent"))
    teile = []
    if jv is not None:
        teile.append(f"Bei Jahresvorauszahlung gelten {jv:g} % Nachlass")
    if pp is not None:
        teile.append(f"für ausgewählte Pilotkunden {pp:g} %")
    return (", ".join(teile) + " — Rabatte werden nicht automatisch kombiniert.") if teile else ""


seiten["preise.html"] = dict(
    title="Preise — CENTRIC",
    desc=f"Klare Standardtarife ohne Standortpauschalen: {TEASER_STUFEN}. "
         + "Nachlässe, Einrichtung und Testbetrieb nach der Konditionentabelle. "
         + paket_status_meta(),
    body=f"""
{sect(kopfzeile("Preise", "Klare Standardtarife ohne Standortpauschalen.",
                "Geplantes Angebot zum Kundenstart (Preisversion " + PREISQUELLE.get("version", "2026-12-19") + "): "
                "Der Tarif richtet sich nach Standorten, aktiven Beschäftigten und Planer-Zugängen. "
                "Erster Betriebsleiter zusätzlich inklusive; keine zusätzlichen Standortpauschalen innerhalb der Standardtarife. "
                "Alle Preise zuzüglich Umsatzsteuer.", tag="h1")
      + hinweis_satz(TARIFE, STAFFEL, PLANER_BLOCK, RECHNER_BLOCK,
                     *[b for b, _w, _x in konditionen_zeilen()], *[paket_info(p["id"]) for p in PAKETE]),
      "sect-titel")}

{sect(tarif_tafel() +
      ('<p class="klein mitte"><strong>Geplantes Angebot zum Kundenstart.</strong> Kostenpflichtige '
       'Online-Buchung ist derzeit deaktiviert; abgerechnet wird erst nach Vertragsschluss.</p>')
      + 
      '<p class="klein mitte">Alle Standardtarife enthalten sämtliche zugehörigen Standorte ohne '
      'zusätzliche Standortpauschale. Zusatzplaner kosten '
      + (f'{euro(ZUSATZ_PLANER)} netto/Monat ({kennzeichnung(PLANER_BLOCK)})' if ZUSATZ_PLANER is not None and kennzeichnung(PLANER_BLOCK)
         else (f'{euro(ZUSATZ_PLANER)} netto/Monat' if ZUSATZ_PLANER is not None else "eine feste Pauschale"))
      + '; der erste Betriebsleiter ist zusätzlich inklusive.</p>')}

{tarif_vorschau_abschnitt()}

{rechner_abschnitt()}

{sect(f'''{kopfzeile("Standorte & Tarifgrenzen",
      "Keine zusätzlichen Standortpauschalen innerhalb der Standardtarife" if not STANDORT_BAENDER else "Nur was über dem Kontingent liegt — und nur nach eigener Größe",
      "Basis bis 1 Standort / 100 aktive Beschäftigte, Business bis 2 Standorte (1 Standort: bis 200 MA; 2 Standorte: höchstens 100 MA je Standort), Enterprise bis 4 Standorte / 500 aktive Beschäftigte gesamt." if not STANDORT_BAENDER else "Die größten Standorte zählen automatisch ins Kontingent; ausgewählt werden muss nichts.")}
{('<div class="tabelle-w" tabindex="0" role="region" aria-label="Tarifgrenzen, seitlich verschiebbar"><table class="tab">'
  '<thead><tr><th>Tarif</th><th>Standorte</th><th>Aktive Beschäftigte</th><th>Planer inkl.</th></tr></thead>'
  '<tbody>'
  + "".join(
      f'<tr><td><strong>{s["name"]}</strong></td>'
      f'<td>bis {s["standorte_inkl"]}</td>'
      f'<td>bis {int(s["max_ma"]) if s.get("max_ma") is not None else "—"}'
      + (f' (bei 2 St.: max. {int(s["max_ma_pro_standort"])}/St.)' if s.get("max_ma_pro_standort") is not None else "")
      + f'</td><td>{s["planer_inkl"]} (+{int(s["bl_inkl"])} BL)</td></tr>'
      for s in STUFEN
  )
  + f'<tr><td><strong>Individuelles Angebot</strong></td><td>ab {int(KONTAKT_AB_STANDORTE)}</td>'
  + f'<td>ab {int(KONTAKT_AB_MITARBEITER)}</td><td>ab {int(KONTAKT_AB_PLANER)} gezählte</td></tr>'
  '</tbody></table></div>')
 if not STANDORT_BAENDER else
 ('<div class="tabelle-w" tabindex="0" role="region" aria-label="Standortzuschlag, seitlich verschiebbar"><table class="tab">'
  '<thead><tr><th>Größe des zusätzlichen Standorts</th><th>Zuschlag je Monat</th><th>Stufe</th></tr></thead>'
  '<tbody>' + "".join(
      f"<tr><td>{lab}</td><td><strong>"
      + ((f"+ {euro(zu)}" if zu else euro(0)) if zu is not None else "nicht angegeben")
      + f"</strong></td><td>{kennzeichnung(STAFFEL) or 'buchbar'}</td></tr>"
      for _, zu, lab in STANDORT_BAENDER) + '</tbody></table></div>')}
<p class="klein">{
  f"Ein zusätzlicher Planer-Zugang kostet {euro(ZUSATZ_PLANER)} netto im Monat, unabhängig von der Betriebsgröße. Erster Betriebsleiter zusätzlich inklusive."
  if ZUSATZ_PLANER is not None else
  "Ein zusätzlicher Planer-Zugang kostet eine feste Pauschale, unabhängig von der Betriebsgröße."
}</p>
{kennz_html(PLANER_BLOCK)}''')}

{sect(f'''{kopfzeile("Konditionen", "Nachlässe, Einrichtung und Testbetrieb")}
<div class="tabelle-w" tabindex="0" role="region" aria-label="Konditionen, seitlich verschiebbar"><table class="tab tab-werte">
<thead><tr><th>Posten</th><th>Kondition</th><th>Stufe</th></tr></thead>
<tbody>{"".join(f"<tr><td>{was}</td><td><strong>{wert}</strong></td><td>{kennzeichnung(b) or 'buchbar'}</td></tr>"
               for b, was, wert in konditionen_zeilen())}</tbody>
</table></div>
<p class="klein">Was im Einzelfall gilt, steht im Vertrag.</p>''')}

{sect(f'''{kopfzeile("Pakete", "Branchenpakete: Preis je Paket",
      f"Stand der Pakete: {paket_stand_satz()}.")}
<div class="grid-4">{"".join(
    f'<article class="karte"><h3>{p["name"]}</h3>'
    + (f'<p class="tarif-preis klein-preis"><strong>+ {euro(paket_preis(p))}</strong>'
       f' <span>je Monat und Betrieb</span></p>' if paket_preis(p) is not None
       else f'<p class="preis-mini">{PAKET_VORB}</p>')
    + (kennz_html(paket_info(p["id"])) if not paket_buchbar(p) else "")
    + f'<p>{p["kurz"]}</p>'
    f'<a class="paket-verweis" href="branchen.html#{p["id"]}">Zum Paket</a></article>' for p in PAKETE)}</div>
<p class="klein">{paket_hinweis_enterprise()}</p>''', "sect-hell")}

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
      faq_liste([
          ("Wie setzt sich der Preis zusammen?",
           tarif_faq_satz()),
          ("Gibt es zusätzliche Standortpauschalen?",
           "Innerhalb der Standardtarife fallen keine zusätzlichen Standortpauschalen an. "
           + (f"Ab {int(KONTAKT_AB_STANDORTE)} Standorten, {int(KONTAKT_AB_MITARBEITER)} aktiven Beschäftigten oder {int(KONTAKT_AB_PLANER)} gezählten Planern erstellen wir ein individuelles Angebot."
              if KONTAKT_AB_STANDORTE is not None and KONTAKT_AB_MITARBEITER is not None and KONTAKT_AB_PLANER is not None else "")),
          ("Was gilt für die Branchenpakete?",
           pakete_faq_satz() + " " + paket_hinweis_enterprise() + " " + paket_status_kurz()),
          ("Welche Rabatte gibt es?",
           rabatte_faq_satz() + " Individuelle Großkunden- und Sonderrabatte vereinbaren wir direkt."),
          ("Wie funktionieren Tarifwechsel und Rückstufung?",
           "Ein Tarifwechsel greift frühestens zum Ersten des Folgemonats mit erneuter Stichtagsprüfung. "
           "Eine stille automatische Rückstufung findet nicht statt; eine Rückstufung in einen niedrigeren Tarif "
           "erfolgt nur auf ausdrückliche Anforderung zum Ersten des Folgemonats nach Stichtagsprüfung. "
           "Maßgeblich sind die jeweils im Vertrag vereinbarten Bedingungen."),
          ("Wie funktioniert die Jahresvorauszahlung?",
           "Bei vereinbarter Jahresvorauszahlung werden zwölf Monate im Voraus abgerechnet; der Nachlass ergibt sich "
           "aus der Konditionentabelle. Nach Ablauf der zwölf Monate läuft der Vertrag ohne erneute Jahresbindung "
           "monatlich zum regulären Monatspreis weiter, sofern keine Kündigung oder neue Jahresvereinbarung erfolgt."),
          ("Gibt es eine Mindestlaufzeit?",
           "Laufzeit und Kündigung werden individuell vereinbart. " + testbetrieb_satz() + " "
           "Geplantes Angebot zum Kundenstart — kostenpflichtige Online-Buchung ist derzeit deaktiviert."),
          ("Wie wird abgerechnet?",
           "Monatlich per Rechnung an den Betrieb (Überweisung), mit getrennt ausgewiesenen Posten für "
           f"Grundgebühr, zusätzliche Planer-Zugänge und Branchenpakete ({paket_abrechnung_zusatz()}). "
           "Ein SEPA-Lastschrifteinzug ist geplant, aber noch nicht aktiv. "
           "Kostenpflichtige Online-Buchung ist derzeit deaktiviert; abgerechnet wird erst nach Vertragsschluss."),
          ("Gibt es einen Zugang für den Betriebsrat?",
           "Ja, einen rein lesenden Prüfzugang auf Pläne und Modulprotokoll. Die Konditionen "
           "werden individuell vereinbart."),
          ("Was kostet die Einrichtung?",
           einrichtung_satz() + " Der Umfang der Schulung wird individuell vereinbart."),
      ]), "sect-hell")}

{cta("Rechnen Sie mit Ihren eigenen Zahlen",
     "Nennen Sie uns Standorte, Personen und Branche — Sie bekommen ein Angebot "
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
         t="Betrieb auf einem virtuellen Server der IONOS SE in Spanien (EU). Übertragung "
           "ausschließlich über TLS."),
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
      <li>Liste der Unterauftragsverarbeiter mit Sitz und Zweck (derzeit im Entwurf)</li>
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
      <div class="karte"><h3>Sicherungen</h3><p>Sicherungen entstehen automatisch vor
        eingreifenden Vorgängen und lassen sich aus der Anwendung wiederherstellen. Eine
        Vollausgabe ermöglicht eine eigene Sicherung außer Haus.</p></div>
      <div class="karte"><h3>Wartung</h3><p>Wartungsarbeiten werden so geplant, dass
        Beeinträchtigungen des laufenden Betriebs möglichst gering bleiben.</p></div>
      <div class="karte"><h3>Ausfall</h3><p>Exportierte Pläne liegen als Datei vor und
        bleiben ohne die Anwendung lesbar.</p></div>
      </div>''', "sect-hell")}

{sect(kopfzeile("Häufige Fragen", "Datenschutz in der Praxis") +
      faq_liste([
          ("Wo liegen unsere Daten?",
           "Auf einem virtuellen Server der IONOS SE in Spanien, einem Mitgliedstaat der EU. "
           "Ein Verzeichnis der eingesetzten Dienstleister mit Sitz und Zweck ist Teil der "
           "AV-Unterlagen."),
          ("Nutzen Sie Tracker oder Werbe-Cookies?",
           "Nein — weder auf dieser Website noch in der Anwendung. Die Anmeldung mit Zugangscode "
           "setzt kein Cookie; ihr Sitzungsmerkmal behält der Browser nur auf Wunsch über das "
           "Schließen hinaus. Die Anmeldung mit E-Mail-Konto nutzt ein technisch notwendiges "
           "Sitzungs-Cookie."),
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
          dict(h="Klare Stufen ohne Standortpauschalen",
               t="Der Tarif richtet sich nach Standorten, aktiven Beschäftigten und "
                 "Planer-Zugängen — ohne zusätzliche Standortpauschalen innerhalb der "
                 "Standardtarife. Ab 501 aktiven Beschäftigten, 5 Standorten oder 16 gezählten "
                 "Planern erstellen wir ein individuelles Angebot."),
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
]) + '<h2>Preise und Vertrag</h2>' + faq_liste([
    ("Wie setzt sich der Preis zusammen?",
     tarif_faq_satz()),
    ("Gibt es zusätzliche Standortpauschalen?",
     "Innerhalb der Standardtarife gibt es keine zusätzlichen Standortpauschalen. "
     + (f"Ab {int(KONTAKT_AB_STANDORTE)} Standorten, {int(KONTAKT_AB_MITARBEITER)} aktiven Beschäftigten oder {int(KONTAKT_AB_PLANER)} gezählten Planern erstellen wir ein individuelles Angebot."
        if KONTAKT_AB_STANDORTE is not None and KONTAKT_AB_MITARBEITER is not None and KONTAKT_AB_PLANER is not None else "")),
    ("Welche Rabatte und Testbedingungen gelten?",
     rabatte_faq_satz() + " " + testbetrieb_satz() + " " + einrichtung_satz()),
    ("Wie funktionieren Tarifwechsel und Rückstufung?",
     "Ein Tarifwechsel greift frühestens zum Ersten des Folgemonats mit erneuter Stichtagsprüfung. "
     "Eine stille automatische Rückstufung findet nicht statt; eine Rückstufung in einen niedrigeren Tarif "
     "erfolgt nur auf ausdrückliche Anforderung zum Ersten des Folgemonats nach Stichtagsprüfung. "
     "Maßgeblich sind die jeweils im Vertrag vereinbarten Bedingungen."),
    ("Wie funktioniert die Jahresvorauszahlung?",
     "Bei vereinbarter Jahresvorauszahlung werden zwölf Monate im Voraus abgerechnet; der Nachlass ergibt sich "
     "aus der Konditionentabelle. Nach Ablauf der zwölf Monate läuft der Vertrag ohne erneute Jahresbindung "
     "monatlich zum regulären Monatspreis weiter, sofern keine Kündigung oder neue Jahresvereinbarung erfolgt."),
    ("Ist CENTRIC schon online buchbar?",
     "Die Preisübersicht zeigt das geplante Angebot zum Kundenstart (Preisversion 2026-12-19). "
     "Kostenpflichtige Online-Buchung ist derzeit deaktiviert — es erfolgt keine Online-Buchung. "
     "Nach Vertragsschluss erfolgt die Abrechnung per Rechnung (Überweisung); ein SEPA-Lastschrifteinzug ist geplant, aber noch nicht aktiv."),
    ("Gibt es einen Zugang für den Betriebsrat?",
     "Ja, einen rein lesenden Prüfzugang. Die Konditionen werden individuell vereinbart."),
    ("Kommen wir mit unseren Daten wieder heraus?",
     "Die Anwendung exportiert in offenen Formaten."),
]) + '<h2>Betrieb und Technik</h2>' + faq_liste([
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
        <option>Vorführung anfragen</option><option>Testzugang anfordern</option>
        <option data-anliegen="angebot">Angebot anfordern</option><option>AV-Unterlagen anfordern</option>
        <option>Support</option></select></div>
    <div class="feld feld-voll"><label for="k-text">Ihr Modell in zwei Sätzen</label>
      <textarea id="k-text" name="text" rows="4"
        placeholder="Zum Beispiel: 24-Tage-Zyklus, sechs Gruppen, Versatz vier Tage, drei Objekte."></textarea></div>
    <div class="feld feld-voll"><label class="check"><input type="checkbox" id="k-ds" required>
      <span>Ich habe die <a href="datenschutz.html">Datenschutzerklärung</a> gelesen. *</span></label></div>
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
      <p>AV-Vertrag, TOM-Verzeichnis und die Liste der Unterauftragsverarbeiter
         (derzeit Entwürfe) schicken wir auf Anforderung. Echte Beschäftigtendaten bitte erst
         nach Abschluss der Vereinbarungen eingeben.</p>
      <p><a href="mailto:info@centric-dienstplanung.de">info@centric-dienstplanung.de</a></p>
    </div>
    <div class="karte karte-still">
      <h3>Anschrift</h3>
      <p>Rinat Schmidt<br>Berliner Straße 49<br>64839 Münster<br>Deutschland</p>
      <p class="klein">Post erreicht uns hier; für alles Dringende nutzen Sie bitte
         Telefon oder E-Mail.</p>
    </div>
  </aside>
</div>''')}
""")

# ── Rechtstexte ─────────────────────────────────────────────────────────────
seiten["impressum.html"] = dict(
    title="Impressum — CENTRIC",
    desc="Anbieterkennzeichnung nach § 5 DDG.",
    body=sect('<div class="sect-kopf"><h1>Impressum</h1></div>', "sect-titel") + sect('''<div class="recht">
<h2>Angaben nach § 5 DDG</h2>
<p>Rinat Schmidt<br>Berliner Straße 49<br>64839 Münster<br>Deutschland</p>
<h2>Register</h2><p>Eine Eintragung in das Handelsregister besteht nicht; die Gründung der CENTRIC UG (haftungsbeschränkt) ist in Vorbereitung. Eine Umsatzsteuer-Identifikationsnummer besteht nicht.</p>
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
<p class="klein muster">Hinweis: Dieser Text ist vorläufig und vor der Veröffentlichung
rechtlich zu prüfen; die Angaben zur Gesellschaft ändern sich mit der Gründung.</p>
</div>''', "sect-titel"))

# TODO-PRODUKTION-LOGFRIST: Abschnitt 2 nennt bewusst keine Zahl. Sobald die
# Zugriffsprotokolle der Website auf dem Server eingerichtet sind (Caddy,
# Rotation), ist die tatsächliche Frist dort einzutragen — die Erklärung
# beschreibt den Zustand, nicht das Vorhaben.
seiten["datenschutz.html"] = dict(
    title="Datenschutzerklärung — CENTRIC",
    desc="Wie wir mit personenbezogenen Daten auf dieser Website und in der Anwendung umgehen.",
    body=sect('<div class="sect-kopf"><h1>Datenschutzerklärung</h1></div>', "sect-titel") + sect('''<div class="recht">
<h2>1. Verantwortlicher</h2>
<p>Rinat Schmidt, Berliner Straße 49, 64839 Münster, Deutschland,
<a href="mailto:info@centric-dienstplanung.de">info@centric-dienstplanung.de</a>.</p>

<h2>2. Diese Website</h2>
<p>Beim Aufruf dieser Website werden die technisch notwendigen Zugriffsdaten verarbeitet
(IP-Adresse, Zeitpunkt, aufgerufene Seite, übermittelter Verweis, Browserkennung). Die
Verarbeitung erfolgt zur Auslieferung der Seite und zur Abwehr von Angriffen auf Grundlage
von Artikel 6 Absatz 1 Buchstabe f DSGVO. Diese Daten stehen in den Protokollen des
Servers; die Dauer der Speicherung ist noch nicht festgelegt und wird ergänzt, sobald die Protokolle des Servers eingerichtet und geprüft sind.</p>

<h2 id="cookies">3. Cookies und Reichweitenmessung</h2>
<p>Diese Website setzt keine Cookies, bindet keine externen Schriften, Karten oder Videos
ein und verwendet keine Reichweitenmessung. Es findet kein Tracking statt, deshalb gibt es
auch kein Einwilligungsbanner.</p>
<p>Wählen Sie über den Darstellungsschalter ausdrücklich eine helle oder dunkle
Darstellung, legt der Browser diese Wahl im lokalen Speicher Ihres Geräts ab (Schlüssel
„centric.thema“). Sie wird nicht an uns übertragen. Ohne eine solche Wahl wird nichts
gespeichert.</p>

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
<p>Derzeit ist das Anlegen eines Testbetriebs über die Anwendung ausgeschaltet; Testbetriebe aus früherer Zeit sind noch gespeichert. Der öffentliche Demozugang der Anwendung führt in einen gemeinsamen Demobetrieb: Was dort eingegeben wird, speichert der Server, und andere Besucher können es sehen. Geben Sie dort keine echten Daten ein.</p>
<p>Einen Testbetrieb nutzen Sie bitte ausschließlich mit erfundenen Daten. Echte
Beschäftigtendaten gehören erst nach Abschluss der erforderlichen Vereinbarungen,
insbesondere des Vertrags zur Auftragsverarbeitung, in die Anwendung. Die Anwendung prüft
das nicht technisch.</p>
<p>Ein selbst angelegter Testbetrieb kann dreißig Tage genutzt werden. Nach Ablauf ist
keine Anmeldung mehr möglich; die Daten bleiben weitere neunzig Tage gespeichert, damit ein
Vertragsschluss oder eine Rückfrage noch möglich ist. Kommt kein Vertrag zustande, werden
Testbetrieb und Inhalt anschließend im täglichen Bereinigungslauf aus dem laufenden Bestand
gelöscht. Kopien in Sicherungen bleiben nach dem jeweiligen Sicherungsplan bestehen;
einzelne Betriebskopien haben derzeit keine feste Frist.</p>

<h2>6. Die Anwendung CENTRIC</h2>
<p>Innerhalb der Anwendung verarbeiten wir personenbezogene Daten von Beschäftigten im
Auftrag des jeweiligen Betriebs. Verantwortlich im Sinne der DSGVO ist
der Betrieb; Grundlage ist ein Vertrag zur Auftragsverarbeitung nach Artikel 28 DSGVO.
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
nicht übertragene Zeitstempel, bei einer vom Betrieb eingeschalteten Standortprüfung
samt Standort, der bis zur Bestätigung durch den Server auf dem Gerät bleibt (ohne feste
Höchstdauer) und danach entfernt wird; die
Empfangsadresse für Push-Mitteilungen, falls diese eingeschaltet sind; und die gewählte
Darstellung.</p>
<p>Die Betreibersicht ist der Zugang, mit dem wir als Anbieter die Plattform verwalten.
Sie zeigt keine Namen, Dienstpläne, Arbeitszeiten oder Abwesenheiten der Beschäftigten.
Sie enthält: die Vertrags- und Abrechnungsangaben der Betriebe mit Ansprechperson,
Kontaktangabe, Anschrift und Umsatzsteuer-Identifikationsnummer; geänderte
Anmeldeadressen (alte und neue Adresse), um Kontoübernahmen zu erkennen; je Person ohne
Namen die Rolle, den Status sowie das Ein- und Austrittsdatum als Grundlage der
Abrechnung; die Liste der selbst angelegten Testbetriebe mit Betriebsname, Branche,
gegebenenfalls E-Mail-Adresse und der Prüfsumme der IP-Adresse (Abschnitt 5); sowie
Auszüge aus dem Sicherheitsprotokoll ohne Personenkennung. Die in der Produktion aktive
Lohnfreigabe durch einzeln benannte Personen (<code>CENTRIC_LOHN_FREIGABE_PERSON=true</code>)
und weitere optionale Funktionen können zusätzliche Angaben bis zu Namen und Kontaktwegen zeigen.</p>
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
<p>Aufbewahrungsfristen sind je Betrieb einstellbar. Voreingestellt: Plan- und Zeitdaten
24 Monate, Stammdaten 6 Monate nach Austritt (danach Anonymisierung), Abwesenheitsgründe
3 Monate. Eine automatische Löschung nach diesen Fristen ist derzeit nicht eingeschaltet;
den Löschlauf löst die Leitung des Betriebs in der Anwendung aus.</p>

<h2>8. Empfänger und Hosting</h2>
<p>Die Anwendung CENTRIC läuft auf einem virtuellen Server, den wir bei der IONOS SE
mieten; das Rechenzentrum steht in Spanien, einem Mitgliedstaat der EU. Mit IONOS besteht
ein Auftragsverarbeitungsvertrag. Den Betrieb der Server-Plattform erbringt für IONOS die
Arsys Internet S.L.U. (Spanien). Die Liste der Unterauftragsverarbeiter mit Sitz
und Zweck ist Bestandteil der AV-Unterlagen; sie liegt derzeit im Entwurf vor (in der Anwendung unter „Rechtliches“).</p>
<p>Weitere Empfänger: Den E-Mail-Versand aus der Anwendung erbringt der E-Mail-Dienst der
IONOS SE; ob er vom genannten Auftragsverarbeitungsvertrag erfasst ist, ist noch nicht
abschließend geklärt.
Push-Mitteilungen stellt der Push-Dienst des jeweiligen Browserherstellers zu (Abschnitt
6); diese Anbieter können ihren Sitz außerhalb der EU haben, sodass dabei eine
Übermittlung in ein Drittland stattfinden kann.</p>

<h2>9. Ihre Rechte</h2>
<p>Sie haben das Recht auf Auskunft (Artikel 15), Berichtigung (Artikel 16), Löschung
(Artikel 17), Einschränkung der Verarbeitung (Artikel 18), Datenübertragbarkeit
(Artikel 20) und Widerspruch (Artikel 21) sowie das Recht, sich bei einer
Aufsichtsbehörde zu beschweren.</p>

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
<h2>§ 1 Geltungsbereich</h2>
<p>Diese Bedingungen gelten für die Überlassung der Software CENTRIC zur Nutzung über das
Internet gegenüber Unternehmern im Sinne des § 14 BGB. Abweichende Bedingungen des Kunden
werden nur wirksam, wenn wir ihnen schriftlich zustimmen.</p>

<h2>§ 2 Vertragsgegenstand</h2>
<p>Wir stellen die jeweils aktuelle Fassung der Software für die Vertragslaufzeit zur
Nutzung bereit und speichern die vom Kunden eingestellten Daten. Ein Anspruch auf
Überlassung des Quellcodes besteht nicht.</p>

<h2>§ 3 Testphase</h2>
<p>Die Testphase beträgt 30 Tage ab Bereitstellung und ist unentgeltlich. Sie endet
automatisch und geht nicht in ein kostenpflichtiges Abonnement über.</p>

<h2>§ 4 Vergütung</h2>
<p>Die Vergütung richtet sich nach der zum Zeitpunkt der Bestellung gültigen Preisliste
(Preisversion {PREISQUELLE.get("version", "2026-12-19")}) und wird je Betrieb und Monat
berechnet. Der passende Standardtarif bestimmt sich nach der Zahl der Standorte, der aktiven
Beschäftigten und der gezählten Planer-Zugänge; innerhalb der Standardtarife fallen keine
zusätzlichen Standortpauschalen an. Oberhalb der Standardgrenzen (ab
{int(KONTAKT_AB_STANDORTE)} Standorten, {int(KONTAKT_AB_MITARBEITER)} aktiven Beschäftigten
oder {int(KONTAKT_AB_PLANER)} gezählten Planern) gilt ein individuelles Angebot.</p>
<p>Der erste aktive, planungsberechtigte Betriebsleiter ist zusätzlich inklusive (ohne Aufpreis
und nicht gegen die Planer-Grenze gezählt). Jeder weitere aktive, planungsberechtigte
Betriebsleiter, jeder aktive Planer und jeder aktive SUB-Planer mit eigenem Planungsrecht
zählt als Planer-Zugang; über dem Kontingent der gebuchten Stufe fällt die jeweils gültige
Pauschale je zusätzlichem Planer an ({euro(ZUSATZ_PLANER) + " netto/Monat" + (f" · {kennzeichnung(PLANER_BLOCK)}" if kennzeichnung(PLANER_BLOCK) else "") if ZUSATZ_PLANER is not None else "nach Preisliste"}).
Beschäftigte und Betriebsrat ohne Planungsrecht werden nicht als Planer berechnet.
Branchenpakete werden je Betrieb berechnet, soweit sie nicht im Tarif enthalten sind
(Enterprise: zwei eigenständige Branchenpakete nach Wahl inklusive; Klinik enthält Pflege
ohne Doppelberechnung).</p>
<p>Ein Tarifwechsel wirkt frühestens zum Ersten des Folgemonats mit erneuter Stichtagsprüfung;
eine stille automatische Rückstufung erfolgt nicht, eine Rückstufung wird nur auf
ausdrückliche Anforderung zum Ersten des Folgemonats nach Stichtagsprüfung vorgenommen. Alle
Preise verstehen sich zuzüglich der gesetzlichen Umsatzsteuer. Die Abrechnung erfolgt
monatlich im Voraus per Rechnung (Überweisung); ein SEPA-Lastschrifteinzug ist geplant, aber
noch nicht aktiv. Kostenpflichtige Online-Buchung ist derzeit deaktiviert; bei vereinbarter
Jahresvorauszahlung werden zwölf Monate im Voraus mit dem Nachlass laut Konditionentabelle
abgerechnet.</p>

<h2>§ 5 Laufzeit und Kündigung</h2>
<p>Sofern nichts anderes vereinbart ist, läuft der Vertrag auf unbestimmte Zeit und kann von
beiden Seiten in Textform mit einer Frist von einem Monat zum Monatsende gekündigt werden.
Nach Ablauf einer vereinbarten Jahresvorauszahlung von zwölf Monaten läuft der Vertrag ohne
erneute Jahresbindung monatlich zum regulären Monatspreis weiter, sofern keine Kündigung oder
neue Jahresvereinbarung erfolgt. Das Recht zur außerordentlichen Kündigung aus wichtigem Grund
bleibt unberührt.</p>

<h2>§ 6 Pflichten des Kunden</h2>
<p>Der Kunde ist für die Richtigkeit der eingestellten Daten, die Vergabe von Zugängen und
die Einhaltung arbeits-, tarif- und mitbestimmungsrechtlicher Vorgaben verantwortlich. Die
Prüffunktionen der Software unterstützen ihn dabei, ersetzen aber weder rechtliche Beratung
noch seine eigene Prüfung.</p>

<h2>§ 7 Verfügbarkeit</h2>
<p>Verfügbarkeit, Wartungsfenster und deren Ankündigung werden im Einzelvertrag vereinbart.
Ohne eine solche Vereinbarung wird keine bestimmte Verfügbarkeit geschuldet.</p>

<h2>§ 8 Datenschutz</h2>
<p>Soweit wir personenbezogene Daten im Auftrag des Kunden verarbeiten, schließen die
Parteien vor Beginn der Verarbeitung einen Vertrag nach Artikel 28 DSGVO.</p>

<h2>§ 9 Datenmitnahme</h2>
<p>Der Kunde kann seine Daten während der Vertragslaufzeit in offenen Formaten (CSV/JSON)
exportieren. Nach Vertragsende löschen wir die Daten nach Weisung und Ablauf einer im
Einzelvertrag vereinbarten Frist und bestätigen die Löschung; Sicherungskopien unterliegen
dem Sicherungsplan (bis zu zwölf monatliche Stände). Gesetzliche Aufbewahrungspflichten für
Vertrags- und Rechnungsunterlagen bleiben unberührt.</p>

<h2>§ 10 Haftung</h2>
<p>Wir haften unbeschränkt bei Vorsatz und grober Fahrlässigkeit, bei Verletzung von Leben,
Körper und Gesundheit sowie nach dem Produkthaftungsgesetz, bei übernommener Garantie und nach
sonstigen zwingenden gesetzlichen Vorschriften (einschließlich des Datenschutzrechts). Bei
leicht fahrlässiger Verletzung wesentlicher Vertragspflichten ist die Haftung auf den
vertragstypischen, vorhersehbaren Schaden begrenzt; im Übrigen ist die Haftung ausgeschlossen.
Die konkrete Ausgestaltung (einschließlich etwaiger Haftungsgrenzen) ist AGB-rechtlich vor
Verwendung zu prüfen und wird bis dahin im Einzelvertrag vereinbart.</p>

<h2>§ 11 Schlussbestimmungen</h2>
<p>Es gilt deutsches Recht unter Ausschluss des UN-Kaufrechts. Gerichtsstand ist der Sitz
des Anbieters, soweit der Kunde Kaufmann ist. Sollten einzelne Bestimmungen unwirksam sein,
bleibt der Vertrag im Übrigen wirksam.</p>
<p class="klein muster">Hinweis: Diese Bedingungen sind eine Vorlage und vor der Verwendung
anwaltlich zu prüfen.</p>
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
<li>Karten haben einen sichtbaren Rand, weil Weiß auf der Grundfläche allein nur rund
1,1:1 Unterschied ergibt</li>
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
      '<a class="link-pfeil" href="kontakt.html#demo">Vorführung anfragen</a></p>', "")}
""")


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
h3,.artikel-eintrag h2,h2.tf-name{font-size:1.1875rem; line-height:1.3; letter-spacing:-.01em; margin-bottom:.4em}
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

/* Darstellung: ein Zeichen je Zustand (Halbkreis = wie System, Sonne = hell, Mond = dunkel) */
.thema-knopf,.burger{display:inline-flex; align-items:center; justify-content:center; width:var(--ziel);
  height:var(--ziel); border:0; border-radius:var(--r-mittel); background:transparent; color:var(--text);
  cursor:pointer; padding:0}
.thema-knopf:hover,.burger:hover{background:var(--still)}
.thema-knopf[hidden]{display:none}
.thema-knopf svg{width:20px; height:20px}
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
  border-top:1px solid var(--linie-stark)}
.rechner-ein{padding:28px 0; display:grid;
  grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr)); gap:32px var(--spalt); align-content:start}
.feld{display:grid; gap:8px}
.feld[hidden]{display:none}
.feld-voll{grid-column:1/-1}
.feld label,.feld legend{font-size:.9375rem; font-weight:600; color:var(--text); padding:0}
fieldset.feld{border:0; margin:0; padding:0}
input:not([type=checkbox]):not([type=radio]),select,textarea{font-family:var(--schrift); font-size:1rem;
  min-height:var(--ziel); padding:8px 12px; border:1px solid var(--steuer); border-radius:var(--r-mittel);
  background:var(--flaeche); color:var(--text); width:100%}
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

.checks{display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr)); gap:8px}
.checks .check{position:relative; cursor:pointer}
.checks .check input{position:absolute; opacity:0; width:1px; height:1px}
.check-feld{display:flex; align-items:baseline; justify-content:space-between; gap:12px; width:100%; padding:12px;
  border:1px solid var(--steuer); border-radius:var(--r-mittel); background:var(--flaeche)}
.check-feld b{font-weight:400; font-size:.9375rem}
.check-feld em{font-style:normal; font-size:.875rem; color:var(--text-schwach)}
.checks .check input:focus-visible + .check-feld{outline:3px solid var(--fokus); outline-offset:2px}
.checks .check input:checked + .check-feld{border-color:var(--akzent); background:var(--akzent-flaeche)}
.feld .check,.check{display:flex; align-items:flex-start; gap:12px; font-size:.9375rem; line-height:1.45;
  color:var(--text); cursor:pointer}
.check input{margin-top:-1px; accent-color:var(--akzent); width:24px; height:24px; flex-shrink:0}

#rechner{scroll-margin-top:88px}
.rechner-aus{background:var(--grund); color:var(--text); padding:28px 24px; margin-top:28px; align-self:start}
.ra-lab{font-size:.9375rem; font-weight:600; color:var(--text); margin:0}
.ra-stufe{font-size:.875rem; color:var(--text-dim); margin:4px 0 16px}
.ra-summe{font-weight:600; font-size:clamp(2.75rem,2rem + 3vw,4rem); line-height:1; letter-spacing:-.03em;
  color:var(--text); margin:0 0 24px}
.ra-summe em{font-style:normal; font-size:.4em; font-weight:400; color:var(--text-dim)}
.ra-zeilen{margin:0 0 16px; padding-top:16px; border-top:1px solid var(--linie); display:grid;
  grid-template-columns:minmax(0,1fr) auto; gap:8px 16px; font-size:.9375rem}
.ra-zeilen[hidden]{display:none}
.ra-zeilen dt{color:var(--text-dim)}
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
.fuss-spalten a{display:inline-flex; align-items:center; min-height:var(--ziel); white-space:nowrap}
@media (min-width:72rem){
  .fuss-oben{grid-template-columns:minmax(0,1fr) minmax(0,3fr)}
  .fuss-spalten{grid-template-columns:repeat(5,auto); justify-content:space-between; column-gap:16px}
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
  .rechner-ein{padding:8px 0 24px; gap:0}
  .ringfeld{grid-template-columns:minmax(0,1fr) var(--ziel) 56px var(--ziel); align-items:center; gap:0 4px;
    min-height:56px; padding:8px 0; border-bottom:1px solid var(--linie)}
  .ringfeld .ring{display:contents}
  .ring-lab{grid-column:1; grid-row:1; min-height:0}
  .rr-tasten span{grid-column:1; grid-row:2; text-align:left}
  .rr-tasten button:first-child{grid-column:2; grid-row:1/3}
  .rr-tasten button:last-child{grid-column:4; grid-row:1/3}
  .rr-scheibe{grid-column:3; grid-row:1/3; width:56px; height:var(--ziel); aspect-ratio:auto; border-radius:var(--r-mittel);
    display:flex; align-items:center; justify-content:center; pointer-events:none}
  .rr-scheibe .ring-svg-regler{display:none}
  .rr-scheibe::after{content:attr(aria-valuenow); font-size:1.25rem; font-weight:600; font-variant-numeric:tabular-nums}
  .feld-voll{padding-top:16px}
  .rechner-aus{padding:20px 16px; margin-top:0}
  .ra-summe{font-size:2.5rem; margin-bottom:16px}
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


def token_css(praefix, thema="hell", einzug="  "):
    """Die Website-Variablen eines Erscheinungsbilds als Verweise auf die Rohwerte (`praefix` h oder d)."""
    kw = dict(_ROH)[praefix]
    return "\n".join(f"{einzug}--{k}:var(--{praefix}-{k});" for k, _ in _token_werte(**kw))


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
      weniger.disabled = index <= 0; mehr.disabled = index >= stufen - 1;
    }
    function setze(i) {
      i = klemme(i, 0, stufen - 1);
      if (i === index) return;
      index = i; zeichne(); if (beiAenderung) beiAenderung();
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
    return { wert: wert };
  }

  /* ── Preisrechner ──
     Dieselbe Rechnung wie server/lib/preise.mjs (Preisversion 2026-12-19):
     passender Standardtarif nach Standorten, aktiven Beschäftigten (inkl.
     Business-Grenze 100 MA/Standort ab 2 Standorten) und Planer-Zugängen.
     Keine zusätzlichen Standortpauschalen innerhalb der Standardtarife.
     Klinik enthält Pflege ohne Doppelberechnung. */
  var STUFEN = __STUFEN__;
  var BAENDER = __BAENDER__;
  var ZUSATZ_PLANER = __ZUSATZ_PLANER__;
  var KONTAKT_AB_PLANER = __KONTAKT_AB_PLANER__;
  var KONTAKT_AB_STANDORTE = __KONTAKT_AB_STANDORTE__;
  var KONTAKT_AB_MA = __KONTAKT_AB_MA__;

  function standortZuschlag(personen) {
    if (!BAENDER.length) return 0;
    for (var i = 0; i < BAENDER.length; i++)
      if (BAENDER[i].bis === null || personen <= BAENDER[i].bis) return BAENDER[i].zuschlag;
    return BAENDER[BAENDER.length - 1].zuschlag;
  }
  function eur(n) {
    return n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /* Was die gewählten Pakete kosten. Klinik enthält Pflege ohne Doppelberechnung.
     Die in der Stufe enthaltenen sind ohne Kundenwahl die teuersten der berechenbaren. */
  function paketkosten(gewaehlt, frei, inklusivPakete) {
    var eindeutig = [];
    var gesehen = {};
    for (var u = 0; u < gewaehlt.length; u++) {
      if (!gewaehlt[u] || gesehen[gewaehlt[u].id]) continue;
      gesehen[gewaehlt[u].id] = true;
      eindeutig.push(gewaehlt[u]);
    }
    var hatKlinik = false;
    for (var k = 0; k < eindeutig.length; k++) if (eindeutig[k].id === "klinik") hatKlinik = true;
    var zaehlend = [];
    var enthalten = [];
    for (var i = 0; i < eindeutig.length; i++) {
      if (hatKlinik && eindeutig[i].id === "pflege") enthalten.push(eindeutig[i]);
      else zaehlend.push(eindeutig[i]);
    }
    var sortiert = zaehlend.slice().sort(function (a, b) {
      return (b.preis - a.preis) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    var wunsch = [];
    var inklListe = Array.isArray(inklusivPakete)
      ? inklusivPakete
      : (typeof inklusivPakete === "string" && inklusivPakete !== "" ? [inklusivPakete] : []);
    for (var w = 0; w < inklListe.length; w++) {
      var wid = inklListe[w];
      var vorhanden = false;
      for (var z = 0; z < sortiert.length; z++) if (sortiert[z].id === wid) vorhanden = true;
      if (vorhanden && wunsch.indexOf(wid) < 0) wunsch.push(wid);
    }
    var reihe = [];
    if (wunsch.length > 0) {
      for (var r1 = 0; r1 < wunsch.length; r1++) {
        for (var z1 = 0; z1 < sortiert.length; z1++) if (sortiert[z1].id === wunsch[r1]) reihe.push(sortiert[z1]);
      }
      for (var z2 = 0; z2 < sortiert.length; z2++) {
        if (wunsch.indexOf(sortiert[z2].id) < 0) reihe.push(sortiert[z2]);
      }
    } else {
      reihe = sortiert;
    }
    var anzahlFrei = Math.max(0, frei);
    var freiSet = {};
    var freiListe = reihe.slice(0, anzahlFrei);
    for (var f = 0; f < freiListe.length; f++) freiSet[freiListe[f].id] = true;
    var offen = [];
    var summe = 0;
    for (var j = 0; j < sortiert.length; j++) {
      if (!freiSet[sortiert[j].id]) {
        offen.push(sortiert[j]);
        summe += sortiert[j].preis;
      }
    }
    return { frei: freiListe, zahlend: offen, enthalten: enthalten, summe: summe };
  }

  function preisFuer(stufe, planer, standorte, pakete, inklusivPakete, betriebsleiter) {
    var bl = Math.max(0, Math.round(Number(betriebsleiter) || 0));
    var blInkl = Math.max(0, Math.round(Number(stufe.blInkl) || 0));
    var gezaehltePlaner = Math.max(0, Math.round(Number(planer) || 0)) + Math.max(0, bl - blInkl);
    var zusatzPlaner = Math.max(0, gezaehltePlaner - stufe.planerInkl);
    var summePlaner = zusatzPlaner * ZUSATZ_PLANER;
    var sortiert = standorte.slice().sort(function (a, b) { return b - a; });
    var gesamtMA = 0;
    for (var m = 0; m < sortiert.length; m++) gesamtMA += sortiert[m];
    var posten = BAENDER.length
      ? sortiert.slice(stufe.standorteInkl).map(function (n) {
          return { personen: n, zuschlag: standortZuschlag(n) };
        })
      : [];
    var summeStandorte = 0;
    for (var i = 0; i < posten.length; i++) summeStandorte += posten[i].zuschlag;
    var pk = paketkosten(pakete, stufe.paketeFrei, inklusivPakete);
    var ueberPlaner = gezaehltePlaner >= KONTAKT_AB_PLANER;
    var ueberStandorte = KONTAKT_AB_STANDORTE !== null
      ? sortiert.length >= KONTAKT_AB_STANDORTE
      : posten.length >= 9;
    var ueberMA = KONTAKT_AB_MA !== null && gesamtMA >= KONTAKT_AB_MA;
    return {
      stufe: stufe, zusatzPlaner: zusatzPlaner, summePlaner: summePlaner,
      posten: posten, summeStandorte: summeStandorte, pakete: pk,
      gesamt: Math.round((stufe.grund + summePlaner + summeStandorte + pk.summe) * 100) / 100,
      kontakt: ueberPlaner || ueberStandorte || ueberMA
    };
  }

  /* Kleinste passende Stufe für Planer, Standorte und aktive Beschäftigte. */
  function passendeStufe(planer, standorte) {
    var liste = Array.isArray(standorte) ? standorte : [];
    var anzahlSt = liste.length;
    var gesamtMA = 0;
    var maxProSt = 0;
    for (var m = 0; m < liste.length; m++) {
      gesamtMA += liste[m];
      if (liste[m] > maxProSt) maxProSt = liste[m];
    }
    var hatGrenzen = false;
    for (var g = 0; g < STUFEN.length; g++) if (STUFEN[g].maxMA !== null) hatGrenzen = true;
    if (!hatGrenzen) {
      for (var i = 0; i < STUFEN.length; i++)
        if (planer <= STUFEN[i].planerInkl) return STUFEN[i];
      return STUFEN[STUFEN.length - 1];
    }
    var ueberPlaner = KONTAKT_AB_PLANER !== null && planer >= KONTAKT_AB_PLANER;
    var ueberStandorte = KONTAKT_AB_STANDORTE !== null && anzahlSt >= KONTAKT_AB_STANDORTE;
    var ueberMA = KONTAKT_AB_MA !== null && gesamtMA >= KONTAKT_AB_MA;
    if (ueberPlaner || ueberStandorte || ueberMA) return STUFEN[STUFEN.length - 1];
    for (var j = 0; j < STUFEN.length; j++) {
      var s = STUFEN[j];
      var maOk = s.maxMA === null || gesamtMA <= s.maxMA;
      var stOk = anzahlSt <= s.standorteInkl;
      var jeStOk = !(anzahlSt >= 2 && s.maxMAProStandort !== null) || maxProSt <= s.maxMAProStandort;
      if (maOk && stOk && jeStOk) return s;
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

    var regler = {};
    form.querySelectorAll(".ring").forEach(function (el) {
      regler[el.id.replace("ring-", "")] = ringregler(el, function () { rechne(); });
    });

    var blInput = form.querySelector("#rechner-betriebsleiter");
    if (!blInput) {
      var blWrap = document.createElement("div");
      blWrap.className = "feld feld-voll";
      var blLab = document.createElement("label");
      blLab.htmlFor = "rechner-betriebsleiter";
      blLab.textContent = "Aktive Betriebsleiter (1. kostenlos)";
      blInput = document.createElement("input");
      blInput.type = "number";
      blInput.id = "rechner-betriebsleiter";
      blInput.min = "0";
      blInput.max = "20";
      blInput.step = "1";
      blInput.value = "1";
      blInput.setAttribute("aria-describedby", "rechner-bl-hinweis");
      var blHint = document.createElement("span");
      blHint.id = "rechner-bl-hinweis";
      blHint.className = "klein";
      blHint.textContent = "1. aktiver Betriebsleiter kostenlos und nicht gegen die 15/16-Grenze gez\u00e4hlt; jeder weitere z\u00e4hlt wie ein Planer-Zugang.";
      blWrap.appendChild(blLab);
      blWrap.appendChild(blInput);
      blWrap.appendChild(blHint);
      form.appendChild(blWrap);
    }

    var inklWrap = form.querySelector("#rechner-inklusiv");
    if (!inklWrap) {
      inklWrap = document.createElement("fieldset");
      inklWrap.id = "rechner-inklusiv";
      inklWrap.className = "feld feld-voll";
      inklWrap.hidden = true;
      var inklLeg = document.createElement("legend");
      inklLeg.textContent = "Inklusivpakete (nach Wahl)";
      inklWrap.appendChild(inklLeg);
      var inklGrid = document.createElement("div");
      inklGrid.className = "checks";
      inklWrap.appendChild(inklGrid);
      form.appendChild(inklWrap);
    }
    var inklGridEl = inklWrap.querySelector(".checks");
    var inklusivAuswahl = [];
    var inklusivSignatur = "";

    var aktualisiereInklusivAuswahl = function (stufe, pakete) {
      var freiZahl = stufe && stufe.paketeFrei > 0 ? stufe.paketeFrei : 0;
      var hatKlinik = pakete.some(function (x) { return x.id === "klinik"; });
      var eigenstaendig = pakete.filter(function (x) { return !(hatKlinik && x.id === "pflege"); });
      var gueltigeIds = eigenstaendig.map(function (x) { return x.id; });
      inklusivAuswahl = inklusivAuswahl.filter(function (id, idx) {
        return id && gueltigeIds.indexOf(id) >= 0 && inklusivAuswahl.indexOf(id) === idx;
      }).slice(0, freiZahl);
      if (freiZahl <= 0 || eigenstaendig.length === 0) {
        inklWrap.hidden = true;
        return [];
      }
      inklWrap.hidden = false;
      var sig = freiZahl + "|" + hatKlinik + "|" + eigenstaendig.map(function (x) { return x.id + ":" + x.preis; }).join(",") + "|" + inklusivAuswahl.join(",");
      if (sig !== inklusivSignatur) {
        inklusivSignatur = sig;
        inklGridEl.innerHTML = "";
        for (var idx = 0; idx < freiZahl; idx++) {
          (function (slotIdx) {
            var fw = document.createElement("div");
            fw.className = "feld";
            var lab = document.createElement("label");
            lab.htmlFor = "rechner-inkl-" + slotIdx;
            lab.textContent = freiZahl === 1 ? "Inklusivpaket" : (slotIdx + 1) + ". Inklusivpaket";
            var sel = document.createElement("select");
            sel.id = "rechner-inkl-" + slotIdx;
            sel.name = "inklusivPaket";
            var autoOpt = document.createElement("option");
            autoOpt.value = "";
            autoOpt.textContent = "Automatisch (teuerstes Paket)";
            sel.appendChild(autoOpt);
            for (var pIdx = 0; pIdx < eigenstaendig.length; pIdx++) {
              var pk = eigenstaendig[pIdx];
              var opt = document.createElement("option");
              opt.value = pk.id;
              opt.textContent = pk.name + " (" + eur(pk.preis) + " \u20ac)";
              opt.disabled = inklusivAuswahl.some(function (g, j) { return j !== slotIdx && g === pk.id; });
              sel.appendChild(opt);
            }
            sel.value = inklusivAuswahl[slotIdx] || "";
            sel.addEventListener("change", function () {
              var next = [];
              var selects = inklGridEl.querySelectorAll("select[name=inklusivPaket]");
              for (var sIdx = 0; sIdx < selects.length; sIdx++) {
                var v = selects[sIdx].value;
                if (v && next.indexOf(v) < 0) next.push(v);
              }
              inklusivAuswahl = next;
              rechne();
            });
            fw.appendChild(lab);
            fw.appendChild(sel);
            inklGridEl.appendChild(fw);
          })(idx);
        }
      }
      return inklusivAuswahl.slice();
    };

    var rechne = function () {
      var planer = regler.planer.wert();
      var betriebsleiter = blInput && blInput.value !== ""
        ? Math.max(0, Math.round(Number(blInput.value) || 0))
        : 1;
      var n = regler.standorte.wert();
      var p = regler.personen.wert();

      var standorte = [];
      for (var i = 0; i < n; i++) standorte.push(p);

      var pakete = [];
      form.querySelectorAll("input[name=paket]:checked").forEach(function (c) {
        pakete.push({ id: c.value, preis: Number(c.dataset.preis),
          name: c.parentNode.querySelector("b").textContent.trim() });
      });

      var refStufe = STUFEN[STUFEN.length - 1];
      var refBlInkl = Math.max(0, Math.round(Number(refStufe.blInkl) || 0));
      var refPlaner = planer + Math.max(0, betriebsleiter - refBlInkl);
      var ueberGrenze = (KONTAKT_AB_PLANER !== null && refPlaner >= KONTAKT_AB_PLANER)
        || (KONTAKT_AB_STANDORTE !== null && standorte.length >= KONTAKT_AB_STANDORTE)
        || (KONTAKT_AB_MA !== null && (n * p) >= KONTAKT_AB_MA);
      var basisStufe = ueberGrenze ? refStufe : passendeStufe(planer, standorte);
      var blInkl = Math.max(0, Math.round(Number(basisStufe.blInkl) || 0));
      var gezaehltePlaner = planer + Math.max(0, betriebsleiter - blInkl);
      var stufe = ueberGrenze ? refStufe : passendeStufe(gezaehltePlaner, standorte);
      var inklusivPakete = aktualisiereInklusivAuswahl(stufe, pakete);
      var r = preisFuer(stufe, planer, standorte, pakete, inklusivPakete, betriebsleiter);

      if (elStufePraefix) elStufePraefix.textContent = r.kontakt ? "" : "Stufe ";
      if (elStufe) elStufe.textContent = r.kontakt ? "Individuelles Angebot" : stufe.name;
      elSumme.textContent = r.kontakt ? "Auf Anfrage" : eur(r.gesamt);
      if (elSumme.parentNode) elSumme.parentNode.classList.toggle("ist-text", !!r.kontakt);

      if (r.kontakt) {
        elZeilen.innerHTML = "";
        elZeilen.hidden = true;
        elKopf.textContent = "Ein Betrieb dieser Gr\\u00f6\\u00dfe bekommt ein eigenes " +
          "Angebot mit verhandelter Grundgeb\\u00fchr \\u2014 sprechen Sie uns an.";
        return;
      }
      elZeilen.hidden = false;

      var zeilen = "";
      zeilen += "<dt>Grundgeb\\u00fchr " + stufe.name + "</dt><dd>" +
                eur(stufe.grund) + " \\u20ac</dd>";
      if (r.zusatzPlaner > 0)
        zeilen += "<dt>" + r.zusatzPlaner + " Planer-Zug" +
                  (r.zusatzPlaner === 1 ? "ang" : "\\u00e4nge") + " \\u00fcber dem Kontingent</dt><dd>" +
                  eur(r.summePlaner) + " \\u20ac</dd>";
      if (r.posten.length > 0)
        zeilen += "<dt>" + r.posten.length + " Standort" +
                  (r.posten.length === 1 ? "" : "e") + " \\u00fcber dem Kontingent</dt><dd>" +
                  eur(r.summeStandorte) + " \\u20ac</dd>";
      for (var j = 0; j < r.pakete.zahlend.length; j++)
        zeilen += "<dt>Paket " + r.pakete.zahlend[j].name + "</dt><dd>" +
                  eur(r.pakete.zahlend[j].preis) + " \\u20ac</dd>";
      for (var k = 0; k < r.pakete.frei.length; k++)
        zeilen += "<dt>Paket " + r.pakete.frei[k].name +
                  " \\u2014 in " + stufe.name + " enthalten</dt><dd>0,00 \\u20ac</dd>";
      for (var eIdx = 0; eIdx < (r.pakete.enthalten || []).length; eIdx++)
        zeilen += "<dt>Paket " + r.pakete.enthalten[eIdx].name +
                  " \\u2014 in Klinik enthalten (kein 2. Platz)</dt><dd>0,00 \\u20ac</dd>";
      elZeilen.innerHTML = zeilen;
      var koepfe = n * p;
      elKopf.textContent = "Das sind " + eur(r.gesamt / koepfe) +
        " \\u20ac netto je aktivem Besch\\u00e4ftigten und Monat bei " +
        koepfe.toLocaleString("de-DE") + " Personen an " +
        n + (n === 1 ? " Standort" : " Standorten") +
        " (Tarif " + stufe.name + ", ohne zus\\u00e4tzliche Standortpauschale).";
    };

    form.addEventListener("input", rechne);
    form.addEventListener("change", rechne);
    form.addEventListener("submit", function (e) { e.preventDefault(); });
    rechne();
  }

  /* ── Kontaktformular: baut eine E-Mail, überträgt selbst nichts ── */
  var kform = document.getElementById("kform");
  if (kform) {
    /* „Angebot anfragen“ führt mit ?anliegen=angebot hierher: das passende Anliegen vorwählen. */
    var wunsch = /[?&]anliegen=angebot(&|$)/.test(window.location.search) && kform.querySelector('option[data-anliegen="angebot"]');
    if (wunsch) wunsch.selected = true;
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
        '{id:"%s",name:"%s",grund:%s,planerInkl:%d,standorteInkl:%d,paketeFrei:%d,maxMA:%s,maxMAProStandort:%s,blInkl:%d}'
        % (s["id"], s["name"], f'{s["grund"]:g}', s["planer_inkl"],
           s["standorte_inkl"], s["pakete_frei"],
           "null" if s.get("max_ma") is None else str(int(s["max_ma"])),
           "null" if s.get("max_ma_pro_standort") is None else str(int(s["max_ma_pro_standort"])),
           int(s.get("bl_inkl") or 0))
        for s in STUFEN) + "]"
    baender = "[" + ",".join(
        '{bis:%s,zuschlag:%s}' % ("null" if bis is None else bis, f"{zu:g}")
        for bis, zu, _ in STANDORT_BAENDER) + "]"
    return kontakt_js(js.replace("__STUFEN__", stufen)
              .replace("__BAENDER__", baender)
              .replace("__ZUSATZ_PLANER__", f"{ZUSATZ_PLANER:g}")
              .replace("__KONTAKT_AB_PLANER__", str(int(KONTAKT_AB_PLANER)))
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

<main id="inhalt">{seitenmarkup}</main>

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
  python build.py --einzeldatei   zusätzlich die ganze Website in einer Datei

Umgebung: CENTRIC_APP, CENTRIC_WEBSITE, CENTRIC_OUT, CENTRIC_TARIFVORSCHAU (siehe README.md).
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
    <div class="feld feld-voll"><label class="check"><input type="checkbox" id="k-ds" name="einwilligung" required
        aria-describedby="k-ds-fehler">
      <span>Ich habe die <a href="datenschutz.html#kontakt">Datenschutzerklärung</a> gelesen. *</span></label>{_fehlerzeile("k-ds")}</div>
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
der Server sie als E-Mail an unser Postfach bei unserem E-Mail-Anbieter (IONOS SE, Montabaur)
weiter und speichert den Inhalt Ihrer Anfrage nicht. Ist keine E-Mail-Zustellung eingerichtet,
speichert der Server die Anfrage in einer Ablage, die nur wir lesen können, und löscht sie
spätestens nach 30 Tagen; die Bestätigung nach dem Senden nennt, welcher der beiden Wege galt.
Die Website selbst speichert nichts.</p>
<p>Zum Schutz vor Missbrauch verarbeitet der Server kurzzeitig Ihre IP-Adresse: Sie wird zu
einem gekürzten Prüfwert umgerechnet, mit dem wir zählen, wie oft von einer Adresse
gesendet wird. Ein Protokolleintrag ohne Inhalt (Zeitpunkt, Prüfwert, Ergebnis) wird bei
Bereinigungsläufen entfernt, sobald er älter als 30 Tage ist; diese Läufe finden derzeit
nicht nach einem festen Zeitplan statt. Es werden keine Cookies gesetzt und keine Dienste Dritter eingebunden.</p>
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
    var marke = null, markeZeit = 0;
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
    if (location.hash === "#demo") document.getElementById("k-art-vorfuehrung").checked = true;
    /* „Angebot anfragen“ (Preisseite) führt mit ?anliegen=angebot hierher: passendes Anliegen mit Textvorschlag. */
    if (/[?&]anliegen=angebot(&|$)/.test(location.search)) {
      document.getElementById("k-art-angebot").checked = true;
      var tf = document.getElementById("k-text");
      if (tf && !tf.value) tf.value = "Bitte senden Sie mir ein Angebot. ";
    }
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
        return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, d: d || {} }; });
      }).then(function (a) {
        besetzt(false);
        if (a.status === 200 && a.d.ok) {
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
        t = re.sub(r" ([=+\-*/<>!&|?:,;{}()]) ", r"\1", t)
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
        'if (r.kontakt){elZeilen.innerHTML="";elZeilen.hidden=true;',
        'if (r.kontakt) { elZeilen.innerHTML = ""; elZeilen.hidden = true;',
    )
    if teile[1]:
        kern = teile[1]
        if kern.endswith(ende_anker):
            kern = re.sub(r"\n[ \t]+", "\n", kern[:-len(ende_anker)]) + ende_anker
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

    for slug, s in seiten.items():
        html = re.sub(r"\n{2,}", "\n", re.sub(r"\n[ \t]+", "\n", layout(slug, s["title"], s["desc"], s["body"])))
        html = re.sub(r"[ \t]{2,}", " ", html)
        he = html.find("</head>")
        if he > 0:
            html = html[:he].replace("\n", "") + html[he:]
        html = re.sub(r"(</(?:div|section|header|footer|nav|main|aside|ul|ol|li|h[1-6]|p|tr|td|th|table|thead|tbody|form|figure|figcaption|details|summary|address|article|dl|dt|dd|noscript|head|body|html|script|style)>)\n(?=<)", r"\1", html)
        html = re.sub(r"(<(?:div|section|header|footer|nav|main|aside|ul|ol|li|table|thead|tbody|form|figure|dl|noscript|body|html)(?: [^>]*)?>)\n(?=<)", r"\1", html)
        html = re.sub(r"(<meta[^>]*>|<link[^>]*>|<title>[^<]*</title>)\n", r"\1", html)
        schreibe(os.path.join(OUT, slug), html)

    # Sitemap und robots
    urls = "".join(f"  <url><loc>{seiten_adresse(s)}</loc></url>\n"
                   for s in seiten if s not in ("404.html", "demo.html"))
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


if __name__ == "__main__":
    main()
