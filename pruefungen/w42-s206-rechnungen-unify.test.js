/* ==========================================================================
   W42-S206 — Kanonische Rechnungsvereinheitlichung (db.rechnungen <-> Track B)
   & T1-1 EN-16931-Regelkennzeichnung (ID 65):

     1. Alle 6 kommerziellen 01.02.2027-Schutzschalter strikt geschlossen
        (BUCHUNG_AKTIV, LIVE_ZAHLUNG_FREIGEGEBEN, SEPA_AUTO_EINZUG_ERLAUBT,
        AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN, AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
        AUTO_MAHNUNG_LIVE_FREIGEGEBEN === false) sowie GoBD-/ID-65-Unveränderlichkeit.
     2. T1-1: EN-16931-Fehlermeldungen nennen explizit "BT-2 / BR-3" und "BT-44 / BR-7".
     3. Reine kanonische Projektion & Deduplizierung (0-%-USt.-Schutz, Storno-Gegenbelege,
        strikte Mandanten- und Raumtrennung ohne Cross-Tenant-Merge).
     4. Server-Synchronisationsbrücke & einheitliche Lesesicht über /api/abrechnung/*,
        /api/bank-abgleich/uebersicht, /api/zahlungsstatus, /api/zahlungsstatus/rechnung-html
        und mandantVerzugLesen (für Betreiber & berechtigte Kundenrollen leitung/kunde).
     5. UI-Parität & Crystal-1.5-Hygiene in BetreiberRechnungen, BetreiberDetail
        und TrackBRechnungenListe.

   Ausschließlich synthetische Prüfdaten (0 Secrets, 0 externe Aufrufe).
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  BUCHUNG_AKTIV,
  LIVE_ZAHLUNG_FREIGEGEBEN,
} from "../server/lib/zahlungsadapter.mjs";
import { SEPA_AUTO_EINZUG_ERLAUBT } from "../server/lib/sepa-mandat.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
  ABRECHNUNG_SPERREN,
  abrechnungBehandeln,
} from "../server/funktionen/abrechnung.mjs";
import {
  RECHNUNG_CODE,
  rechnungenPruefen,
} from "../server/lib/rechnungsausgang.mjs";
import {
  RECHNUNG_ERSTELLUNG_FEHLERCODES,
  rechnungErstellen,
  rechnungSpeichernUnveraenderlich,
} from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import {
  XRechnungValidierungsFehler,
  xrechnungXmlErzeugen,
} from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import {
  rechnungSaldoBerechnen,
  zustandErstellen,
} from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import {
  kanonischerRechnungsausgangZusammenfuehren,
  bestandRechnungenZuTrackBEintraegen,
  kanonischeZahlungsstatusRechnungenZusammenfuehren,
} from "../server/lib/abrechnung/rechnungen-kanonisch.mjs";
import {
  bestandRechnungenInTrackBSynchronisieren,
  kanonischenAbrechnungZustandLaden,
} from "../server/lib/abrechnung/rechnungen-bruecke.mjs";
import { ABRECHNUNG_ZUSTAND_KEY } from "../server/lib/bank/bank-abgleich.mjs";
import { erzeugeBankAbgleichHandler } from "../server/funktionen/bank-abgleich.mjs";
import {
  zahlungsstatusBehandeln,
  mandantVerzugLesen,
} from "../server/funktionen/zahlungsstatus.mjs";
import {
  BetreiberRechnungen,
  TrackBRechnungenListe,
  istTrackBRechnung,
} from "../src/ansichten/betreiberrechnungen.jsx";
import { BetreiberDetail } from "../src/ansichten/betreiberdetail.jsx";

const WIRT = "127.0.0.1:3000";
const FEST_ISO = "2027-01-15T10:00:00.000Z";
const SYNTH_PFEFFER = ["synth", "w42", "s206", "unify", "nicht", "prod", "0001"].join("-");

function baueReq(pfad, { methode = "GET", token = null, body = undefined } = {}) {
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": "10.42.6.1",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function synthBetreiber(zusatz = {}) {
  return {
    firma: "CENTRIC Synthetik",
    anschrift: "Musterweg 10, 10115 Berlin",
    ustId: "",
    iban: "",
    steuersatz: 19,
    zahlungsziel: 14,
    ...zusatz,
  };
}

describe("W42-S206 & T1-1: Schutzschalter, GoBD-Unveränderlichkeit & EN-16931-Regelcodes", () => {
  it("hält alle 6 kommerziellen 01.02.2027-Schutzschalter strikt geschlossen", () => {
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(false);
    for (const wert of Object.values(ABRECHNUNG_SPERREN)) {
      expect(wert).toBe(false);
    }
  });

  it("wahrt die Unveränderlichkeit festgeschriebener Bestands- und Track-B-Rechnungen (ID 65)", async () => {
    const mandanten = [{ id: "m-1", name: "Synth Haus", status: "aktiv" }];
    const altRg = {
      nummer: "R-2026-0001",
      datum: "2026-12-01",
      faellig: "2026-12-15",
      zeitraum: "Dezember 2026",
      monat: "2026-12",
      mandantId: "m-1",
      mandant: "Synth Haus",
      anschrift: "Musterstr. 1, 10115 Berlin",
      betreiber: synthBetreiber(),
      positionen: [{ text: "Grundtarif", menge: "1", einzel: "100,00 €", betrag: "100,00 €" }],
      netto: 100,
      steuersatz: 19,
      steuer: 19,
      brutto: 119,
      standorte: 1,
      personen: 10,
      tarif: "basis",
      lfd: 1,
      erstellt: "2026-12-01T10:00:00.000Z",
    };

    const manipuliert = rechnungenPruefen(
      [{ ...altRg, brutto: 99 }],
      [altRg],
      { mandanten, heute: "2026-12-20", jetzt: "2026-12-20T10:00:00.000Z" },
    );
    expect(manipuliert.fehler?.code).toBe(RECHNUNG_CODE.UNVERAENDERLICH);

    const map = new Map();
    const memStore = {
      async get(k) { return map.has(k) ? structuredClone(map.get(k)) : null; },
      async setJSON(k, v) { map.set(k, structuredClone(v)); },
      async setJSONWennNeu(k, v) {
        if (map.has(k)) return false;
        map.set(k, structuredClone(v));
        return true;
      },
    };
    const erstellt = await rechnungErstellen(memStore, {
      modus: "test",
      art: "einmalig",
      mandantId: "m-1",
      vertragId: "vt-1",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-20",
      ustSatz: 19,
      betreiber: { firma: "CENTRIC Synthetik", anschrift: "Musterstr. 1, 10115 Berlin" },
      positionen: [{ text: "Grundtarif", mengeZahl: 1, einzelCent: 10000 }],
      jetztIso: "2026-12-20T10:00:00.000Z",
    });
    expect(erstellt.ok).toBe(true);
    const ueberschreiben = await rechnungSpeichernUnveraenderlich(memStore, erstellt.rechnung);
    expect(ueberschreiben.ok).toBe(false);
    expect(ueberschreiben.code).toBe(RECHNUNG_ERSTELLUNG_FEHLERCODES.RECHNUNG_UNVERAENDERLICH);
  });

  it("T1-1: nennt explizit BT-2 / BR-3 und BT-44 / BR-7 bei fehlendem Ausstellungsdatum bzw. Käufernamen", () => {
    let fehler = null;
    try {
      xrechnungXmlErzeugen({
        nummer: "TEST-2026-0001",
        datum: "",
        faellig: "2027-01-15",
        mandant: "",
        empfaengerName: "",
        positionen: [{ text: "Basis", menge: "1", einzelCent: 6900, steuersatz: 19 }],
        betreiber: {
          firma: "CENTRIC Synthetik",
          strasse: "Musterstr. 1",
          plz: "10115",
          ort: "Berlin",
          land: "DE",
          email: "rechnung@centric.invalid",
          telefon: "+49 30 123456",
          kontaktName: "Abrechnung",
        },
      }, { strict: true });
    } catch (e) {
      fehler = e;
    }
    expect(fehler).toBeInstanceOf(XRechnungValidierungsFehler);
    expect(fehler.fehlend).toEqual(expect.arrayContaining([
      expect.stringContaining("BT-2 / BR-3"),
      expect.stringContaining("BT-44 / BR-7"),
    ]));
  });
});

describe("W42-S206: Reine kanonische Projektion, Deduplizierung, Storno & Mandantentrennung", () => {
  it("führt db.rechnungen und Track B dublettenfrei zusammen, schützt 0 % USt. und trennt Mandanten/Räume strikt", () => {
    const bestand = [
      {
        nummer: "R-2026-RC0",
        mandantId: "m-alpha",
        mandant: "Alpha GmbH",
        raum: "raum-a",
        datum: "2026-12-01",
        faellig: "2026-12-15",
        monat: "2026-12",
        zeitraum: "Dezember 2026",
        personen: 12,
        netto: 69,
        steuersatz: 0,
        steuer: 0,
        brutto: 69,
        positionen: [{ text: "Grundtarif Basis", menge: "1", einzel: "69,00 €", betrag: "69,00 €" }],
      },
      {
        nummer: "R-COLLISION-1",
        mandantId: "m-alpha",
        mandant: "Alpha GmbH",
        raum: "raum-a",
        datum: "2026-12-02",
        faellig: "2026-12-16",
        monat: "2026-12",
        zeitraum: "Dezember 2026",
        personen: 8,
        netto: 100,
        steuersatz: 19,
        steuer: 19,
        brutto: 119,
        positionen: [{ text: "Grundtarif", menge: "1", einzel: "100,00 €", betrag: "100,00 €" }],
      },
    ];
    const trackB = [
      // Rückprojektion derselben Bestandsrechnung -> darf KEINE Dublette erzeugen
      {
        id: "R-2026-RC0",
        rechnungsNummer: "R-2026-RC0",
        mandantId: "m-alpha",
        raum: "raum-a",
        ausgestelltAm: "2026-12-01",
        faelligAm: "2026-12-15",
        nettoCent: 6900,
        mwstCent: 0,
        ustSatzProzent: 0,
        bruttoCent: 6900,
        quelle: "bestand",
      },
      // Originäre Track-B-Rechnung für Alpha -> wird ergänzt
      {
        id: "TEST-2026-000042",
        rechnungsNummer: "TEST-2026-000042",
        mandantId: "m-alpha",
        mandantName: "Alpha GmbH",
        raum: "raum-a",
        abrechnungsMonat: "2026-12",
        ausgestelltAm: "2026-12-10",
        faelligAm: "2026-12-24",
        nettoCent: 20000,
        mwstCent: 3800,
        ustSatzProzent: 19,
        bruttoCent: 23800,
        siegel: "a".repeat(64),
        istTestrechnung: true,
      },
      // Gleiche Rechnungsnummer, aber ANDERER Mandant -> niemals mit m-alpha verschmelzen!
      {
        id: "R-COLLISION-1",
        rechnungsNummer: "R-COLLISION-1",
        mandantId: "m-beta",
        mandantName: "Beta Klinik",
        raum: "raum-b",
        ausgestelltAm: "2026-12-05",
        faelligAm: "2026-12-19",
        nettoCent: 30000,
        mwstCent: 5700,
        ustSatzProzent: 19,
        bruttoCent: 35700,
        siegel: "b".repeat(64),
      },
    ];

    const ausgang = kanonischerRechnungsausgangZusammenfuehren({
      bestandRechnungen: bestand,
      trackBRechnungen: trackB,
      mandanten: [
        { id: "m-alpha", name: "Alpha GmbH", personen: new Array(12).fill({}) },
        { id: "m-beta", name: "Beta Klinik", personen: new Array(25).fill({}) },
      ],
    });

    expect(ausgang).toHaveLength(4);
    const rc0 = ausgang.filter((r) => r.nummer === "R-2026-RC0");
    expect(rc0).toHaveLength(1);
    expect(rc0[0].steuersatz).toBe(0);
    expect(istTrackBRechnung(rc0[0])).toBe(false);

    const tbAlpha = ausgang.find((r) => r.nummer === "TEST-2026-000042");
    expect(tbAlpha).toMatchObject({ mandantId: "m-alpha", netto: 200, steuer: 38, brutto: 238, quelle: "abrechnung" });
    expect(istTrackBRechnung(tbAlpha)).toBe(true);

    const collisions = ausgang.filter((r) => r.nummer === "R-COLLISION-1");
    expect(collisions).toHaveLength(2);
    expect(collisions.find((r) => r.mandantId === "m-alpha")?.brutto).toBe(119);
    expect(collisions.find((r) => r.mandantId === "m-beta")?.brutto).toBe(357);
  });

  it("übersetzt Storno-Gegenbuchungen aus db.rechnungen mandantensicher in Vollstorno-Korrekturbelege (Saldo 0 €)", () => {
    const bestand = [
      {
        nummer: "R-STORNO-1",
        mandantId: "m-alpha",
        mandant: "Alpha GmbH",
        datum: "2026-12-01",
        faellig: "2026-12-15",
        monat: "2026-12",
        netto: 100,
        steuersatz: 19,
        steuer: 19,
        brutto: 119,
        positionen: [{ text: "Grundtarif", menge: "1", betrag: "100,00 €" }],
      },
      {
        nummer: "S-STORNO-1",
        art: "storno",
        bezug: "R-STORNO-1",
        mandantId: "m-alpha",
        datum: "2026-12-03",
        faellig: "2026-12-03",
        monat: "2026-12",
        netto: -100,
        steuersatz: 19,
        steuer: -19,
        brutto: -119,
        positionen: [{ text: "Storno R-STORNO-1", menge: "1", betrag: "−100,00 €" }],
      },
      {
        nummer: "R-FREMD-2",
        mandantId: "m-alpha",
        datum: "2026-12-04",
        faellig: "2026-12-18",
        monat: "2026-12",
        netto: 50,
        steuersatz: 0,
        steuer: 0,
        brutto: 50,
        positionen: [{ text: "Basis 0 %", menge: "1", betrag: "50,00 €" }],
      },
      // Fremder Mandant darf R-FREMD-2 von m-alpha niemals stornieren!
      {
        nummer: "S-FREMD-VERSUCH",
        art: "storno",
        bezug: "R-FREMD-2",
        mandantId: "m-beta",
        datum: "2026-12-05",
        faellig: "2026-12-05",
        monat: "2026-12",
        netto: -50,
        steuersatz: 0,
        steuer: 0,
        brutto: -50,
        positionen: [],
      },
    ];

    const proj = bestandRechnungenZuTrackBEintraegen(bestand, { raum: "raum-a" });
    expect(proj.rechnungen).toHaveLength(2);
    expect(proj.korrekturBelege).toHaveLength(1);
    expect(istTrackBRechnung(proj.rechnungen[0])).toBe(false);

    const zustand = zustandErstellen({
      rechnungen: proj.rechnungen,
      korrekturBelege: proj.korrekturBelege,
    });
    const saldo1 = rechnungSaldoBerechnen(zustand, "R-STORNO-1", { stichtag: "2027-01-15" });
    expect(saldo1?.status).toBe("storniert");
    expect(saldo1?.offenerSaldoCent).toBe(0);

    const saldo2 = rechnungSaldoBerechnen(zustand, "R-FREMD-2", { stichtag: "2027-01-15" });
    expect(saldo2?.status).toBe("ueberfaellig");
    expect(saldo2?.offenerSaldoCent).toBe(5000);

    const zahlSicht = kanonischeZahlungsstatusRechnungenZusammenfuehren({
      zahlungRechnungen: [],
      abrZustand: null,
      bestandRechnungen: bestand,
      raum: "raum-a",
      heute: "2027-01-15",
      einschliesslichBestand: true,
    });
    expect(zahlSicht.find((r) => r.rechnungsNummer === "R-STORNO-1")?.status).toBe("storniert");
    expect(zahlSicht.find((r) => r.rechnungsNummer === "R-FREMD-2")?.steuersatz).toBe(0);
    expect(zahlSicht.find((r) => r.rechnungsNummer === "R-FREMD-2")?.status).toBe("ueberfaellig");
  });
});

describe("W42-S206: Server-Endpunkte, Synchronisationsbrücke & Mandantentrennung (Betreiber + Kundenrollen)", () => {
  let wurzel;
  let store;
  let btToken;
  let leitungAlphaToken;
  let kundeAlphaToken;
  let mitarbeiterAlphaToken;
  let leitungBetaToken;
  let leitungSharedRaum2Token;

  const altDaten = process.env.CENTRIC_DATEN;
  const altAblage = process.env.CENTRIC_ABLAGE;
  const pfefferName = ["CENTRIC", "PFEFFER"].join("_");
  const altPfeffer = process.env[pfefferName];

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w42-s206-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env[pfefferName] = SYNTH_PFEFFER;

    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");

    store = getStore({ name: "centric", consistency: "strong" });

    const mkBetrieb = (id, name) => ({
      id,
      name,
      status: "aktiv",
      tarif: "basis",
      einheiten: [{ id: "e1", name: "Standort 1" }],
      dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: 1 }],
      personen: [
        { id: "p-lt", vorname: "Lea", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p-kd", vorname: "Kai", nachname: "Kunde", rolle: "kunde", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p-ma", vorname: "Mia", nachname: "Mitarbeit", rolle: "mitarbeiter", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
      abweichungen: {},
      abwesenheiten: [],
      nachrichten: [],
      notrufe: [],
      anfragen: [],
      einstellungen: {},
    });

    // Raum 1 mit Bestandsrechnungen (inkl. Altbestand ohne vorherigen Track-B-Sync!)
    await B.bestandSchreiben(store, "s206-raum-1", {
      version: 9,
      betreiber: synthBetreiber(),
      mandanten: [
        mkBetrieb("m-alpha", "Alpha Pflege GmbH"),
        mkBetrieb("m-shared", "Shared Raum 1 GmbH"),
      ],
      rechnungen: [
        {
          nummer: "R-BESTAND-ALPHA-1",
          datum: "2026-12-01",
          faellig: "2026-12-15",
          zeitraum: "Dezember 2026",
          monat: "2026-12",
          mandantId: "m-alpha",
          mandant: "Alpha Pflege GmbH",
          anschrift: "Alphastr. 1, 10115 Berlin",
          betreiber: synthBetreiber(),
          positionen: [{ text: "Grundtarif Basis", menge: "1", einzel: "69,00 €", betrag: "69,00 €" }],
          netto: 69,
          steuersatz: 19,
          steuer: 13.11,
          brutto: 82.11,
          standorte: 1,
          personen: 3,
          tarif: "basis",
          lfd: 1,
          erstellt: "2026-12-01T10:00:00.000Z",
        },
        {
          nummer: "R-BESTAND-SHARED-R1",
          datum: "2026-12-01",
          faellig: "2026-12-15",
          zeitraum: "Dezember 2026",
          monat: "2026-12",
          mandantId: "m-shared",
          mandant: "Shared Raum 1 GmbH",
          anschrift: "Sharedweg 1, 10115 Berlin",
          betreiber: synthBetreiber(),
          positionen: [{ text: "Grundtarif Basis", menge: "1", einzel: "69,00 €", betrag: "69,00 €" }],
          netto: 69,
          steuersatz: 19,
          steuer: 13.11,
          brutto: 82.11,
          standorte: 1,
          personen: 3,
          tarif: "basis",
          lfd: 2,
          erstellt: "2026-12-01T10:00:00.000Z",
        },
      ],
    }, { durch: "S206-Setup" });

    // Raum 2 mit anderem Mandant m-beta UND gleichnamiger mandantId m-shared (Raumtrennung!)
    await B.bestandSchreiben(store, "s206-raum-2", {
      version: 9,
      betreiber: synthBetreiber(),
      mandanten: [
        mkBetrieb("m-beta", "Beta Klinik GmbH"),
        mkBetrieb("m-shared", "Shared Raum 2 GmbH"),
      ],
      rechnungen: [],
    }, { durch: "S206-Setup" });

    // Demo-Raum: Rechnungen aus demo-* dürfen niemals in die echte Buchhaltung einfließen
    await B.bestandSchreiben(store, "demo-s206", {
      version: 9,
      mandanten: [mkBetrieb("m-demo", "Demo Haus")],
      rechnungen: [{
        nummer: "R-DEMO-DARF-NICHT",
        datum: "2026-12-01",
        faellig: "2026-12-15",
        monat: "2026-12",
        mandantId: "m-demo",
        netto: 100,
        steuersatz: 19,
        steuer: 19,
        brutto: 119,
        positionen: [],
      }],
    }, { durch: "S206-Setup" });

    const dauer = 24 * 3600 * 1000;
    btToken = (await sitzungAnlegen({ bestand: "s206-raum-1", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, zweifaktor: true }, dauer)).token;
    leitungAlphaToken = (await sitzungAnlegen({ bestand: "s206-raum-1", name: "Lea", rolle: "leitung", person: "p-lt", betrieb: 0, mandantId: "m-alpha", zweifaktor: true }, dauer)).token;
    kundeAlphaToken = (await sitzungAnlegen({ bestand: "s206-raum-1", name: "Kai", rolle: "kunde", person: "p-kd", betrieb: 0, mandantId: "m-alpha", zweifaktor: true }, dauer)).token;
    mitarbeiterAlphaToken = (await sitzungAnlegen({ bestand: "s206-raum-1", name: "Mia", rolle: "mitarbeiter", person: "p-ma", betrieb: 0, mandantId: "m-alpha" }, dauer)).token;
    leitungBetaToken = (await sitzungAnlegen({ bestand: "s206-raum-2", name: "Bob", rolle: "leitung", person: "p-lt", betrieb: 0, mandantId: "m-beta", zweifaktor: true }, dauer)).token;
    leitungSharedRaum2Token = (await sitzungAnlegen({ bestand: "s206-raum-2", name: "Sam", rolle: "leitung", person: "p-lt", betrieb: 1, mandantId: "m-shared", zweifaktor: true }, dauer)).token;
  });

  afterAll(async () => {
    if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
    if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
    if (altPfeffer === undefined) delete process.env[pfefferName]; else process.env[pfefferName] = altPfeffer;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("vereinheitlicht vorbestehende Bestandsrechnungen und neue Track-B-Rechnungen über alle Betreiber- und Kunden-Endpunkte ohne Dubletten oder Cross-Tenant-Leaks", async () => {
    const abrDeps = {
      store,
      jetztIso: FEST_ISO,
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", konto: "k-bt", zweifaktor: true } }),
      sitzungBeendenFn: async () => {},
      merkmalAusFn: () => "m",
      betreiberPflichtFn: () => true,
      faktorPruefFn: async () => ({ aktiv: true }),
      bremseFn: async () => ({ frei: true, wartet: 0 }),
      herkunftFn: () => true,
      protokollFn: async () => {},
    };

    // 1. Track-B-Testrechnung für m-alpha anlegen
    const postTb = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: {
        modus: "test",
        art: "einmalig",
        mandantId: "m-alpha",
        raum: "s206-raum-1",
        vertragId: "vt-alpha-1",
        abrechnungsMonat: "2027-01",
        ausstellungsDatum: "2027-01-05",
        ustSatz: 19,
        betreiber: { firma: "CENTRIC Synthetik", anschrift: "Musterweg 10, 10115 Berlin" },
        positionen: [{ text: "Zusatzleistung", mengeZahl: 1, einzelCent: 10000 }],
      },
    }), abrDeps);
    expect(postTb.status).toBe(201);
    const tbNummer = (await postTb.json()).daten.rechnung.nummer;

    // 2. GET /api/abrechnung/rechnungen liefert SOWOHL Track-B-Rechnung ALS AUCH vorbestehende Bestandsrechnungen (ohne Demo!)
    const listeRes = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen?pruefeSiegel=1"), abrDeps);
    expect(listeRes.status).toBe(200);
    const listeJson = (await listeRes.json()).daten;
    const nummern = listeJson.eintraege.map((r) => r.rechnungsNummer);
    expect(nummern).toContain(tbNummer);
    expect(nummern).toContain("R-BESTAND-ALPHA-1");
    expect(nummern).toContain("R-BESTAND-SHARED-R1");
    expect(nummern).not.toContain("R-DEMO-DARF-NICHT");

    const tbEintrag = listeJson.eintraege.find((r) => r.rechnungsNummer === tbNummer);
    const bestandEintrag = listeJson.eintraege.find((r) => r.rechnungsNummer === "R-BESTAND-ALPHA-1");
    expect(tbEintrag.siegelStatus).toBe("gueltig");
    expect(bestandEintrag.siegelStatus).toBe("altbestand");
    expect(listeJson.siegelPruefung.ok).toBe(true);
    expect(listeJson.siegelPruefung.nichtGefunden).toBe(0);

    // Einzelabruf ?nummer=R-BESTAND-ALPHA-1 (Metadaten 200, GoBD-Format PDF ehrlich 404)
    const einzelMeta = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen?nummer=R-BESTAND-ALPHA-1"), abrDeps);
    expect(einzelMeta.status).toBe(200);
    const einzelPdf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen?nummer=R-BESTAND-ALPHA-1&format=pdf"), abrDeps);
    expect(einzelPdf.status).toBe(404);

    // 3. Explizite Schreib-Synchronisation erzeugt 0 Dubletten und verarbeitet spätere Storno-Gegenbuchung
    const sync1 = await bestandRechnungenInTrackBSynchronisieren(store, {
      raum: "s206-raum-1",
      rechnungen: [{
        nummer: "R-BESTAND-ALPHA-1",
        datum: "2026-12-01",
        faellig: "2026-12-15",
        monat: "2026-12",
        mandantId: "m-alpha",
        mandant: "Alpha Pflege GmbH",
        netto: 69,
        steuersatz: 19,
        steuer: 13.11,
        brutto: 82.11,
        positionen: [{ text: "Grundtarif Basis", menge: "1", betrag: "69,00 €" }],
      }],
    });
    expect(sync1.ok).toBe(true);
    expect(sync1.angelegt).toBe(1);
    const syncIdempotent = await bestandRechnungenInTrackBSynchronisieren(store, {
      raum: "s206-raum-1",
      rechnungen: [{
        nummer: "R-BESTAND-ALPHA-1",
        datum: "2026-12-01",
        faellig: "2026-12-15",
        monat: "2026-12",
        mandantId: "m-alpha",
        netto: 69,
        steuersatz: 19,
        steuer: 13.11,
        brutto: 82.11,
        positionen: [],
      }],
    });
    expect(syncIdempotent.angelegt).toBe(0);

    const kanNachSync = await kanonischenAbrechnungZustandLaden(store);
    expect(kanNachSync.ok).toBe(true);
    expect(kanNachSync.zustand.rechnungen.filter((r) => r.rechnungsNummer === "R-BESTAND-ALPHA-1")).toHaveLength(1);

    // 4. Bankabgleich sieht beide Quellen vereinheitlicht und dublettenfrei
    const bankHandler = erzeugeBankAbgleichHandler(abrDeps);
    const bankRes = await bankHandler(baueReq("/api/bank-abgleich/uebersicht"));
    expect(bankRes.status).toBe(200);
    const bankJson = await bankRes.json();
    const bankNummern = [
      ...(bankJson.rechnungen?.offen || []),
      ...(bankJson.rechnungen?.bezahlt || []),
    ].map((r) => r.rechnungsNummer);
    expect(bankNummern).toContain(tbNummer);
    expect(bankNummern).toContain("R-BESTAND-ALPHA-1");
    expect(bankNummern.filter((n) => n === "R-BESTAND-ALPHA-1")).toHaveLength(1);

    // 5. Kundenrollen (leitung + kunde von m-alpha) sehen BEIDE Rechnungen (Track B + db.rechnungen) & HTML-Download!
    for (const tok of [leitungAlphaToken, kundeAlphaToken]) {
      const kdRes = await zahlungsstatusBehandeln(baueReq("/api/zahlungsstatus", { token: tok }), { store, jetztIso: FEST_ISO });
      expect(kdRes.status).toBe(200);
      const kdJson = await kdRes.json();
      expect(kdJson.mandantId).toBe("m-alpha");
      const kdNummern = kdJson.rechnungen.map((r) => r.rechnungsNummer);
      expect(kdNummern).toContain(tbNummer);
      expect(kdNummern).toContain("R-BESTAND-ALPHA-1");
      expect(kdNummern).not.toContain("R-BESTAND-SHARED-R1");
      expect(kdNummern.filter((n) => n === "R-BESTAND-ALPHA-1")).toHaveLength(1);

      for (const nr of [tbNummer, "R-BESTAND-ALPHA-1"]) {
        const htmlRes = await zahlungsstatusBehandeln(
          baueReq(`/api/zahlungsstatus/rechnung-html?id=${encodeURIComponent(nr)}`, { token: tok }),
          { store, jetztIso: FEST_ISO },
        );
        expect(htmlRes.status).toBe(200);
        const htmlText = await htmlRes.text();
        expect(htmlText).toContain(nr);
      }
    }

    // 6. Strikte Mandanten-, Rollen- und Raumtrennung (fail-closed 403 / 0 Leaks)
    expect((await zahlungsstatusBehandeln(baueReq("/api/zahlungsstatus", { token: mitarbeiterAlphaToken }), { store, jetztIso: FEST_ISO })).status).toBe(403);
    expect((await zahlungsstatusBehandeln(baueReq("/api/zahlungsstatus?mandantId=m-alpha", { token: leitungBetaToken }), { store, jetztIso: FEST_ISO })).status).toBe(403);

    const betaRes = await zahlungsstatusBehandeln(baueReq("/api/zahlungsstatus", { token: leitungBetaToken }), { store, jetztIso: FEST_ISO });
    expect(betaRes.status).toBe(200);
    expect((await betaRes.json()).rechnungen).toEqual([]);

    for (const fremdNr of [tbNummer, "R-BESTAND-ALPHA-1"]) {
      const fremdHtml = await zahlungsstatusBehandeln(
        baueReq(`/api/zahlungsstatus/rechnung-html?id=${encodeURIComponent(fremdNr)}`, { token: leitungBetaToken }),
        { store, jetztIso: FEST_ISO },
      );
      expect(fremdHtml.status).toBe(403);
    }

    // R-BESTAND-SHARED-R1 existiert ausschließlich in kern:s206-raum-1 (nicht in Track B);
    // Raum-2-Abfragen lesen kern:s206-raum-1 nie und liefern fail-closed 404 ohne Existenz-Orakel.
    const fremdBestandHtml = await zahlungsstatusBehandeln(
      baueReq(`/api/zahlungsstatus/rechnung-html?id=${encodeURIComponent("R-BESTAND-SHARED-R1")}`, { token: leitungBetaToken }),
      { store, jetztIso: FEST_ISO },
    );
    expect(fremdBestandHtml.status).toBe(404);
    const fremdBestandText = await fremdBestandHtml.text();
    expect(fremdBestandText).not.toContain("R-BESTAND-SHARED-R1");
    expect(fremdBestandText).not.toContain("Shared Raum 1");

    // Gleiche mandantId "m-shared" in Raum 2 darf NICHTS aus Raum 1 sehen!
    const sharedR2Res = await zahlungsstatusBehandeln(baueReq("/api/zahlungsstatus", { token: leitungSharedRaum2Token }), { store, jetztIso: FEST_ISO });
    expect(sharedR2Res.status).toBe(200);
    expect((await sharedR2Res.json()).rechnungen).toEqual([]);
    const sharedR2Html = await zahlungsstatusBehandeln(
      baueReq("/api/zahlungsstatus/rechnung-html?id=R-BESTAND-SHARED-R1", { token: leitungSharedRaum2Token }),
      { store, jetztIso: FEST_ISO },
    );
    expect(sharedR2Html.status).toBe(404);
    const sharedR2Text = await sharedR2Html.text();
    expect(sharedR2Text).not.toContain("R-BESTAND-SHARED-R1");
    expect(sharedR2Text).not.toContain("Shared Raum 1");

    // 7. mandantVerzugLesen erkennt überfällige Bestandsrechnung in Raum 1 ohne list()-Aufruf und hält Raum 2 frei
    let listZaehler = 0;
    const spyStore = {
      ...store,
      async list(arg) {
        listZaehler += 1;
        return store.list(arg);
      },
    };
    const verzugR1 = await mandantVerzugLesen(spyStore, "m-shared", "2027-01-15", { raum: "s206-raum-1" });
    expect(verzugR1.offeneUeberfaellige).toBe(1);
    expect(verzugR1.leseUndExportNur).toBe(true);
    const verzugR2 = await mandantVerzugLesen(spyStore, "m-shared", "2027-01-15", { raum: "s206-raum-2" });
    expect(verzugR2.offeneUeberfaellige).toBe(0);
    expect(verzugR2.leseUndExportNur).toBe(false);
    expect(listZaehler).toBe(0);

    // 8. Nachgelagertes Storno in db.rechnungen hebt Verzug und offene Forderung auf
    const syncStorno = await bestandRechnungenInTrackBSynchronisieren(store, {
      raum: "s206-raum-1",
      rechnungen: [
        {
          nummer: "R-BESTAND-ALPHA-1",
          datum: "2026-12-01",
          faellig: "2026-12-15",
          monat: "2026-12",
          mandantId: "m-alpha",
          netto: 69,
          steuersatz: 19,
          steuer: 13.11,
          brutto: 82.11,
          positionen: [],
        },
        {
          nummer: "S-BESTAND-ALPHA-1",
          art: "storno",
          bezug: "R-BESTAND-ALPHA-1",
          datum: "2026-12-18",
          faellig: "2026-12-18",
          monat: "2026-12",
          mandantId: "m-alpha",
          netto: -69,
          steuersatz: 19,
          steuer: -13.11,
          brutto: -82.11,
          positionen: [],
        },
      ],
    });
    expect(syncStorno.ok).toBe(true);
    expect(syncStorno.stornos).toBe(1);

    const zustandNachStorno = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
    const saldoNachStorno = rechnungSaldoBerechnen(zustandNachStorno, "R-BESTAND-ALPHA-1", { stichtag: "2027-01-15" });
    expect(saldoNachStorno?.status).toBe("storniert");
    expect(saldoNachStorno?.offenerSaldoCent).toBe(0);
  });
});

describe("W42-S206: UI-Integration in BetreiberRechnungen, BetreiberDetail & TrackBRechnungenListe", () => {
  const akt = {
    setzeBetreiber: () => {},
    rechnungslauf: () => {},
    rechnungStellen: () => {},
    loescheMandant: () => {},
    rechnungPDF: () => {},
    rechnungWord: () => {},
    setzeMandantFeld: () => {},
  };

  it("rendert vereinheitlichten Rechnungsausgang in BetreiberRechnungen und BetreiberDetail dublettenfrei", () => {
    const db = {
      betreiber: synthBetreiber(),
      mandanten: [
        {
          id: "m-alpha",
          name: "Alpha Pflege GmbH",
          branche: "pflege",
          status: "aktiv",
          tarif: "basis",
          seit: "2026-01-01",
          standorte: [{ id: "s1", name: "Haus 1" }],
          einheiten: [{ id: "e1", name: "Station 1", standortId: "s1" }],
          dienstarten: [{ id: "F" }],
          personen: [{ id: "p1", rolle: "leitung", status: "aktiv" }],
        },
      ],
      rechnungen: [
        {
          nummer: "R-ALT-1",
          mandantId: "m-alpha",
          mandant: "Alpha Pflege GmbH",
          zeitraum: "Dezember 2026",
          monat: "2026-12",
          personen: 5,
          netto: 100,
          steuersatz: 19,
          steuer: 19,
          brutto: 119,
          faellig: "2026-12-15",
        },
      ],
      trackBRechnungen: [
        // Rückprojektion von R-ALT-1 -> keine Dublette
        {
          id: "R-ALT-1",
          rechnungsNummer: "R-ALT-1",
          mandantId: "m-alpha",
          ausgestelltAm: "2026-12-01",
          faelligAm: "2026-12-15",
          nettoCent: 10000,
          mwstCent: 1900,
          bruttoCent: 11900,
          quelle: "bestand",
        },
        // Neue Track-B-Rechnung -> erscheint vereinheitlicht mit XRechnung-Ausgabe
        {
          id: "TEST-2027-000007",
          rechnungsNummer: "TEST-2027-000007",
          mandantId: "m-alpha",
          mandantName: "Alpha Pflege GmbH",
          abrechnungsMonat: "2027-01",
          ausgestelltAm: "2027-01-02",
          faelligAm: "2027-01-16",
          nettoCent: 20000,
          mwstCent: 3800,
          ustSatzProzent: 19,
          bruttoCent: 23800,
          siegel: "c".repeat(64),
          istTestrechnung: true,
        },
      ],
    };

    const htmlRechnungen = renderToStaticMarkup(h(BetreiberRechnungen, { db, akt }));
    expect(htmlRechnungen).toContain("Kanonische Rechnungsübersicht (S2-06):");
    expect(htmlRechnungen).toContain("R-ALT-1");
    expect(htmlRechnungen).toContain("TEST-2027-000007");
    expect(htmlRechnungen).toContain("Word (Altbestand)");
    expect(htmlRechnungen).toContain("XRechnung");
    // Summe 119 + 238 = 357 €
    expect(htmlRechnungen).toContain("357");

    const htmlDetail = renderToStaticMarkup(h(BetreiberDetail, { db, akt, mandantId: "m-alpha", zurueck: () => {} }));
    expect(htmlDetail).toContain("2 Rechnungen");
    expect(htmlDetail).toContain("357");
    expect(htmlDetail).toContain("R-ALT-1");
    expect(htmlDetail).toContain("TEST-2027-000007");
    expect(htmlDetail).toContain("XRechnung");

    const htmlTrackBListe = renderToStaticMarkup(h(TrackBRechnungenListe, {
      initialEintraege: [
        {
          id: "R-ALT-1",
          rechnungsNummer: "R-ALT-1",
          mandantId: "m-alpha",
          ausgestelltAm: "2026-12-01",
          faelligAm: "2026-12-15",
          bruttoCent: 11900,
          quelle: "bestand",
          siegelStatus: "altbestand",
        },
      ],
    }));
    expect(htmlTrackBListe).toContain("Bestandsrechnung");
    expect(htmlTrackBListe).toContain("Altbestand (ohne GoBD-Einzelbeleg)");
  });

  it("zeigt Mandatsstatus, Version, Widerruf, separate Vorankündigung und Abstimmungsstatus ehrlich in TrackBRechnungenListe (§ 16)", () => {
    const html = renderToStaticMarkup(h(TrackBRechnungenListe, {
      initialEintraege: [
        {
          id: "TEST-2027-100001",
          rechnungsNummer: "TEST-2027-100001",
          mandantId: "m-alpha",
          ausgestelltAm: "2027-01-02",
          faelligAm: "2027-01-16",
          bruttoCent: 11900,
          mandatsRef: "CENTRIC-NUR-REF-01",
          mandatStatusInfo: {
            mandatReferenz: "CENTRIC-NUR-REF-01",
            mandatStatus: "nicht_gefunden",
            istEinzugsfaehig: false,
          },
          abstimmungInfo: { status: "offen" },
        },
        {
          id: "TEST-2027-100002",
          rechnungsNummer: "TEST-2027-100002",
          mandantId: "m-beta",
          ausgestelltAm: "2027-01-02",
          faelligAm: "2027-01-16",
          bruttoCent: 23800,
          mandatStatusInfo: {
            mandatReferenz: "CENTRIC-AKTIV-02",
            mandatStatus: "aktiv",
            mandatVersion: 2,
            istEinzugsfaehig: true,
            vorankuendigungZustellStatus: "unklar",
            vorankuendigungVersandDatum: "2027-01-02",
            vorankuendigungNachweisVorhanden: false,
            vorankuendigungAbstimmungErforderlich: true,
          },
          abstimmungInfo: { status: "abgestimmt_bezahlt" },
        },
        {
          id: "TEST-2027-100003",
          rechnungsNummer: "TEST-2027-100003",
          mandantId: "m-gamma",
          ausgestelltAm: "2027-01-02",
          faelligAm: "2027-01-16",
          bruttoCent: 35700,
          mandatStatusInfo: {
            mandatReferenz: "CENTRIC-WIDERRUF-03",
            mandatStatus: "widerrufen",
            mandatVersion: 4,
            widerrufsDatum: "2027-01-05",
            istEinzugsfaehig: false,
          },
          abstimmungInfo: { status: "gegenbuchung" },
        },
      ],
    }));

    expect(html).toContain("Referenz ohne Nachweis");
    expect(html).toContain("CENTRIC-AKTIV-02 · v2 · Mandat aktiv");
    expect(html).toContain("Mandat widerrufen");
    expect(html).toContain("Vorankündigung: unklar — Abstimmung vor Wiederholung");
    expect(html).toContain("Abgestimmt: bezahlt");
    expect(html).toContain("Gegenbuchung erfasst");
  });
});
