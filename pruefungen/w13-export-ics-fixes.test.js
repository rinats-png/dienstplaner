/* ==========================================================================
   W13 — P2-Korrekturen Datenexport & Kalender (6 Befunde aus Wave-13-Audit)

   1. vollExport / tabelleCSV: deutsches Dezimalkomma für wochenstunden und
      urlaubsanspruch sowie NFC-Normalisierung.
   2. objektberichtDatei: UTF-8-BOM wie server/lib/modul-objektberichtweg.mjs.
   3. CSV-Formelschutz: Unicode-Fullwidth-Präfixe (＝, ＋, －, ＠) in allen
      fünf Export-Helfern (csvText, objektberichtCsv, csvZelleSicher,
      ki-loeschkontrolle, csvFormelNeutralisieren).
   4. kalenderDatei: kein literales „undefined“ bei fehlendem Vor-/Betriebsnamen.
   5. geteilteAbschnitte / modul-geteilterdienst: „24:00“ als Abschnittsende
      erlaubt (Abschnitt 2 geht in ICS-Export/Feed nicht mehr verloren).
   6. rechnungPDF / rechnungHTML: kein literales „undefined“ bei fehlender ustId.
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { csvText } from "../src/csvfeld.js";
import { vollExport, tabelleCSV, rechnungPDF, rechnungHTML } from "../src/lib/fachlogik.js";
import { objektberichtDatei } from "../src/module/objektbericht-ausgabe.js";
import { objektberichtErzeugen } from "../server/lib/modul-objektberichtweg.mjs";
import { objektberichtCsv } from "../server/lib/modul-objektbericht.mjs";
import { csvZelleSicher } from "../server/funktionen/ki-kosten.mjs";
import { csvFormelNeutralisieren } from "../server/lib/abrechnung/betreiber-kpi-export.mjs";
import { erzeugeKiLoeschkontrolle, LOESCH_PRAEFIX_LOG } from "../server/lib/ki-loeschkontrolle.mjs";
import { kalenderDatei } from "../src/lib/kalenderdatei.js";
import { feedTermine } from "../server/lib/kalenderfeed.mjs";
import { baueICS, terminFehler } from "../server/funktionen/kalender.mjs";
import { geteilteAbschnitte, dauer } from "../server/lib/schutzpruefung.mjs";
import { pruefeGeteiltenDienst, istJeAbschnitt, geteilterdienstBefunde } from "../server/lib/modul-geteilterdienst.mjs";

const basisBetrieb = (extra = {}) => ({
  id: "m1",
  name: "Testbetrieb",
  pakete: ["sicherheit"],
  einstellungen: {
    branchenmodule: {
      posten: { an: true },
      objektbericht: { an: true, mitbestimmung: { grundlage: "BV 1/2026", bestaetigtAm: "2026-11-01T10:00:00Z" } },
    },
  },
  anker: "2026-12-07",
  zyklus: { wochen: 1, tage: ["F0"] },
  einheiten: [{ id: "e1", name: "Nord" }],
  standorte: [],
  qualifikationen: [],
  dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 }],
  personen: [{
    id: "p1",
    personalnummer: "1001",
    vorname: "Anna",
    nachname: "Mu\u0308ller",
    funktion: "Pflege",
    eintritt: "2025-01-01",
    wochenstunden: 38.5,
    urlaubsanspruch: 28.5,
    rolle: "mitarbeiter",
    qualifikationen: [],
    zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
    gruppe: 0,
    imSchichtdienst: true,
  }],
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  anfragen: [],
  protokoll: [],
  objekte: [{ id: "o1", name: "Objekt Nord", posten: [{ id: "po1", name: "Pforte", soll: { F: 1 }, qualifikationen: [] }] }],
  postenPlan: {},
  wachbuch: {},
  ...extra,
});

describe("W13 P2-Fixes: Datenexport & Kalender", () => {
  it("1. vollExport + tabelleCSV: deutsches Dezimalkomma und NFC-Normalisierung", () => {
    const vex = vollExport(basisBetrieb());
    expect(vex.personen[0].wochenstunden).toBe("38,5");
    expect(vex.personen[0].urlaubsanspruch).toBe("28,5");

    const csv = tabelleCSV(vex.personen);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(';"38,5";"28,5";');
    expect(csv).toContain("M\u00FCller");
    expect(csv).not.toContain("u\u0308");
  });

  it("2. objektberichtDatei: UTF-8-BOM wie Server-Endpunkt", () => {
    const m = basisBetrieb();
    const lokal = objektberichtDatei(
      { m, berichtZugriff: "voll", dienstzeit: () => [] },
      { objektId: "o1", von: "2026-12-01", bis: "2026-12-01" },
    );
    const server = objektberichtErzeugen({
      rolle: "leitung",
      roh: m,
      sicht: m,
      abfrage: { objekt: "o1", von: "2026-12-01", bis: "2026-12-01", format: "csv" },
    });
    expect(lokal.inhalt.startsWith("\uFEFF")).toBe(true);
    expect(server.csv.inhalt.startsWith("\uFEFF")).toBe(true);
    expect(lokal.inhalt).toBe(server.csv.inhalt);
  });

  it("3. CSV-Formelschutz entschärft Unicode-Fullwidth-Präfixe (＝, ＋, －, ＠)", async () => {
    const vektoren = ["\uFF1D1+1", "\uFF0B1+1", "\uFF0D1+1", "\uFF20SUM(1)"];
    for (const v of vektoren) {
      expect(csvText(v)).toBe(`'${v}`);
      expect(csvZelleSicher(v)).toBe(`'${v}`);
      expect(csvFormelNeutralisieren(v)).toBe(`'${v}`);
      const ob = objektberichtCsv({
        objekt: v,
        von: "2026-12-01",
        bis: "2026-12-01",
        tage: [],
        ereignisse: [],
      });
      expect(ob).toContain(`Objekt;'${v}`);
    }

    const mem = new Map();
    const id = "1700000000000-1-abcd";
    mem.set(`${LOESCH_PRAEFIX_LOG}${id}`, {
      version: 1,
      id,
      zeit: "2026-12-01T10:00:00Z",
      ereignis: "\uFF1D1+1",
      scopeHash: "a".repeat(64),
      anbieter: "\uFF0B2+2",
    });
    const store = {
      list: async ({ prefix }) => ({ blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
      get: async (key) => mem.get(key) ?? null,
      setJSON: async (key, val) => { mem.set(key, val); },
    };
    const dienst = erzeugeKiLoeschkontrolle({ store, hashKette: false });
    const exp = await dienst.exportiereProtokoll({ format: "csv" });
    expect(exp.daten).toContain("'\uFF1D1+1");
    expect(exp.daten).toContain("'\uFF0B2+2");
  });

  it("4. kalenderDatei: kein literales „undefined“ bei fehlendem Vor- oder Betriebsnamen", () => {
    const m = basisBetrieb({ name: undefined });
    const p = { ...m.personen[0], vorname: undefined, nachname: "Test" };
    m.personen = [p];
    m.abweichungen = { "p1|2026-12-01": "F" };
    const ics = kalenderDatei(m, p, ["2026-12-01"], { stempel: new Date("2026-12-01T12:00:00Z") });
    expect(ics).not.toContain("undefined");
    expect(ics).toContain("X-WR-CALNAME:Dienstplan Test\r\n");
    expect(ics).toContain("DESCRIPTION:7\\,5 h\r\n");

    const mOhneZeit = basisBetrieb({
      name: undefined,
      dienstarten: [{ id: "OU", name: "Bereitschaft", kurz: "OU", start: "", ende: "", pause: 0 }],
      abweichungen: { "p1|2026-12-01": "OU" },
    });
    const icsOhneZeit = kalenderDatei(mOhneZeit, { ...p, nachname: undefined }, ["2026-12-01"], { stempel: new Date("2026-12-01T12:00:00Z") });
    expect(icsOhneZeit).not.toContain("undefined");
    expect(icsOhneZeit).toContain("X-WR-CALNAME:Dienstplan\r\n");
    expect(icsOhneZeit).toContain("DESCRIPTION:ohne Uhrzeit\r\n");
  });

  it("5. geteilte Dienste mit Ende „24:00“ behalten beide Abschnitte in Dauer und ICS", () => {
    const da1 = { id: "S1", name: "Nacht Geteilt", start: "22:00", ende: "24:00", zweiterAbschnitt: { start: "01:00", ende: "04:00" }, pause: 0 };
    const da2 = { id: "S2", name: "Abend Geteilt", start: "16:00", ende: "20:00", zweiterAbschnitt: { start: "22:00", ende: "24:00" }, pause: 0 };
    expect(geteilteAbschnitte(da1)).toEqual({ abschnitte: [{ von: 1320, bis: 1440 }, { von: 1500, bis: 1680 }] });
    expect(geteilteAbschnitte(da2)).toEqual({ abschnitte: [{ von: 960, bis: 1200 }, { von: 1320, bis: 1440 }] });
    expect(pruefeGeteiltenDienst(da1)).toBeNull();
    expect(pruefeGeteiltenDienst(da2)).toBeNull();
    expect(dauer(da1)).toBe(5);
    expect(dauer(da2)).toBe(6);
    expect(istJeAbschnitt(da2, [{ start: "16:00", ende: "20:00" }, { start: "22:00", ende: "24:00" }])?.abschnitte).toEqual([{ istH: 4 }, { istH: 2 }]);
    expect(geteilteAbschnitte({ ...da1, zweiterAbschnitt: { start: "24:00", ende: "04:00" } })).toEqual({ fehler: "zeit" });
    expect(geteilteAbschnitte({ ...da1, start: "24:00", ende: "02:00" })).toEqual({ fehler: "zeit" });

    const mRuhe = basisBetrieb({
      pakete: ["klinik"],
      einstellungen: {
        branchenmodule: {
          geteilterdienst: { an: true, mitbestimmung: { grundlage: "BV 1/2026", bestaetigtAm: "2026-11-01T10:00:00Z" } },
        },
      },
      dienstarten: [da1, { id: "F8", name: "Früh 8", start: "08:00", ende: "16:00", pause: 30 }],
    });
    const befunde = geteilterdienstBefunde(mRuhe, da1, "2026-12-01", {
      person: mRuhe.personen[0],
      dienstAm: (_p, tag) => (tag === "2026-12-01" ? "S1" : tag === "2026-12-02" ? "F8" : null),
      auswerten: (_r, { wert }) => ({ status: wert < 11 ? "verletzt" : "ok" }),
    });
    expect(befunde.some((b) => b.regelId === "GETEILT-RUHE-01" && b.text.includes("Ruhezeit 4,0 h"))).toBe(true);

    const m = basisBetrieb({
      dienstarten: [da1, da2],
      abweichungen: { "p1|2026-12-01": "S1", "p1|2026-12-02": "S2" },
    });
    const termine = feedTermine(m, "p1", "2026-12-01", 2);
    expect(termine.every((t) => terminFehler(t) === null)).toBe(true);
    expect(termine.filter((t) => t.id.startsWith("d-p1-2026-12-01"))).toHaveLength(2);
    expect(termine.filter((t) => t.id.startsWith("d-p1-2026-12-02"))).toHaveLength(2);
    const icsFeed = baueICS(m.name, termine, new Date("2026-12-01T12:00:00Z"));
    expect(icsFeed).toContain("UID:d-p1-2026-12-01-2@centric-dienstplanung");
    expect(icsFeed).toContain("UID:d-p1-2026-12-02-2@centric-dienstplanung");

    const icsDl = kalenderDatei(m, m.personen[0], ["2026-12-01", "2026-12-02"], { stempel: new Date("2026-12-01T12:00:00Z") });
    expect(icsDl).toContain("UID:p1-2026-12-01-2@centric");
    expect(icsDl).toContain("UID:p1-2026-12-02-2@centric");
  });

  it("6. rechnungPDF und rechnungHTML geben bei fehlender ustId kein „undefined“ aus", () => {
    const rgOhne = {
      nummer: "RE-2026-1",
      datum: "2026-12-01",
      zeitraum: "12/2026",
      faellig: "2026-12-15",
      mandant: "Test Mandant",
      anschrift: "Musterstraße 1\n12345 Berlin",
      betreiber: {
        firma: "CENTRIC GmbH",
        anschrift: "Weg 2\n10115 Berlin",
        iban: "DE89370400440532013000",
        ustId: undefined,
        kleinunternehmer: false,
      },
      positionen: [{ text: "Basis", menge: "1×", einzel: "10,00 €", betrag: "10,00 €" }],
      netto: 10,
      steuersatz: 19,
      steuer: 1.9,
      brutto: 11.9,
    };
    const pdfStr = Buffer.from(rechnungPDF(rgOhne)).toString("latin1");
    const htmlStr = rechnungHTML(rgOhne);
    expect(pdfStr).not.toContain("undefined");
    expect(pdfStr).not.toContain("Umsatzsteuer-Identifikationsnummer");
    expect(htmlStr).not.toContain("undefined");
    expect(htmlStr).not.toContain("Umsatzsteuer-Identifikationsnummer");
    expect(htmlStr).not.toMatch(/<p[^>]*><br>/);

    const rgLeer = { ...rgOhne, betreiber: { ...rgOhne.betreiber, ustId: "   ", steuernummer: "12/345/67890", steuernummerBestaetigt: true } };
    expect(Buffer.from(rechnungPDF(rgLeer)).toString("latin1")).not.toContain("Umsatzsteuer-Identifikationsnummer");
    const htmlLeer = rechnungHTML(rgLeer);
    expect(htmlLeer).not.toContain("Umsatzsteuer-Identifikationsnummer");
    expect(htmlLeer).not.toMatch(/<p[^>]*><br>/);
    expect(htmlLeer).toContain(">Steuernummer 12/345/67890<br>");

    const rgMit = { ...rgOhne, betreiber: { ...rgOhne.betreiber, ustId: "DE123456789", ustIdBestaetigt: true } };
    expect(Buffer.from(rechnungPDF(rgMit)).toString("latin1")).toContain("Umsatzsteuer-Identifikationsnummer DE123456789");
    expect(rechnungHTML(rgMit)).toContain("Umsatzsteuer-Identifikationsnummer DE123456789");
  });
});
