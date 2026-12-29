/* ==========================================================================
   W-KI-FIX-VERIFIER — Regressionsprüfungen für alle 7 Defekte aus W-KI-05B
   (0 EUR lokal, ausschließlich synthetische Daten, keine Sicherheitsschwächung)

   1. CRITICAL (54-F13): planvorschlag-fakten.mjs `leckPruefen` ohne False-Positive
      auf erfuellungsbericht `kategorien[0..6].grund`, während `grund` auf Personen-/
      Abwesenheitsobjekten und Gesundheits-/Klarnamenwerte in `grund` gesperrt bleiben.
   2. HIGH (54-F4/F10/F11/F12/F14): rechenkern-gegenrechnung.mjs befüllt `erlaubteDaten`
      aus exakten Paket-/Zeitraumgrenzen (und fakt.datum), erfundene Daten bleiben P-10.
   3. HIGH (54-F6/F7A/F8/F11/F12/F14/F16/F17): `GEMINI_SYSTEM_ANWEISUNG` verlangt ISO
      `YYYY-MM-DD`; pruefer.mjs & ausgabeZahlenInMenge erkennen deutsche `DD.MM.YYYY`-Daten
      ausschließlich bei exakter Übereinstimmung mit `erlaubt.daten` / `erlaubteDaten`.
   4. HIGH (54-F18): pruefer.mjs `DOMAINARTIG` nimmt nur exakt in `paket.fakten`
      vorkommende gepunktete Schlüssel aus (keine echten TLDs/Domains/URLs/E-Mails).
   5. HIGH (54-F9): (a) suche.mjs filtert schwache fachfremde Krankmeldung-Tailtreffer
      bei „Der erste Plan Schritt für Schritt“ heraus, ohne Krankmeldungsfragen zu öffnen;
      (b) pruefer.mjs erlaubt „einmal“/„einmalig*“ nur eng belegt in F9-Hilfetext-Blöcken
      ohne Frequenzangaben, während „Einmal pro Woche.“ / unbelegetes „einmal“ P-02 bleibt.
   6. LOW (54-F5): `GEMINI_F5_UEBERSETZUNG_ANWEISUNG` schließt die Mitübersetzung von
      „Stichworte: “ (etwa als „Keywords: “) explizit aus.
   7. LOW (54-F17): vorgabenKonflikte liefert niemals literales „undefined“, wenn
      `vorgabe.name` fehlt.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { ausgabePruefen, erlaubtAusPaket } from "../server/lib/intelligence/gateway/pruefer.mjs";
import { sperrlisteBilden, leckPruefen } from "../server/lib/intelligence/leckpruefung.mjs";
import { planvorschlagMitDispatcher, planvorschlagKennzahlenGeprueft, planvorschlagTextZulaessig } from "../server/lib/intelligence/funktionen/planvorschlag-fakten.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";
import { leitstandKennzahlenGeprueft } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { ausgabeZahlenInMenge } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { GEMINI_SYSTEM_ANWEISUNG, GEMINI_F5_UEBERSETZUNG_ANWEISUNG } from "../server/lib/intelligence/transport/http-transport.mjs";
import { personalansatzGegenrechnung } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { gutachtenGegenrechnung } from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { planvorschlagGegenrechnung } from "../server/lib/intelligence/funktionen/planvorschlag-fakten.mjs";
import { suchen } from "../server/lib/intelligence/hilfe/suche.mjs";
import { korpusFuerRolle } from "../server/lib/intelligence/hilfe/korpus.mjs";
import { hilfeBeantworten } from "../server/lib/intelligence/hilfe/assistent.mjs";
import { vorgabenKonflikte } from "../server/lib/vorgaben-konflikte.mjs";
import { BERICHT_RANGFOLGE } from "../server/lib/engine/erfuellungsbericht.mjs";
import { bestand, S } from "./intelligence-gateway-fixture.mjs";

const HEUTE = "2026-12-28";
const ZR_DEZ = { von: "2026-12-01", bis: "2026-12-31" };
const SPERR = sperrlisteBilden(bestand().mandanten[0], { raum: "raum-a" });

function berichtSynthetisch(overrides = {}) {
  return {
    ok: true,
    ym: "2026-12",
    startwert: 1,
    massgeblich: { kategorie: "gesetz", status: "nicht-bewertbar" },
    erstesProblem: null,
    zusammenfassung: {
      kategorien: { erfuellt: 0, erfuelltImVorschlag: 0, verletzt: 0, offen: 0, nichtBewertbar: 7 },
      stellen: { gesamt: 2, voll: 2, offen: 0, bedarfOffen: false },
      qualifikation: { stellen: 0, offen: 0 },
      eigeneEinteilungen: 2,
      konflikte: { gesamt: 0, gelistet: 0, abgeschnitten: false, mitWegen: 0, wegeUnvollstaendig: 0, ursacheUnvollstaendig: 0 },
    },
    kategorien: BERICHT_RANGFOLGE.map((kategorie, rang) => ({
      kategorie,
      rang,
      status: "nicht-bewertbar",
      grund: kategorie === "besetzung" ? "bedarf_nicht_festgelegt" : "keine_vorgabe",
    })),
    konflikte: [],
    ...overrides,
  };
}

function f13Dispatcher(text) {
  return {
    ausfuehren: vi.fn(async () => ({
      ok: true,
      modus: "gemini_gateway",
      ergebnis: {
        status: "fertig",
        ergebnis: { text },
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      },
    })),
    status: () => ({ bereit: true }),
  };
}

describe("1. CRITICAL (54-F13): planvorschlagMitDispatcher leckPruefen ohne grund-Kollision", () => {
  it("lässt gültigen 7-Kategorien-Erfüllungsbericht (inkl. vorgaben[].grund, konflikte[].grund, varianten[].bericht) an den Dispatcher", async () => {
    const bericht = berichtSynthetisch({
      zusammenfassung: {
        kategorien: { erfuellt: 0, erfuelltImVorschlag: 0, verletzt: 0, offen: 0, nichtBewertbar: 7 },
        stellen: { gesamt: 2, voll: 1, offen: 1, bedarfOffen: false },
        qualifikation: { stellen: 0, offen: 0 },
        eigeneEinteilungen: 1,
        konflikte: { gesamt: 1, gelistet: 1, abgeschnitten: false, mitWegen: 0, wegeUnvollstaendig: 0, ursacheUnvollstaendig: 0 },
        vorgabenNichtImPlan: [{ vorgabeId: "v1", regelart: "musterregel", staerke: "soll", grund: "nicht_unterstuetzt" }],
      },
      kategorien: BERICHT_RANGFOLGE.map((kategorie, rang) => ({
        kategorie,
        rang,
        status: "nicht-bewertbar",
        grund: kategorie === "verteilung" ? "keine_vorgabe" : "keine_anforderung",
        ...(kategorie === "verteilung" ? { vorgaben: [{ vorgabeId: "v2", staerke: "soll", status: "nicht-bewertbar", grund: "kleine_gruppe", kleineGruppe: true, personen: 2 }] } : {}),
      })),
      konflikte: [{ datum: "2026-12-05", dienstId: "F", art: "besetzung", fehlt: 1, qualFehlt: false, fehlendeQualifikationen: [], ursache: "grund", regeln: [], grund: "vorgabe", wegeStatus: "keine", wege: [] }],
    });
    const varianteBericht = berichtSynthetisch();
    const dispatcher = f13Dispatcher("Entwurf 2026-12-01 bis 2026-12-31: 1 offene Stelle.");
    const res = await planvorschlagMitDispatcher({
      sitzung: S.leitung,
      bericht,
      varianten: [{ schluessel: "ausgewogen", bericht: varianteBericht }],
      ym: "2026-12",
      freigegeben: true,
      planertextFreigegeben: true,
      dispatcher,
      sperrliste: SPERR,
    });
    expect(res.ok).toBe(true);
    expect(res.e17Gesperrt).toBe(false);
    expect(dispatcher.ausfuehren).toHaveBeenCalledTimes(1);
    expect(res.zusammenfassung).toMatchObject({ verfuegbar: true });
    expect(planvorschlagKennzahlenGeprueft(bericht)).not.toBeNull();
    expect(planvorschlagTextZulaessig("Garantiert rechtssicher.")).toBe(false);
  });

  it("blockiert weiter Gesundheits-/Klarnamenwerte in kategorien[].grund sowie grund auf fremden/Abwesenheits-Objekten", async () => {
    expect(leckPruefen({ abwesenheit: { grund: "urlaub" } }, SPERR).ok).toBe(false);
    expect(leckPruefen({ abwesenheit: { grund: "urlaub" } }, SPERR).befunde[0].kategorie).toBe("FELD_VERBOTEN");

    for (const bad of [
      berichtSynthetisch({ kategorien: [{ kategorie: "gesetz", rang: 0, status: "nicht-bewertbar", grund: "krank" }] }),
      berichtSynthetisch({ kategorien: [{ kategorie: "gesetz", rang: 0, status: "nicht-bewertbar", grund: "Weberknecht" }] }),
      berichtSynthetisch({ kategorien: [{ kategorie: "gesetz", rang: 0, status: "nicht-bewertbar", grund: "freitext mit leerzeichen" }] }),
      berichtSynthetisch({ kategorien: [{ kategorie: "gesetz", rang: 0, status: "nicht-bewertbar", grund: { attest: true } }] }),
      berichtSynthetisch({ grund: "keine_vorgabe" }),
      berichtSynthetisch({ personen: [{ id: "p1", grund: "urlaub" }] }),
      berichtSynthetisch({ kategorien: [{ kategorie: "gesetz", rang: 0, status: "nicht-bewertbar", extra: { grund: "keine_vorgabe" } }] }),
    ]) {
      const dispatcher = f13Dispatcher("Entwurf.");
      const res = await planvorschlagMitDispatcher({
        sitzung: S.leitung,
        bericht: bad,
        ym: "2026-12",
        freigegeben: true,
        planertextFreigegeben: true,
        dispatcher,
        sperrliste: SPERR,
      });
      expect(dispatcher.ausfuehren, JSON.stringify(bad)).not.toHaveBeenCalled();
      expect(res.zusammenfassung).toBeNull();
    }
  });
});

describe("2. HIGH (54-F4/F10/F11/F12/F14): rechenkern-gegenrechnung erlaubteDaten", () => {
  it("erlaubt exakte Zeitraum-/Tagesdaten für F4/F11/F12 und blockiert erfundene Daten weiter mit ok:false", () => {
    const m = {
      id: "m-ls",
      name: "Testbetrieb",
      bundesland: "HB",
      einheiten: [{ id: "e1", name: "Bereich Nord" }],
      qualifikationen: [],
      dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } }],
      personen: [
        { id: "lt", vorname: "Alex", nachname: "Muster", bereich: "e1", wochenstunden: 38, qualifikationen: [], rolle: "leitung", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "ma", vorname: "Sam", nachname: "Beispiel", bereich: "e1", wochenstunden: 38, qualifikationen: [], rolle: "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
      abweichungen: {},
      abwesenheiten: [],
      anfragen: [{ id: "a1", personId: "ma", typ: "tausch", status: "offen", datum: HEUTE }],
      nachrichten: [],
      einstellungen: { ruhezeit: 11, maxFolge: 6, maxUrlaubJeEinheit: 2 },
    };
    for (const fn of ["F4", "F11", "F12"]) {
      const fakten = leitstandKennzahlenGeprueft(fn, m, HEUTE, "2026-12");
      expect(Array.isArray(fakten) && fakten.length > 0, fn).toBe(true);
      const pruefer = rechenkernGegenrechnungErzeugen({ sichtFuer: () => m, heute: HEUTE });
      const paket = { funktion: fn, zeitraum: ZR_DEZ, fakten };
      expect(pruefer({ ausgabe: { text: `Zeitraum ${ZR_DEZ.von} bis ${ZR_DEZ.bis}, Stand ${HEUTE}.` }, paket }), `${fn} iso`).toEqual({ ok: true });
      expect(pruefer({ ausgabe: { text: "Zeitraum 01.12.2026 bis 31.12.2026, Stand 28.12.2026." }, paket }), `${fn} de`).toEqual({ ok: true });
      expect(pruefer({ ausgabe: { text: "Unbelegtes Datum 2026-12-24." }, paket }), `${fn} fake iso`).toEqual({ ok: false });
      expect(pruefer({ ausgabe: { text: "Unbelegtes Datum 24.12.2026." }, paket }), `${fn} fake de`).toEqual({ ok: false });
    }
  });
});

describe("3. HIGH (54-F6/F7A/F8/F11/F12/F14/F16/F17): ISO-Prompt & deutsche Datumsprüfung", () => {
  it("GEMINI_SYSTEM_ANWEISUNG fordert explizit ISO YYYY-MM-DD (und behält Pflichtbegriffe)", () => {
    expect(GEMINI_SYSTEM_ANWEISUNG).toContain("YYYY-MM-DD");
    expect(GEMINI_SYSTEM_ANWEISUNG).toContain("DD.MM.YYYY");
    for (const teil of ["paket", "fremdtext", "Alias", "\"text\"", "\"bausteine\"", "JSON"]) {
      expect(GEMINI_SYSTEM_ANWEISUNG, teil).toContain(teil);
    }
  });

  it("pruefer.mjs und ausgabeZahlenInMenge akzeptieren DD.MM.YYYY nur bei exakter Mitgliedschaft in erlaubten Paketdaten", () => {
    const paket = {
      schemaVersion: "1.0",
      funktion: "F6",
      zeitraum: { von: "2026-12-01", bis: "2026-12-31" },
      fakten: [{ id: "f.0", feld: "plan.dienste", art: "datum", wert: "2026-12-28" }],
    };
    expect(ausgabePruefen({ ausgabe: { text: "Stichtag 28.12.2026 im Zeitraum 01.12.2026 bis 31.12.2026." }, paket, sperrliste: SPERR }).ok).toBe(true);
    expect(ausgabePruefen({ ausgabe: { text: "Am 28.12.2026." }, paket, sperrliste: SPERR }).ok).toBe(true);
    for (const bad of [
      "Am 24.12.2026.",
      "Am 31.02.2026.",
      "Am 15.03.1985.",
      "Wert 28.12.20261.",
      "Wert 1.28.12.2026.",
      "Am 28.12.2026 und 29.12.2026.",
    ]) {
      const r = ausgabePruefen({ ausgabe: { text: bad }, paket, sperrliste: SPERR });
      expect(r.ok, bad).toBe(false);
    }
    expect(ausgabeZahlenInMenge({ text: "Am 28.12.2026." }, new Set(), { erlaubteDaten: ["2026-12-28"] })).toBe(true);
    expect(ausgabeZahlenInMenge({ text: "Am 24.12.2026." }, new Set(), { erlaubteDaten: ["2026-12-28"] })).toBe(false);
    expect(ausgabeZahlenInMenge({ text: "Wert 28.12.20261." }, new Set(), { erlaubteDaten: ["2026-12-28"] })).toBe(false);
    expect(ausgabeZahlenInMenge({ text: "Wert 28.12.2026.5." }, new Set(), { erlaubteDaten: ["2026-12-28"] })).toBe(false);
    // Leck-Prüfung sperrt weiter echte Telefonnummern, Geburtsdaten (TT.MM.JJJJ) und Telefon-Muster mit Bindestrich.
    expect(leckPruefen(["Geburtsdatum 12.05.1990."], SPERR).ok).toBe(false);
    expect(leckPruefen(["Rueckruf 01.02.2026-99."], SPERR).ok).toBe(false);
    expect(leckPruefen(["Rueckruf 0171-23-456789."], SPERR).ok).toBe(false);
  });
});

describe("4. HIGH (54-F18): DOMAINARTIG nimmt nur echte gepunktete Paket-Schlüssel aus", () => {
  const f18Paket = {
    schemaVersion: "1.0",
    funktion: "F18",
    zeitraum: ZR_DEZ,
    fakten: [
      { id: "f.0", feld: "kennzahl.wert", ref: "plan.dienste", art: "zahl", wert: 4 },
      { id: "f.1", feld: "kennzahl.wert", ref: "gutachten.eingeteilt", art: "zahl", wert: 3 },
      { id: "f.2", feld: "kennzahl.wert", ref: "gutachten.offen", art: "zahl", wert: 1 },
    ],
  };

  it("akzeptiert wörtlich zitierte Paket-Schlüssel plan.dienste, gutachten.eingeteilt, gutachten.offen", () => {
    expect(erlaubtAusPaket(f18Paket).paketSchluessel.has("plan.dienste")).toBe(true);
    const r = ausgabePruefen({
      ausgabe: { text: "plan.dienste 4 und gutachten.eingeteilt 3 und gutachten.offen 1." },
      paket: f18Paket,
      sperrliste: SPERR,
    });
    expect(r).toMatchObject({ ok: true });
  });

  it("blockiert echte Domains, URLs, E-Mails, Subdomains und TLD-Endungen weiter strikt mit P-05", () => {
    const poisoned = {
      ...f18Paket,
      fakten: [...f18Paket.fakten, { id: "f.9", feld: "kennzahl.wert", ref: "evil.com", art: "zahl", wert: 0 }],
    };
    for (const bad of [
      "Siehe evil.com",
      "Siehe foo.de",
      "https://plan.dienste",
      "http://evil.example/test",
      "www.gutachten.offen",
      "mail@plan.dienste",
      "plan.dienste.evil.com",
      "gutachten.unbekannt",
    ]) {
      const r = ausgabePruefen({ ausgabe: { text: bad }, paket: poisoned, sperrliste: SPERR });
      expect(r.ok, bad).toBe(false);
      expect(r.codes, bad).toContain("P-05");
    }
  });
});

describe("5. HIGH (54-F9): Hilfe-Relevanz & eng begrenztes „einmal“", () => {
  it("5a: „Der erste Plan Schritt für Schritt“ zieht keine fachfremden modell:false-Krankmeldungstexte mehr an und erlaubt LLM-Aufruf", async () => {
    const korpus = korpusFuerRolle("leitung");
    const treffer = suchen("Der erste Plan Schritt für Schritt", korpus);
    expect(treffer.map((t) => t.id)).toEqual(["h-erster-plan"]);
    for (const t of treffer) {
      expect(korpus.find((d) => d.id === t.id)?.modell).not.toBe(false);
    }

    const gateway = {
      ausfuehren: vi.fn(async () => ({
        status: "fertig",
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        ergebnis: { text: "Öffne Team und Personal." },
      })),
    };
    const antwort = await hilfeBeantworten({
      rolle: "leitung",
      frage: "Der erste Plan Schritt für Schritt",
      modus: "an",
      gateway,
      sitzung: S.leitung,
    });
    expect(gateway.ausfuehren).toHaveBeenCalledTimes(1);
    expect(antwort.modell.status).toBe("fertig");

    // Echte Krankmeldungsfragen und Ausfallfragen bleiben strikt gesperrt (0 Gateway-Aufrufe).
    const gwSick = { ausfuehren: vi.fn() };
    for (const q of ["Wie melde ich mich krank?", "Krankmeldung erfassen", "Ausfall ersetzen"]) {
      const r = await hilfeBeantworten({ rolle: "leitung", frage: q, modus: "an", gateway: gwSick, sitzung: S.leitung });
      expect(r.modell.status, q).toBe("nicht_verfuegbar");
    }
    expect(gwSick.ausfuehren).not.toHaveBeenCalled();
  });

  it("5b: erlaubt „einmal“ / „einmalig*“ nur belegt im F9-Hilfetext ohne Frequenzangabe; blockiert Missbrauch weiter als P-02", () => {
    const doc = korpusFuerRolle("leitung").find((d) => d.id === "h-personen-einladen");
    const f9Einladen = {
      schemaVersion: "1.0",
      funktion: "F9",
      zeitraum: null,
      fakten: [],
      fremdtext: [
        { kapselId: "k0", text: "Frage: Wie lade ich Personen ein?" },
        { kapselId: "k1", text: `Hilfetext ${doc.id} – ${doc.titel}: ${doc.text}` },
      ],
    };
    expect(ausgabePruefen({ ausgabe: { text: doc.text }, paket: f9Einladen, sperrliste: SPERR })).toMatchObject({ ok: true });
    expect(ausgabePruefen({ ausgabe: { text: "Der einmalige Zugangscode gilt nur für diese Person." }, paket: f9Einladen, sperrliste: SPERR })).toMatchObject({ ok: true });

    // Frequenzbehauptungen, unbelegte Verwendung, Frage-Selbsteinschleusung, Gesundheit und andere Zahlwörter bleiben gesperrt.
    for (const bad of ["Einmal pro Woche.", "Einmal je Monat.", "Der Code erscheint zweimal.", "Das ist krank."]) {
      const r = ausgabePruefen({ ausgabe: { text: bad }, paket: f9Einladen, sperrliste: SPERR });
      expect(r.ok, bad).toBe(false);
    }
    const f9OhneEinmal = {
      schemaVersion: "1.0",
      funktion: "F9",
      zeitraum: null,
      fakten: [],
      fremdtext: [
        { kapselId: "k0", text: "Frage: Kann ich einmal pro Woche prüfen?" },
        { kapselId: "k1", text: "Hilfetext h-tausch – Tausch: Öffne Mein Plan." },
      ],
    };
    expect(ausgabePruefen({ ausgabe: { text: "Das gilt nur einmal." }, paket: f9OhneEinmal, sperrliste: SPERR }).codes).toContain("P-02");
    const leerF2 = { schemaVersion: "1.0", funktion: "F2", zeitraum: ZR_DEZ, fakten: [] };
    expect(ausgabePruefen({ ausgabe: { text: "Einmal pro Woche." }, paket: leerF2, sperrliste: SPERR }).codes).toContain("P-02");
  });
});

describe("6. LOW (54-F5): Stichworte-Präfix in GEMINI_F5_UEBERSETZUNG_ANWEISUNG", () => {
  it("weist explizit an, das Präfix „Stichworte: “ nicht als „Keywords: “ mitzuübersetzen", () => {
    expect(GEMINI_F5_UEBERSETZUNG_ANWEISUNG).toContain("Stichworte: ");
    expect(GEMINI_F5_UEBERSETZUNG_ANWEISUNG).toContain("Keywords: ");
    expect(GEMINI_F5_UEBERSETZUNG_ANWEISUNG).toMatch(/nicht\s+mit\s*übersetzt|nicht\s+ausgegeben/i);
  });
});

describe("7. LOW (54-F17): vorgabenKonflikte ohne literales „undefined“", () => {
  it("fällt sauber auf vorgabe.id bzw. „Regel“ zurück, wenn vorgabe.name fehlt", () => {
    const konflikte = vorgabenKonflikte({
      vorgaben: [
        { id: "v-min", status: "aktiv", regelart: "zaehlregel", staerke: "muss", parameter: { ereignis: "N", richtung: "mindestens", grenze: 6, fenster: { art: "kalendermonat" } } },
        { id: "v-max", status: "aktiv", regelart: "zaehlregel", staerke: "soll", parameter: { ereignis: "N", richtung: "hoechstens", grenze: 3, fenster: { art: "kalendermonat" } } },
      ],
    });
    expect(konflikte).toHaveLength(1);
    expect(konflikte[0].namen).toEqual(["v-min", "v-max"]);
    expect(konflikte[0].weg).toContain("v-max");
    expect(JSON.stringify(konflikte)).not.toContain("undefined");

    const ohneId = vorgabenKonflikte({
      vorgaben: [
        { name: "  ", status: "aktiv", regelart: "zaehlregel", staerke: "muss", parameter: { ereignis: "N", richtung: "mindestens", grenze: 6, fenster: { art: "kalendermonat" } } },
        { name: null, status: "aktiv", regelart: "zaehlregel", staerke: "soll", parameter: { ereignis: "N", richtung: "hoechstens", grenze: 3, fenster: { art: "kalendermonat" } } },
      ],
    });
    expect(ohneId).toHaveLength(1);
    expect(ohneId[0].namen).toEqual(["Regel", "Regel"]);
    expect(ohneId[0].weg).toContain("Regel");
    expect(JSON.stringify(ohneId)).not.toContain("undefined");
  });
});

describe("8. P1-4 (App #164 Re-Verify): erlaubteZeiten, erlaubteRefs, erlaubteDaten, DOMAINARTIG & F9-Zahlwörter", () => {
  it("8a: ausgabeZahlenInMenge erlaubt ausschließlich gelistete HH:MM-Zeiten und ziffernhaltige Fact-Refs", () => {
    expect(ausgabeZahlenInMenge(
      { text: "Beginn 06:00, Ende 14:00, ref Konflikt.0.wert.0: 6, Konflikt.0.wert.1: 3." },
      new Set([6, 3]),
      { erlaubteZeiten: ["06:00", "14:00"], erlaubteRefs: ["konflikt.0.wert.0", "konflikt.0.wert.1"] },
    )).toBe(true);
    // Unbelegte Uhrzeit, unbelegte Ref, oder nackte Zahl werden weiterhin fail-closed verworfen.
    expect(ausgabeZahlenInMenge(
      { text: "Beginn 07:15." },
      new Set(),
      { erlaubteZeiten: ["06:00", "14:00"] },
    )).toBe(false);
    expect(ausgabeZahlenInMenge(
      { text: "Ref konflikt.1.wert.0: 6." },
      new Set([6]),
      { erlaubteRefs: ["konflikt.0.wert.0"] },
    )).toBe(false);
    expect(ausgabeZahlenInMenge(
      { text: "Wert 13." },
      new Set([10]),
      { jeRef: new Map([["f13.stellen_gesamt", 10]]) },
    )).toBe(false);
    expect(ausgabeZahlenInMenge(
      { text: "Beginn 06:00:59." },
      new Set([59]),
      { erlaubteZeiten: ["06:00"] },
    )).toBe(false);
    expect(ausgabeZahlenInMenge(
      { text: "f13.stellen_gesamt: 10." },
      new Set([10]),
      { jeRef: new Map([["f13.stellen_gesamt", 10]]) },
    )).toBe(true);
  });

  it("8b: personalansatzGegenrechnung, gutachtenGegenrechnung & planvorschlagGegenrechnung akzeptieren Paket-Daten/-Zeiten/-Dauern", () => {
    expect(personalansatzGegenrechnung({
      ausgabe: { text: "Im Zeitraum von 2026-12-28 bis 2027-01-03: basis_befundeRuhezeit: 1, differenz_befundeRuhezeit: 0." },
      paket: {
        funktion: "F14",
        zeitraum: { von: "2026-12-28", bis: "2027-01-03" },
        fakten: [
          { feld: "kennzahl.wert", ref: "basis_befundeRuhezeit", art: "zahl", wert: 1 },
          { feld: "kennzahl.wert", ref: "variante_befundeRuhezeit", art: "zahl", wert: 1 },
          { feld: "kennzahl.wert", ref: "differenz_befundeRuhezeit", art: "zahl", wert: 0 },
        ],
      },
    }).ok).toBe(true);
    expect(personalansatzGegenrechnung({
      ausgabe: { text: "Am 2026-12-24: basis_befundeRuhezeit: 1." },
      paket: {
        funktion: "F14",
        zeitraum: { von: "2026-12-28", bis: "2027-01-03" },
        fakten: [{ feld: "kennzahl.wert", ref: "basis_befundeRuhezeit", art: "zahl", wert: 1 }],
      },
    }).ok).toBe(false);

    expect(gutachtenGegenrechnung({
      ausgabe: { text: "Zeitraum: 2026-12-01 bis 2026-12-31. Befund 2026-12-02. Dienst 06:00 bis 14:00, 480 min. gutachten.eingeteilt: 4." },
      paket: {
        funktion: "F18",
        zeitraum: { von: "2026-12-01", bis: "2026-12-31" },
        fakten: [
          { feld: "kennzahl.wert", ref: "gutachten.eingeteilt", art: "zahl", wert: 4 },
          { feld: "befund.regel", art: "datum", datum: "2026-12-02", wert: "2026-12-02" },
          { feld: "dienstart.beginn", art: "zeit", wert: "06:00" },
          { feld: "dienstart.ende", art: "zeit", wert: "14:00" },
          { feld: "dienstart.dauer", art: "zahl", wert: 480 },
        ],
      },
    }).ok).toBe(true);
    expect(gutachtenGegenrechnung({
      ausgabe: { text: "Dienst 06:00 bis 14:00, 481 min. gutachten.eingeteilt: 4." },
      paket: {
        funktion: "F18",
        zeitraum: { von: "2026-12-01", bis: "2026-12-31" },
        fakten: [
          { feld: "kennzahl.wert", ref: "gutachten.eingeteilt", art: "zahl", wert: 4 },
          { feld: "dienstart.beginn", art: "zeit", wert: "06:00" },
          { feld: "dienstart.ende", art: "zeit", wert: "14:00" },
          { feld: "dienstart.dauer", art: "zahl", wert: 480 },
        ],
      },
    }).ok).toBe(false);

    expect(planvorschlagGegenrechnung({
      ausgabe: { text: "Für den Zeitraum 2026-12-01 bis 2026-12-31: f13.stellen_gesamt: 10, f13.stellen_voll: 8." },
      paket: {
        funktion: "F13",
        zeitraum: { von: "2026-12-01", bis: "2026-12-31" },
        fakten: [
          { feld: "kennzahl.wert", ref: "f13.stellen_gesamt", art: "zahl", wert: 10 },
          { feld: "kennzahl.wert", ref: "f13.stellen_voll", art: "zahl", wert: 8 },
        ],
      },
    }).ok).toBe(true);
  });

  it("8c: pruefer.mjs akzeptiert f13.stellen_gesamt und konflikt.0.wert.0, sperrt fremde Domains und unbelegte Ziffern", () => {
    const f13 = {
      schemaVersion: "1.0",
      funktion: "F13",
      zeitraum: ZR_DEZ,
      fakten: [
        { id: "f.0", feld: "kennzahl.wert", ref: "f13.stellen_gesamt", art: "zahl", wert: 10 },
        { id: "f.1", feld: "kennzahl.wert", ref: "f13.stellen_voll", art: "zahl", wert: 8 },
      ],
    };
    expect(ausgabePruefen({
      ausgabe: { text: "Im Zeitraum 2026-12-01 bis 2026-12-31: f13.stellen_gesamt: 10, f13.stellen_voll: 8." },
      paket: f13,
      sperrliste: SPERR,
    })).toMatchObject({ ok: true });
    expect(ausgabePruefen({ ausgabe: { text: "Siehe example.com" }, paket: f13, sperrliste: SPERR }).codes).toContain("P-05");
    expect(ausgabePruefen({ ausgabe: { text: "Wert 13." }, paket: f13, sperrliste: SPERR }).codes).toContain("P-02");

    const f17 = {
      schemaVersion: "1.0",
      funktion: "F17",
      zeitraum: ZR_DEZ,
      fakten: [
        { id: "f.0", feld: "kennzahl.wert", ref: "konflikte.anzahl", art: "zahl", wert: 1 },
        { id: "f.1", feld: "kennzahl.wert", ref: "konflikt.0.wert.0", art: "zahl", wert: 6 },
        { id: "f.2", feld: "kennzahl.wert", ref: "konflikt.0.wert.1", art: "zahl", wert: 3 },
      ],
    };
    expect(ausgabePruefen({
      ausgabe: { text: "konflikte.anzahl: 1, Konflikt.0.wert.0: 6, Konflikt.0.wert.1: 3." },
      paket: f17,
      sperrliste: SPERR,
    })).toMatchObject({ ok: true });
    expect(ausgabePruefen({
      ausgabe: { text: "konflikt.9.wert.0: 6." },
      paket: f17,
      sperrliste: SPERR,
    }).ok).toBe(false);
  });

  it("8d: pruefer.mjs erlaubt in F9 nur wörtlich im Hilfetext belegte Zahlwörter (nie Frage-Selbsteinschleusung oder erfundene Zahlwörter)", () => {
    const doc = korpusFuerRolle("leitung").find((d) => d.id === "h-erster-plan");
    const f9Plan = {
      schemaVersion: "1.0",
      funktion: "F9",
      zeitraum: null,
      fakten: [],
      fremdtext: [
        { kapselId: "k0", text: "Frage: Der erste Plan Schritt für Schritt in sieben Schritten" },
        { kapselId: "k1", text: `Hilfetext ${doc.id} – ${doc.titel}: ${doc.text}` },
      ],
    };
    expect(ausgabePruefen({ ausgabe: { text: doc.text }, paket: f9Plan, sperrliste: SPERR })).toMatchObject({ ok: true });
    for (const bad of ["Das hat fünf Schritte.", "Das hat sieben Schritte."]) {
      expect(ausgabePruefen({ ausgabe: { text: bad }, paket: f9Plan, sperrliste: SPERR }).codes, bad).toContain("P-02");
    }
    // Verb „achten“ im Hilfetext darf unbelegtes Ordinal „am achten Tag“ nicht freigeben.
    const f9Achten = {
      schemaVersion: "1.0",
      funktion: "F9",
      zeitraum: null,
      fakten: [],
      fremdtext: [
        { kapselId: "k0", text: "Frage: Worauf soll ich achten?" },
        { kapselId: "k1", text: "Hilfetext h-test – Test: Bitte auf Ruhezeiten achten." },
      ],
    };
    expect(ausgabePruefen({ ausgabe: { text: "Bitte am achten Tag prüfen." }, paket: f9Achten, sperrliste: SPERR }).codes).toContain("P-02");
    // Nicht-Kennzahl-Ref (`regel.art`) mit Ziffern darf nicht als Ziffern-Maskierung dienen.
    const f17RegelRef = {
      schemaVersion: "1.0",
      funktion: "F17",
      zeitraum: ZR_DEZ,
      fakten: [{ id: "f.0", feld: "regel.art", ref: "admin.99.x1", art: "kennung", wert: "zaehlregel" }],
    };
    expect(erlaubtAusPaket(f17RegelRef).paketSchluesselMitZiffern.has("admin.99.x1")).toBe(false);
  });
});
