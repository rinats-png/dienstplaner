/* ==========================================================================
   W26-W11 — Intelligence F10–F18 & 55-F7A (lokaler Tabellenimport)
   Prüft FE/BE-Anbindung, Dispatcher-Durchreichung, fail-closed Schutzgates,
   Credit-Sperren, Notschalter-Nachprüfung und Pflicht-Entwurfskennzeichnung
   (kiGestuetzt: true, entwurf: true, veroeffentlicht: false).
   Rein synthetische Daten, 0 Netzaufrufe.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { personalansatzMitDispatcher } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { leitstandMitDispatcher } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import {
  F13_SPEZIFIKATION,
  F16_SPEZIFIKATION,
  F17_SPEZIFIKATION,
  F18_SPEZIFIKATION,
  begutachten,
} from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { aenderungsuebersicht } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { altplanVorschau } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { f7aPaketPruefen } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { PLANERTEXT_AN } from "../server/lib/planer-erklaerung.mjs";
import { GEMINI_TARIF_DECKEL_BE02 } from "../server/lib/intelligence/transport/gemini-konstanten.mjs";
import { auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { Aenderungsuebersicht } from "../src/ansichten/intelligence/Aenderungsuebersicht.jsx";
import { GutachtenText } from "../src/ansichten/intelligence/Gutachten.jsx";
import { AltplanVorschau } from "../src/komponenten/altplan-vorschau.jsx";
import { LeitstandHinweise } from "../src/komponenten/leitstand-hinweise.jsx";

vi.setConfig({ testTimeout: 30000 });

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const HEUTE = "2026-11-16";
const ZR = { von: "2099-03-01", bis: "2099-03-31" };
const YM = "2099-03";
const AN = { prozess: () => "an", laufzeit: () => "an" };
const md = (n) => ({ mo_do: n, fr: n, sa: n, so: n });

const kiAn = (fnIds, extra = {}) => ({
  betrieb: { an: true, am: AM },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
  funktionen: Object.fromEntries(fnIds.map((f) => [f, { an: true, am: AM }])),
  ...extra,
});

const person = (id, rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: "e1",
  wochenstunden: 35,
  imSchichtdienst: rolle === "mitarbeiter",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const betrieb = (id, einstellungen = {}, extra = {}) => ({
  id,
  name: `Betrieb ${id}`,
  bundesland: "HB",
  einheiten: [{ id: "e1", name: "Station Eins", bedarf: { F: md(2) } }],
  dienstarten: [
    { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 0, mindest: md(2) },
  ],
  qualifikationen: [],
  personen: [
    person("lt", "leitung"),
    person("pl", "planer"),
    person("br", "betriebsrat"),
    person("m1", "mitarbeiter", { personalnummer: "910001" }),
    person("m2", "mitarbeiter", { personalnummer: "910002" }),
    person("m3", "mitarbeiter", { personalnummer: "910003" }),
    person("m4", "mitarbeiter", { personalnummer: "910004" }),
    person("m5", "mitarbeiter", { personalnummer: "910005" }),
  ],
  zyklus: { tage: ["F"] },
  anker: HEUTE,
  abweichungen: { "m1|2099-03-04": "F", "m2|2099-03-04": "F" },
  abwesenheiten: [],
  anfragen: [{ id: "a1", personId: "m1", typ: "tausch", status: "offen", von: HEUTE }],
  nachrichten: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, ...einstellungen },
  ...extra,
});

const fertig = (text, extraKz = {}) => ({
  ok: true,
  modus: "gemini_gateway",
  ergebnis: {
    status: "fertig",
    auftragId: "synthw1101",
    ergebnis: { text },
    kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true, ...extraKz },
  },
});

const fakeDispatcher = (ausfuehren) => ({
  status: vi.fn(() => ({ bereit: true })),
  ausfuehren: vi.fn(ausfuehren || (async () => fertig("Synthetischer Entwurf."))),
});

const erschoepftBuchung = {
  tarif: "intelligence",
  zusatzpakete: 0,
  verbrauchCredits: GEMINI_TARIF_DECKEL_BE02.intelligence.credits,
};

afterEach(() => {
  auswertungSchalterSetzen(null);
  delete process.env.CENTRIC_ALTPLAN_VORSCHAU;
  delete process.env.CENTRIC_KI_NOTSCHALTER;
});

describe("54-F10 & 54-F14: personalansatzMitDispatcher Härtung", () => {
  const m = betrieb("m-pa");
  const zr = { von: HEUTE, bis: "2026-11-22" };

  it("blockiert Fremd-/Demo-Sitzungen mit 0 Dispatcher-Aufrufen", async () => {
    const d = fakeDispatcher();
    for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter"]) {
      const r = await personalansatzMitDispatcher({
        dispatcher: d,
        sitzung: { rolle: "leitung", person: "lt", bestand: "r-pa", betrieb: 0, [flag]: true },
        funktion: "F10",
        sicht: m,
        zeitraum: zr,
        heute: HEUTE,
        imTarif: true,
      });
      expect(r.ok, flag).toBe(true);
      expect(r.zusammenfassung, flag).toBeNull();
    }
    expect(d.ausfuehren).not.toHaveBeenCalled();
  });

  it("verwirft überlange Texte (>4000 Zeichen) und fehlende/falsche Entwurfskennzeichnung", async () => {
    const lang = fakeDispatcher(async () => fertig("a".repeat(4001)));
    const rLang = await personalansatzMitDispatcher({
      dispatcher: lang, funktion: "F14", sicht: m, zeitraum: zr, heute: HEUTE, parameter: { personalansatz: 1 }, imTarif: true,
    });
    expect(rLang.zusammenfassung).toBeNull();

    const ohneVeroeff = fakeDispatcher(async () => ({
      ok: true,
      modus: "gemini_gateway",
      ergebnis: { status: "fertig", ergebnis: { text: "Ohne Zusatz." }, kennzeichnung: { kiGestuetzt: true, entwurf: true } },
    }));
    const rOhne = await personalansatzMitDispatcher({
      dispatcher: ohneVeroeff, funktion: "F10", sicht: m, zeitraum: zr, heute: HEUTE, imTarif: true,
    });
    expect(rOhne.zusammenfassung).toBeNull();
  });
});

describe("54-F11 & 54-F12: leitstandMitDispatcher & LeitstandHinweise", () => {
  const m = betrieb("m-ls");
  const zr = { von: "2026-11-01", bis: "2026-11-30" };

  it("prüft ISO-Datumsgrenzen, blockiert Fremdsitzungen und überlange Texte", async () => {
    const d = fakeDispatcher();
    expect((await leitstandMitDispatcher({ dispatcher: d, funktion: "F11", sicht: m, zeitraum: { von: "2026-02-30", bis: "2026-03-01" }, heute: HEUTE })).ok).toBe(false);
    expect((await leitstandMitDispatcher({ dispatcher: d, funktion: "F12", sicht: m, zeitraum: { von: "2026-11-30", bis: "2026-11-01" }, heute: HEUTE })).ok).toBe(false);
    expect((await leitstandMitDispatcher({ dispatcher: d, funktion: "F12", sicht: m, zeitraum: zr, heute: "ungueltig" })).ok).toBe(false);

    const rDemo = await leitstandMitDispatcher({
      dispatcher: d,
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-ls", betrieb: 0, demo: true },
      funktion: "F12",
      sicht: m,
      zeitraum: zr,
      heute: HEUTE,
    });
    expect(rDemo.ok).toBe(true);
    expect(rDemo.zusammenfassung).toBeNull();
    expect(d.ausfuehren).not.toHaveBeenCalled();

    const lang = fakeDispatcher(async () => fertig("x".repeat(4001)));
    const rLang = await leitstandMitDispatcher({ dispatcher: lang, funktion: "F12", sicht: m, zeitraum: zr, heute: HEUTE });
    expect(rLang.zusammenfassung).toBeNull();
  });

  it("LeitstandHinweise zeigt Entwurfstext nur bei vollständiger Kennzeichnung und escaped HTML", () => {
    auswertungSchalterSetzen({ leitstandHinweise: true });
    const sitz = { person: { id: "lt", rolle: "leitung" }, mandant: m };
    const basis = { art: "abschluss", ym: "2026-11", punkte: [], nichtBewertet: [] };

    const okHtml = renderToStaticMarkup(h(LeitstandHinweise, {
      sitz,
      start: {
        ...basis,
        zusammenfassung: {
          verfuegbar: true,
          text: "<b>Hinweis</b>",
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        },
      },
    }));
    expect(okHtml).toContain("KI-Entwurf (nicht veröffentlicht):");
    expect(okHtml).toContain("&lt;b&gt;Hinweis&lt;/b&gt;");

    for (const badKz of [
      { kiGestuetzt: true, entwurf: true, veroeffentlicht: true },
      { kiGestuetzt: true, entwurf: true },
      { kiGestuetzt: false, entwurf: true, veroeffentlicht: false },
    ]) {
      const badHtml = renderToStaticMarkup(h(LeitstandHinweise, {
        sitz,
        start: { ...basis, zusammenfassung: { verfuegbar: true, text: "VerbotenText", kennzeichnung: badKz } },
      }));
      expect(badHtml).not.toContain("VerbotenText");
    }
  });
});

describe("54-F13, 54-F16, 54-F17: BE-02 Gates & Pflichtkennzeichnung", () => {
  it("PLANERTEXT_AN=true für deterministischen Pfad; Spezifikationen bleiben tief eingefroren", () => {
    expect(PLANERTEXT_AN).toBe(true);
    expect(F13_SPEZIFIKATION.erklaerModul).toBe("planer-erklaerung (server/lib)");
    for (const spec of [F13_SPEZIFIKATION, F16_SPEZIFIKATION, F17_SPEZIFIKATION, F18_SPEZIFIKATION]) {
      expect(Object.isFrozen(spec)).toBe(true);
      expect(spec.pflichtKennzeichnung).toEqual({ kiGestuetzt: true, entwurf: true, veroeffentlicht: false });
    }
  });
});

describe("54-F15, 54-F18 & 55-F7A: Kern- und UI-Pflichtkennzeichnung", () => {
  it("54-F15: aenderungsuebersicht lehnt veroeffentlicht: true und fehlendes veroeffentlicht fail-closed ab", async () => {
    const alt = betrieb("m-f15", { kiSteuerung: kiAn(["F15"]) }, { abweichungen: { "m1|2099-03-04": "F" } });
    const neu = betrieb("m-f15", { kiSteuerung: kiAn(["F15"]) }, { abweichungen: { "m1|2099-03-04": "" } });
    for (const kz of [
      { kiGestuetzt: true, entwurf: true, veroeffentlicht: true, geprueft: true },
      { kiGestuetzt: true, entwurf: true, geprueft: true },
    ]) {
      const gw = {
        ausfuehren: vi.fn(async () => ({
          status: "fertig",
          auftragId: "synthf1501",
          ergebnis: { text: "Darf nicht durch." },
          kennzeichnung: kz,
        })),
      };
      const r = await aenderungsuebersicht({
        sitzung: { rolle: "leitung", person: "lt", bestand: "r-f15", betrieb: 0 },
        anfrage: { zeitraum: ZR },
        heute: HEUTE,
        ladeBestand: async () => ({ version: 9, mandanten: [neu] }),
        ladeVergleich: async () => ({ version: 9, mandanten: [alt] }),
        schalter: AN,
        funktionenFreigegeben: ["F15"],
        gateway: gw,
      });
      expect(r.zusammenfassung.verfuegbar).toBe(false);
    }

    const htmlBad = renderToStaticMarkup(h(Aenderungsuebersicht, {
      rolle: "leitung",
      uebersicht: {
        status: "ok",
        ereignisse: [],
        zaehler: { neu: 0, geaendert: 0, entfernt: 0 },
        zusammenfassung: {
          verfuegbar: true,
          text: "DarfNichtSichtbarSein",
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: true, geprueft: true },
        },
      },
    }));
    expect(htmlBad).not.toContain("DarfNichtSichtbarSein");

    const f15Src = await readFile(path.join(WURZEL, "src/ansichten/intelligence/Aenderungsuebersicht.jsx"), "utf8");
    expect(f15Src.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/\bKI\b/);
    const ctxSrc = await readFile(path.join(WURZEL, "server/lib/intelligence/funktionen/aenderungs-kontext.mjs"), "utf8");
    expect(ctxSrc).toContain("export function dispatcherBruecke(");
  });

  it("54-F18: begutachten verwirft überlange Texte (>4000 Zeichen), Klarnamen und unbelegte Zahlen; GutachtenText prüft Kennzeichnung strikt", async () => {
    const d = fakeDispatcher(async () => fertig("g".repeat(4001)));
    const r = await begutachten({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-f18", betrieb: 0 },
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [betrieb("m-f18", { kiSteuerung: kiAn(["F18"]) })] }),
      freigegeben: true,
      dispatcher: d,
    });
    expect(r.zusammenfassung).toBeUndefined();

    const rPii = await begutachten({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-f18", betrieb: 0 },
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [betrieb("m-f18", { kiSteuerung: kiAn(["F18"]) })] }),
      freigegeben: true,
      dispatcher: fakeDispatcher(async () => fertig("Hinweis zu Vorm1 Nachm1 im Plan.")),
    });
    expect(rPii.zusammenfassung).toBeUndefined();

    const rZahl = await begutachten({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-f18", betrieb: 0 },
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [betrieb("m-f18", { kiSteuerung: kiAn(["F18"]) })] }),
      freigegeben: true,
      dispatcher: fakeDispatcher(async () => fertig("Es gibt 99999 kritische Konflikte.")),
    });
    expect(rZahl.zusammenfassung).toBeUndefined();

    // (a) Positivfall: sauberer Entwurfstext liefert gekennzeichnete Zusammenfassung.
    const rOk = await begutachten({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-f18", betrieb: 0 },
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [betrieb("m-f18", { kiSteuerung: kiAn(["F18"]) })] }),
      freigegeben: true,
      dispatcher: fakeDispatcher(async () => fertig("Zusammenfassung ohne Personenbezug.")),
    });
    expect(rOk.zusammenfassung).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: "Zusammenfassung ohne Personenbezug.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });

    // (b) Direkter Aufruf ohne rohMandant nutzt den rohen Mandanten (inkl. notfallkontakt) für die Sperrliste.
    const mNotfall18 = betrieb("m-f18-nf", { kiSteuerung: kiAn(["F18"]) });
    mNotfall18.personen[3].notfallkontakt = "Zita Notfallkontakt";
    const rNotfall18 = await begutachten({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-f18", betrieb: 0 },
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [mNotfall18] }),
      freigegeben: true,
      dispatcher: fakeDispatcher(async () => fertig("Kontaktperson Zita Notfallkontakt erwähnt.")),
    });
    expect(rNotfall18.zusammenfassung).toBeUndefined();

    // (d) Ungültiges oder abweichendes rohMandant (auch {} bei fehlender id) blockiert fail-closed mit 0 Dispatcher-Aufrufen.
    const mOhneId = betrieb("m-f18-noid", { kiSteuerung: kiAn(["F18"]) });
    delete mOhneId.id;
    for (const [rohMandant, base] of [
      [{ id: "anderer-mandant" }, betrieb("m-f18", { kiSteuerung: kiAn(["F18"]) })],
      [null, betrieb("m-f18", { kiSteuerung: kiAn(["F18"]) })],
      [{}, mOhneId],
    ]) {
      const dBad = fakeDispatcher(async () => fertig("Darf nicht aufgerufen werden."));
      const rBad = await begutachten({
        sitzung: { rolle: "leitung", person: "lt", bestand: "r-f18", betrieb: 0 },
        anfrage: { ym: YM },
        heute: HEUTE,
        ladeBestand: async () => ({ version: 9, mandanten: [base] }),
        freigegeben: true,
        dispatcher: dBad,
        rohMandant,
      });
      expect(rBad.zusammenfassung).toBeUndefined();
      expect(dBad.ausfuehren).not.toHaveBeenCalled();
    }

    const html = renderToStaticMarkup(h(GutachtenText, {
      ergebnis: {
        gut: [],
        konflikte: [],
        eng: [],
        empfehlung: "Test",
        hinweis: "Hinweis",
        zusammenfassung: {
          verfuegbar: true,
          text: "DarfNichtDurch",
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: true },
        },
      },
    }));
    expect(html).not.toContain("DarfNichtDurch");
  });

  it("55-F7A: altplanVorschau lehnt veroeffentlicht: true, fehlendes veroeffentlicht und Fremdsitzung ab; UI escaped KI-Entwurf", async () => {
    const m = betrieb("m-f7a", { kiSteuerung: kiAn(["F7A"]) });
    const paket = JSON.stringify({
      schemaVersion: "1",
      funktion: "F7A",
      aufbau: "liste",
      spalten: [
        { index: 0, ueberschrift: "Personalnummer", art: "feldname", personenSpalte: true, proben: [] },
        { index: 1, ueberschrift: "Datum", art: "feldname", personenSpalte: false, proben: ["9.9.9"] },
        { index: 2, ueberschrift: "Kuerzel", art: "feldname", personenSpalte: false, proben: ["A"] },
      ],
    });
    expect(f7aPaketPruefen(paket)).toBe(true);

    for (const kz of [
      { kiGestuetzt: true, entwurf: true, veroeffentlicht: true },
      { kiGestuetzt: true, entwurf: true },
    ]) {
      const d = fakeDispatcher(async () => ({
        ok: true,
        modus: "gemini_gateway",
        ergebnis: { status: "fertig", ergebnis: { text: "Unsicher" }, kennzeichnung: kz },
      }));
      const r = await altplanVorschau({
        sitzung: { rolle: "leitung", person: "lt", bestand: "r-f7a", betrieb: 0 },
        anfrage: { zeilen: [{ personalnummer: "910001", datum: "2099-03-04", kuerzel: "F" }] },
        heute: HEUTE,
        ladeBestand: async () => ({ version: 9, mandanten: [m] }),
        schalter: AN,
        funktionenFreigegeben: ["F7A"],
        dispatcher: d,
        maskiertesPaket: paket,
      });
      expect(r.zusammenfassung.verfuegbar).toBe(false);
    }

    const dDemo = fakeDispatcher();
    await expect(altplanVorschau({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-f7a", betrieb: 0, demo: true },
      anfrage: { zeilen: [{ personalnummer: "910001", datum: "2099-03-04", kuerzel: "F" }] },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
      dispatcher: dDemo,
      maskiertesPaket: paket,
    })).resolves.toMatchObject({ zusammenfassung: { verfuegbar: false } });
    expect(dDemo.ausfuehren).not.toHaveBeenCalled();

    const dPii = fakeDispatcher(async () => fertig("Spalte passt zu Vorm1 Nachm1."));
    await expect(altplanVorschau({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-f7a", betrieb: 0 },
      anfrage: { zeilen: [{ personalnummer: "910001", datum: "2099-03-04", kuerzel: "F" }] },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
      dispatcher: dPii,
      maskiertesPaket: paket,
    })).resolves.toMatchObject({ zusammenfassung: { verfuegbar: false } });

    const dInvalidSp = fakeDispatcher(async () => fertig("Spaltenstruktur erkannt."));
    await expect(altplanVorschau({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-f7a", betrieb: 0 },
      anfrage: { zeilen: [{ personalnummer: "910001", datum: "2099-03-04", kuerzel: "F" }] },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
      dispatcher: dInvalidSp,
      maskiertesPaket: paket,
      sperrliste: null,
    })).resolves.toMatchObject({ zusammenfassung: { verfuegbar: false } });
    expect(dInvalidSp.ausfuehren).not.toHaveBeenCalled();

    // (c) Leere/lückenhafte Sperrliste wird VOR dispatcher.ausfuehren() abgewiesen (0 Aufrufe).
    for (const spBad of [{}, { luecke: true }]) {
      const dSp = fakeDispatcher(async () => fertig("Spaltenstruktur erkannt."));
      await expect(altplanVorschau({
        sitzung: { rolle: "leitung", person: "lt", bestand: "r-f7a", betrieb: 0 },
        anfrage: { zeilen: [{ personalnummer: "910001", datum: "2099-03-04", kuerzel: "F" }] },
        heute: HEUTE,
        ladeBestand: async () => ({ version: 9, mandanten: [m] }),
        schalter: AN,
        funktionenFreigegeben: ["F7A"],
        dispatcher: dSp,
        maskiertesPaket: paket,
        sperrliste: spBad,
      })).resolves.toMatchObject({ zusammenfassung: { verfuegbar: false } });
      expect(dSp.ausfuehren).not.toHaveBeenCalled();
    }

    // (b) Direkter Aufruf ohne sperrliste nutzt den rohen Mandanten (inkl. notfallkontakt).
    const mNotfall7a = betrieb("m-f7a-nf", { kiSteuerung: kiAn(["F7A"]) });
    mNotfall7a.personen[3].notfallkontakt = "Zita Notfallkontakt";
    const dNf7a = fakeDispatcher(async () => fertig("Hinweis für Zita Notfallkontakt."));
    await expect(altplanVorschau({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-f7a", betrieb: 0 },
      anfrage: { zeilen: [{ personalnummer: "910001", datum: "2099-03-04", kuerzel: "F" }] },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [mNotfall7a] }),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
      dispatcher: dNf7a,
      maskiertesPaket: paket,
    })).resolves.toMatchObject({ zusammenfassung: { verfuegbar: false } });

    auswertungSchalterSetzen({ altplanVorschau: true });
    const sitz = { person: { id: "lt", rolle: "leitung" }, mandant: m };
    const startBasis = (zusammenfassung) => ({
      tabelle: [],
      antwort: {
        status: "ok",
        herkunft: [{ zeile: 2 }],
        uebersprungen: [],
        vorschau: {
          zeitraum: { von: "2099-03-04", bis: "2099-03-04" },
          zahlen: { abwesenheit: 0 },
          einstufung: { sicher: [], bittePruefen: [], nichtErkannt: [] },
          nichtZugeordnet: {},
          unterschied: { zeilen: [] },
          konflikte: [],
          konflikteStatus: "ok",
          zusammenfassung,
        },
      },
    });
    const okHtml = renderToStaticMarkup(h(AltplanVorschau, {
      sitz,
      start: startBasis({
        verfuegbar: true,
        text: "<script>alert(1)</script>Spaltenhinweis",
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      }),
    }));
    expect(okHtml).toContain("KI-Entwurf (nicht veröffentlicht):");
    expect(okHtml).toContain("&lt;script&gt;alert(1)&lt;/script&gt;Spaltenhinweis");
    expect(okHtml).not.toContain("<script>");

    const badHtml = renderToStaticMarkup(h(AltplanVorschau, {
      sitz,
      start: startBasis({
        verfuegbar: true,
        text: "DarfNichtErscheinen",
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: true },
      }),
    }));
    expect(badHtml).not.toContain("DarfNichtErscheinen");
  });
});

describe("HTTP-Endpunkte: Credit-Sperre (F15, F18, F7A) & Notschalter-Nachprüfung (F7A)", () => {
  let wurzel, laden, daten, gutachtenMod, aenderungenMod, altplanMod, regelMod, B, kontoSchreiben, ablageSchluessel, schutz, standMod;
  let gutGrenze, aenGrenze, altGrenze;
  let seq = 0;
  const T = {};

  const reqSenden = async (handler, pfad, { rumpf, token } = {}) => {
    seq += 1;
    const headers = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "content-type": "application/json",
      "x-forwarded-for": `10.88.${Math.floor(seq / 250)}.${seq % 250}`,
    };
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: "POST",
      headers,
      body: JSON.stringify(rumpf ?? {}),
    }), {});
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, json, text };
  };

  async function sitzung(code, rolle, personId, mandantId, raum) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `${rolle} ${personId}`,
      bestand: raum,
      rolle,
      person: personId,
      betrieb: 0,
      mandantId,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const r = await reqSenden(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
    expect(r.json.token, JSON.stringify(r)).toBeTruthy();
    return r.json.token;
  }

  const schreiben = (raum, m) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Test" });

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w26-w11-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-fuer-pruefung-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    gutGrenze = { ...schutz.GRENZEN.gutachten };
    aenGrenze = { ...schutz.GRENZEN.planaenderungen };
    altGrenze = { ...schutz.GRENZEN.altplanvorschau };
    schutz.GRENZEN.gutachten = { ...gutGrenze, versuche: 10000 };
    schutz.GRENZEN.planaenderungen = { ...aenGrenze, versuche: 10000 };
    schutz.GRENZEN.altplanvorschau = { ...altGrenze, versuche: 10000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    gutachtenMod = await import("../server/funktionen/gutachten.mjs");
    aenderungenMod = await import("../server/funktionen/planaenderungen.mjs");
    altplanMod = await import("../server/funktionen/altplan.mjs");
    regelMod = await import("../server/funktionen/regel-erklaerer.mjs");
    B = await import("../server/lib/bestand.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    standMod = await import("../server/lib/aenderungsstand.mjs");

    const fns = ["F15", "F16", "F17", "F18", "F7A"];
    await schreiben("r-ok", betrieb("m-ok", { kiSteuerung: kiAn(fns) }));
    await schreiben("r-leer", betrieb("m-leer", { kiSteuerung: kiAn(fns) }, { intelligenceBuchung: erschoepftBuchung }));

    const vorStand = {
      version: "aenderungen-0.1",
      von: ZR.von,
      bis: ZR.bis,
      personen: ["m1", "m2"],
      dienste: { F: { kurz: "F", beginn: "06:00", ende: "14:00" } },
      zellen: {
        m1: Array.from({ length: 31 }, () => ""),
        m2: Array.from({ length: 31 }, () => "F"),
      },
    };
    expect(await standMod.standSchreiben(laden(), { raum: "r-ok", person: "lt", betrieb: "m-ok", art: "voll" }, vorStand)).toBe(true);
    expect(await standMod.standSchreiben(laden(), { raum: "r-leer", person: "lt", betrieb: "m-leer", art: "voll" }, vorStand)).toBe(true);

    T.ltOk = await sitzung("W11A-LTOK-0001", "leitung", "lt", "m-ok", "r-ok");
    T.ltLeer = await sitzung("W11B-LTLR-0002", "leitung", "lt", "m-leer", "r-leer");
  });

  afterAll(async () => {
    if (schutz && gutGrenze) schutz.GRENZEN.gutachten = gutGrenze;
    if (schutz && aenGrenze) schutz.GRENZEN.planaenderungen = aenGrenze;
    if (schutz && altGrenze) schutz.GRENZEN.altplanvorschau = altGrenze;
    delete process.env.CENTRIC_ALTPLAN_VORSCHAU;
    delete process.env.CENTRIC_KI_NOTSCHALTER;
    delete process.env.CENTRIC_DATEN;
    delete process.env.CENTRIC_ABLAGE;
    delete process.env.CENTRIC_PFEFFER;
    if (wurzel) await rm(wurzel, { recursive: true, force: true }).catch(() => {});
  });

  it("erschöpfte Credits blockieren Dispatcher-Aufrufe bei F15, F18 und F7A (fail-closed deterministischer Kern)", async () => {
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    const d = fakeDispatcher();

    const r15 = await reqSenden((req) => aenderungenMod.planaenderungenBehandeln(req, true, { dispatcher: d }), "/api/planaenderungen", {
      token: T.ltLeer,
      rumpf: { zeitraum: ZR },
    });
    expect(r15.status).toBe(200);
    expect(r15.json.zusammenfassung.verfuegbar).toBe(false);

    const r18 = await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: d }), "/api/gutachten", {
      token: T.ltLeer,
      rumpf: { ym: YM },
    });
    expect(r18.status).toBe(200);
    expect(r18.json.zusammenfassung).toBeUndefined();

    const r7a = await reqSenden((req) => altplanMod.altplanBehandeln(req, { dispatcher: d }), "/api/altplan-vorschau", {
      token: T.ltLeer,
      rumpf: { tabelle: [["Personalnummer", "Datum", "Kuerzel"], ["910001", "04.03.2099", "F"]] },
    });
    expect(r7a.status).toBe(200);
    expect(r7a.json.vorschau.zusammenfassung.verfuegbar).toBe(false);

    expect(d.ausfuehren).not.toHaveBeenCalled();
  });

  it("55-F7A: Notschalter während laufendem Dispatcher-Aufruf bricht fail-closed mit 404 ab; gültiges maskiertes Paket liefert KI-Entwurf", async () => {
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    const tabelle = [["Personalnummer", "Datum", "Kuerzel"], ["910001", "04.03.2099", "F"]];

    const dOk = fakeDispatcher(async ({ anfrage }) => {
      expect(f7aPaketPruefen(anfrage.eingabe.fremdtext[0])).toBe(true);
      return fertig("Spaltenstruktur erkannt.");
    });
    const rOk = await reqSenden((req) => altplanMod.altplanBehandeln(req, { dispatcher: dOk }), "/api/altplan-vorschau", {
      token: T.ltOk,
      rumpf: { tabelle },
    });
    expect(rOk.status).toBe(200);
    expect(dOk.ausfuehren).toHaveBeenCalledTimes(1);
    expect(rOk.json.vorschau.zusammenfassung).toEqual({
      verfuegbar: true,
      text: "Spaltenstruktur erkannt.",
      quelle: "gemini",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });

    const dKill = fakeDispatcher(async () => {
      process.env.CENTRIC_KI_NOTSCHALTER = "true";
      return fertig("Darf nicht ausgeliefert werden.");
    });
    const rKill = await reqSenden((req) => altplanMod.altplanBehandeln(req, { dispatcher: dKill }), "/api/altplan-vorschau", {
      token: T.ltOk,
      rumpf: { tabelle },
    });
    expect(rKill.status).toBe(404);
  });

  it("54-F16 & 54-F17: Route trägt kiDispatcher: true-Metadaten und bleibt deterministisch", async () => {
    expect(regelMod.config).toEqual({
      path: ["/api/regel-uebersetzen", "/api/regel-konflikte"],
      rumpfMax: 16 * 1024,
      lesegrenze: true,
      kiDispatcher: true,
    });
    const r16 = await reqSenden(regelMod.default, "/api/regel-uebersetzen", {
      token: T.ltOk,
      rumpf: { satz: "Nach Nachtdienst kein Frühdienst" },
    });
    expect(r16.status).toBe(200);
    expect(r16.json.funktion).toBe("F16");

    const r17 = await reqSenden(regelMod.default, "/api/regel-konflikte", {
      token: T.ltOk,
      rumpf: {},
    });
    expect(r17.status).toBe(200);
    expect(r17.json.funktion).toBe("F17");
  });

  it("54-F18 & 55-F7A HTTP: rohes notfallkontakt wird geblockt und werfendes dispatcher.status() fällt deterministisch zurück", async () => {
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    const mNf = betrieb("m-nf-http", { kiSteuerung: kiAn(["F18", "F7A"]) });
    mNf.personen[3].notfallkontakt = "Berta Geheimkontakt";
    await schreiben("r-nf-http", mNf);
    const tokNf = await sitzung("W26-NF-LT-1", "leitung", "lt", "m-nf-http", "r-nf-http");

    const dNf18 = fakeDispatcher(async () => fertig("Bezug auf Berta Geheimkontakt im Plan."));
    const r18Nf = await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: dNf18 }), "/api/gutachten", {
      token: tokNf,
      rumpf: { ym: YM },
    });
    expect(r18Nf.status).toBe(200);
    expect(r18Nf.json.zusammenfassung).toBeUndefined();

    const dNf7a = fakeDispatcher(async () => fertig("Bezug auf Berta Geheimkontakt in Spalte."));
    const r7aNf = await reqSenden((req) => altplanMod.altplanBehandeln(req, { dispatcher: dNf7a }), "/api/altplan-vorschau", {
      token: tokNf,
      rumpf: { tabelle: [["Personalnummer", "Datum", "Kuerzel"], ["910001", "04.03.2099", "F"]] },
    });
    expect(r7aNf.status).toBe(200);
    expect(r7aNf.json.vorschau.zusammenfassung.verfuegbar).toBe(false);

    const dThrows = {
      status: vi.fn(() => { throw new Error("kaputt"); }),
      ausfuehren: vi.fn(async () => fertig("Darf nicht laufen.")),
    };
    const r18Throw = await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: dThrows }), "/api/gutachten", {
      token: T.ltOk,
      rumpf: { ym: YM },
    });
    expect(r18Throw.status).toBe(200);
    expect(r18Throw.json.zusammenfassung).toBeUndefined();
    expect(dThrows.ausfuehren).not.toHaveBeenCalled();
  });
});
