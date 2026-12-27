import { describe, it, expect } from "vitest";
import {
  PREISVERSION_BE02,
  preisversion,
  preisRechnen,
  jahresUpgradeDifferenzBerechnen,
  jahresUpgradeDifferenzTaggenau,
} from "../server/lib/preise.mjs";
import {
  preisversionEntwurfErstellen,
  preisversionEntwurfAktualisieren,
} from "../server/lib/preisverwaltung.mjs";
import { mandantVerzugAuswerten } from "../server/lib/zahlungsverzug.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
} from "../server/lib/zahlungsadapter.mjs";
import {
  SEPA_AUTO_EINZUG_ERLAUBT,
  sepaPain008VorschauXml,
  sepaPain008BatchVorschauXml,
  sepaPain008StrukturPruefen,
} from "../server/lib/sepa-mandat.mjs";
import { LOHNARTEN_STD } from "../server/lib/lohnrechnung.mjs";
import { MEHRARBEIT_ANNAHMEN_HINWEIS } from "../server/lib/lohnarten.mjs";
import { datevCSV, lohnausgabeText } from "../src/lib/fachlogik.js";
import { lohnSchalterSetzen } from "../src/lib/lohn-schalter.js";

const SYNTH_GL_IBAN = "DE89370400440532013000";
const SYNTH_SC_IBAN = "DE44500105175407324931";
const SYNTH_GL_ID = "DE98ZZZ09999999999";

describe("final-w14 Nachbesetzung: K02, B04, SEPA pain.008.001.08, B05, P05/A-6", () => {
  it("K02: BE-02 führt alle 5 Einmal-Nachbuchungsstufen inkl. zusatz_500 mit W04-konformen Budgets & Budget-Gate", async () => {
    const v = preisversion(PREISVERSION_BE02);
    expect(v.creditZusatzpaket).toEqual({
      id: "zusatz_500",
      einheiten: 500,
      credits: 500,
      preis: 15,
      apiBudgetErhoehung: 4,
    });
    expect(v.creditNachbuchungen).toEqual([
      { id: "zusatz_500", einheiten: 500, credits: 500, preis: 15, apiBudget: 4 },
      { id: "nach_1000", einheiten: 1000, credits: 1000, preis: 25, apiBudget: 8 },
      { id: "nach_2500", einheiten: 2500, credits: 2500, preis: 49, apiBudget: 20 },
      { id: "nach_5000", einheiten: 5000, credits: 5000, preis: 89, apiBudget: 35 },
      { id: "nach_10000", einheiten: 10000, credits: 10000, preis: 159, apiBudget: 70 },
    ]);
    for (const nb of v.creditNachbuchungen) {
      expect(nb.apiBudget / nb.credits).toBeLessThanOrEqual(0.008);
      expect(nb.apiBudget).toBeLessThan(nb.preis);
    }
    const r = preisRechnen(PREISVERSION_BE02, {
      tarif: "basis",
      planer: 2,
      intelligence: "intelligence",
      creditNachbuchungen: [
        { id: "zusatz_500", menge: 1 },
        { id: "nach_10000", menge: 1 },
      ],
    });
    expect(r.posten.filter((p) => p.art === "creditNachbuchung").map((p) => [p.id, p.credits, p.betrag])).toEqual([
      ["zusatz_500", 500, 15],
      ["nach_10000", 10000, 159],
    ]);

    // preisversionEntwurfErstellen/-Aktualisieren akzeptiert alle 5 BE-02-Nachbuchungsbudgets und lehnt +1 EUR auf jeder Stufe ab
    const daten = new Map();
    const store = {
      async get(k, opts) {
        const v = daten.get(k);
        if (v === undefined) return null;
        return opts && opts.type === "json" ? JSON.parse(v) : v;
      },
      async setJSON(k, v) { daten.set(k, JSON.stringify(v)); },
      async set(k, v) { daten.set(k, String(v)); },
    };
    const betreiber = { rolle: "betreiber", name: "SYNTH", personId: "op-1", faktorGeprueft: true, faktorAm: Date.parse("2027-01-02T10:00:00Z") };
    const jetzt = "2027-01-02T10:00:00Z";
    const okKlon = JSON.parse(JSON.stringify(v));
    const erst = await preisversionEntwurfErstellen(store, {
      id: "v-k02-gate",
      daten: okKlon,
      gueltigAb: "2027-03-01",
      aenderungsgrund: "K02-Budget-Gate-Test",
      sitzung: betreiber,
      jetzt,
    });
    expect(erst.ok).toBe(true);
    for (let i = 0; i < okKlon.creditNachbuchungen.length; i++) {
      const bad = JSON.parse(JSON.stringify(v));
      bad.creditNachbuchungen[i].apiBudget += 1;
      const upd = await preisversionEntwurfAktualisieren(store, {
        versionId: "v-k02-gate",
        daten: bad,
        sitzung: betreiber,
        jetzt,
      });
      expect(upd.ok, `Stufe ${i} (${bad.creditNachbuchungen[i].id})`).toBe(false);
      expect(upd.fehler).toMatch(/Nachbuchungs-apiBudget/);
    }
  });

  it("B04: betreiberEinzelfallEntscheidung zählt strikt nur Rechnungen nach Ablauf von kulanzTage", () => {
    const mk = (nr, faelligAm) => ({
      id: nr,
      mandantId: "m-1",
      rechnungsNummer: nr,
      status: "offen",
      faelligAm,
      brutto: 100,
    });
    // Grenzfall: 2x Tag 14 + 1x Tag 13 (heute 2027-03-15 -> faellig 2027-03-01 = Tag 14, 2027-03-02 = Tag 13) => false
    const grenz = mandantVerzugAuswerten(
      [mk("R1", "2027-03-01"), mk("R2", "2027-03-01"), mk("R3", "2027-03-02")],
      "m-1",
      "2027-03-15",
    );
    expect(grenz.offeneUeberfaellige).toBe(3);
    expect(grenz.betreiberEinzelfallEntscheidung).toBe(false);

    // 3x Tag 14 => true
    const drei = mandantVerzugAuswerten(
      [mk("R1", "2027-03-01"), mk("R2", "2027-02-28"), mk("R3", "2027-02-01")],
      "m-1",
      "2027-03-15",
    );
    expect(drei.offeneUeberfaellige).toBe(3);
    expect(drei.betreiberEinzelfallEntscheidung).toBe(true);

    // Individuelles kulanzTage=21: 3x Tag 14 => false, 3x Tag 21 => true
    expect(mandantVerzugAuswerten(
      [mk("R1", "2027-03-01"), mk("R2", "2027-03-01"), mk("R3", "2027-03-01")],
      "m-1",
      "2027-03-15",
      { kulanzTage: 21 },
    ).betreiberEinzelfallEntscheidung).toBe(false);
    expect(mandantVerzugAuswerten(
      [mk("R1", "2027-02-22"), mk("R2", "2027-02-22"), mk("R3", "2027-02-22")],
      "m-1",
      "2027-03-15",
      { kulanzTage: 21 },
    ).betreiberEinzelfallEntscheidung).toBe(true);

    // P3.1 kulanzVerlaengertBis: aktive Verlängerung hält Rechnung aus sperreAktiv/betreiberEinzelfallEntscheidung heraus
    const verlaengertAktiv = mandantVerzugAuswerten(
      [
        mk("R1", "2027-03-01"),
        mk("R2", "2027-03-01"),
        { ...mk("R3", "2027-03-01"), kulanzVerlaengertBis: "2027-03-20" },
      ],
      "m-1",
      "2027-03-15",
    );
    expect(verlaengertAktiv.betreiberEinzelfallEntscheidung).toBe(false);

    const verlaengertAbgelaufen = mandantVerzugAuswerten(
      [
        mk("R1", "2027-03-01"),
        mk("R2", "2027-03-01"),
        { ...mk("R3", "2027-03-01"), kulanzVerlaengertBis: "2027-03-14" },
      ],
      "m-1",
      "2027-03-15",
    );
    expect(verlaengertAbgelaufen.betreiberEinzelfallEntscheidung).toBe(true);
  });

  it("ID 66: SEPA erzeugt pain.008.001.08 mit BICFI & strukturierter PstlAdr (streng typisiert, Sperren geschlossen)", () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);

    const basis = {
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.08",
      nachrichtenId: "MSG-08-1",
      zahlungsInfoId: "PMT-08-1",
      mandatReferenz: "MNDT-08-1",
      endeZuEndeId: "E2E-08-1",
      erstellungsZeitIso: "2027-01-02T10:00:00Z",
      faelligkeitsDatum: "2027-01-16",
      unterschriftsDatum: "2027-01-01",
      betragCent: 24900,
      glaeubigerName: "SYNTH Gläubiger",
      glaeubigerIban: SYNTH_GL_IBAN,
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: SYNTH_GL_ID,
      glaeubigerAdresse: { strtNm: "Musterstraße", bldgNb: "1", pstCd: "10115", twnNm: "Berlin", ctry: "de" },
      schuldnerName: "SYNTH Schuldner",
      schuldnerIban: SYNTH_SC_IBAN,
      schuldnerBic: "GENODEF1S01",
      schuldnerAdresse: { strtNm: "Testweg", bldgNb: "4", pstCd: "20095", twnNm: "Hamburg", ctry: "DE" },
      verwendungszweck: "SYNTH Vorschau",
    };

    const einzel = sepaPain008VorschauXml(basis);
    expect(einzel.ok).toBe(true);
    expect(einzel.schemaVersion).toBe("pain.008.001.08");
    expect(einzel.migrationsHinweis).toBeUndefined();
    expect(einzel.liveZahlungFreigegeben).toBe(false);
    expect(einzel.autoEinzugErlaubt).toBe(false);
    expect(einzel.xml).toContain("urn:iso:std:iso:20022:tech:xsd:pain.008.001.08");
    expect(einzel.xml).toContain("<BICFI>COBADEFFXXX</BICFI>");
    expect(einzel.xml).toContain("<PstlAdr><StrtNm>Testweg</StrtNm><BldgNb>4</BldgNb><PstCd>20095</PstCd><TwnNm>Hamburg</TwnNm><Ctry>DE</Ctry></PstlAdr>");
    expect(sepaPain008StrukturPruefen(einzel.xml)).toMatchObject({ ok: true, schemaVersion: "pain.008.001.08" });

    // P3 Negativtests: Nicht-String-Feld, fehlendes twnNm, IBAN in PstlAdr, XML-Escaping & nurSynthetischeVorschau: false
    expect(sepaPain008VorschauXml({
      ...basis,
      schuldnerAdresse: { pstCd: 20095, twnNm: "Hamburg", ctry: "DE" },
    })).toMatchObject({ ok: false, code: "EINGABE_UNGUELTIG" });
    expect(sepaPain008VorschauXml({
      ...basis,
      schuldnerAdresse: { pstCd: "20095", ctry: "DE" },
    })).toMatchObject({ ok: false, code: "EINGABE_UNGUELTIG" });
    expect(sepaPain008VorschauXml({
      ...basis,
      schuldnerAdresse: { strtNm: `Weg ${SYNTH_SC_IBAN}`, twnNm: "Hamburg", ctry: "DE" },
    })).toMatchObject({ ok: false, code: "EINGABE_UNGUELTIG" });
    expect(sepaPain008VorschauXml({
      ...basis,
      nurSynthetischeVorschau: false,
    })).toMatchObject({ ok: false, code: "LIVE_GESPERRT" });
    const escaped = sepaPain008VorschauXml({
      ...basis,
      schuldnerAdresse: { strtNm: 'A & B <"Weg">', twnNm: "München & Co", ctry: "DE" },
    });
    expect(escaped.ok).toBe(true);
    expect(escaped.xml).toContain("<StrtNm>A &amp; B &lt;&quot;Weg&quot;&gt;</StrtNm>");
    expect(escaped.xml).toContain("<TwnNm>München &amp; Co</TwnNm>");
    expect(sepaPain008StrukturPruefen(escaped.xml)).toMatchObject({ ok: true, schemaVersion: "pain.008.001.08" });

    const batch = sepaPain008BatchVorschauXml({
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.08",
      nachrichtenId: "MSG-B08",
      zahlungsInfoId: "PMT-B08",
      erstellungsZeitIso: "2027-01-02T10:00:00Z",
      faelligkeitsDatum: "2027-01-16",
      glaeubigerName: "SYNTH Gläubiger",
      glaeubigerIban: SYNTH_GL_IBAN,
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: SYNTH_GL_ID,
      transaktionen: [
        {
          endeZuEndeId: "E2E-B1",
          mandatReferenz: "MNDT-B1",
          unterschriftsDatum: "2027-01-01",
          betragCent: 8900,
          schuldnerName: "SYNTH A",
          schuldnerIban: SYNTH_SC_IBAN,
          schuldnerAdresse: { pstCd: "10115", twnNm: "Berlin", ctry: "DE" },
        },
        {
          endeZuEndeId: "E2E-B2",
          mandatReferenz: "MNDT-B2",
          unterschriftsDatum: "2027-01-01",
          betragCent: 24900,
          schuldnerName: "SYNTH B",
          schuldnerIban: SYNTH_SC_IBAN,
        },
      ],
    });
    expect(batch.ok).toBe(true);
    expect(batch.schemaVersion).toBe("pain.008.001.08");
    expect(batch.ctrlSumCent).toBe(33800);
    expect(sepaPain008StrukturPruefen(batch.xml)).toMatchObject({ ok: true, schemaVersion: "pain.008.001.08", anzahl: 2, ctrlSumCent: 33800 });

    expect(sepaPain008VorschauXml({
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.99",
    })).toMatchObject({ ok: false, code: "EINGABE_UNGUELTIG" });
  });

  it("B05: jahresUpgradeDifferenzTaggenau rechnet exakt taggenau inkl. Schaltjahr & strikter Negativ-/Randfallprüfungen", () => {
    // Abwärtskompatibilität bestehender Monats-Aufruf
    const alt = jahresUpgradeDifferenzBerechnen(89, 249, 6, 10);
    expect(alt.restmonate).toBe(6);
    expect(alt.differenzCent).toBe(14400 * 6);

    // Normaljahr 2027 (365 Tage), 184 Resttage
    const tag = jahresUpgradeDifferenzTaggenau({
      altMonatsNetto: 89,
      neuMonatsNetto: 249,
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-12-31",
      wechselAm: "2027-07-01",
      rabattProzent: 10,
    });
    expect(tag.berechnungsart).toBe("taggenau");
    expect(tag.gesamtTagePeriode).toBe(365);
    expect(tag.restTage).toBe(184);
    expect(tag.vertragsendeErhalten).toBe("2027-12-31");
    expect(tag.altJahrCent).toBe(96120);
    expect(tag.neuJahrCent).toBe(268920);
    expect(tag.anrechnungCent).toBe(Math.round((96120 * 184) / 365));
    expect(tag.neuRestAnteilCent).toBe(Math.round((268920 * 184) / 365));
    expect(tag.differenzCent).toBe(tag.neuRestAnteilCent - tag.anrechnungCent);
    // Ehrlich: ohne explizit übergebenes bereitsAbgerechnetCent nicht als geprüft markiert
    expect(tag.doppelberechnungAusgeschlossen).toBe(false);

    // Allowlist-Schutz: optionen darf altMonatsNetto / neuMonatsNetto / rabattProzent nicht überschreiben
    const doppelt = jahresUpgradeDifferenzBerechnen(89, 249, 0, undefined, {
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-12-31",
      wechselAm: "2027-07-01",
      bereitsAbgerechnetCent: tag.differenzCent,
      altMonatsNetto: 999,
      rabattProzent: 90,
    });
    expect(doppelt.altCent).toBe(8900);
    expect(doppelt.rabattProzent).toBe(10);
    expect(doppelt.differenzCent).toBe(0);
    expect(doppelt.doppelberechnungAusgeschlossen).toBe(true);

    // vorauszahlungCent === null -> Fallback auf altJahrCent
    const nullVor = jahresUpgradeDifferenzTaggenau({
      altMonatsNetto: 89,
      neuMonatsNetto: 249,
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-12-31",
      wechselAm: "2027-07-01",
      vorauszahlungCent: null,
    });
    expect(nullVor.vorauszahlungCent).toBe(96120);

    // Schaltjahr 2028 (366 Tage)
    const schalt = jahresUpgradeDifferenzTaggenau({
      altMonatsNetto: 89,
      neuMonatsNetto: 249,
      zeitraumVon: "2028-01-01",
      zeitraumBis: "2028-12-31",
      wechselAm: "2028-01-01",
      rabattProzent: 10,
    });
    expect(schalt.gesamtTagePeriode).toBe(366);
    expect(schalt.restTage).toBe(366);
    expect(schalt.differenzCent).toBe(268920 - 96120);

    // Negativ-/Randfalltests (P2.2 / P2.3)
    expect(() => jahresUpgradeDifferenzTaggenau({
      altMonatsNetto: 249, neuMonatsNetto: 89, zeitraumVon: "2027-01-01", zeitraumBis: "2027-12-31", wechselAm: "2027-07-01",
    })).toThrow(/Downgrade/);
    expect(() => jahresUpgradeDifferenzTaggenau({
      altMonatsNetto: 89, neuMonatsNetto: 249, zeitraumVon: "2027-01-01", zeitraumBis: "2028-12-31", wechselAm: "2027-07-01",
    })).toThrow(/366/);
    expect(() => jahresUpgradeDifferenzTaggenau({
      altMonatsNetto: 89, neuMonatsNetto: 249, zeitraumVon: "2027-02-29", zeitraumBis: "2028-02-28", wechselAm: "2027-07-01",
    })).toThrow(/Kalenderdaten/);
    expect(() => jahresUpgradeDifferenzTaggenau({
      altMonatsNetto: 89, neuMonatsNetto: 249, zeitraumVon: "2027-01-01", zeitraumBis: "2027-12-31", wechselAm: "2027-07-01", vorauszahlungCent: 12.5,
    })).toThrow(/ganze Zahl/);
    expect(() => jahresUpgradeDifferenzTaggenau({
      altMonatsNetto: 89, neuMonatsNetto: 249, zeitraumVon: "2027-01-01", zeitraumBis: "2027-12-31", wechselAm: "2027-07-01", bereitsAbgerechnetCent: "100",
    })).toThrow(/ganze Zahl/);
  });

  it("P05/A-6: Lohnart 1200 ist in Anzeige/Blatt eindeutig als vorläufiger Kontostand gekennzeichnet ohne automatische Auszahlung (+ P07 Freeze-Kompatibilität & datevCSV Zuwachs/Quoting)", () => {
    expect(LOHNARTEN_STD.mehrarbeit).toEqual({
      nr: "1200",
      text: "Mehrarbeit",
    });
    expect(MEHRARBEIT_ANNAHMEN_HINWEIS).toContain("Kontostand, vorläufig");
    expect(MEHRARBEIT_ANNAHMEN_HINWEIS).toContain("keine automatische Auszahlung eines Monatswerts");

    const mStd = {
      id: "m-csv-std",
      name: "SYNTH Kontostand",
      einstellungen: { bundesland: "BE", kontobeginn: "2026-11-01" },
      einheiten: [{ id: "e1", name: "Team" }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 0, faktor: 1, form: "regel" }],
      personen: [{
        id: "p1",
        personalnummer: "1001",
        vorname: "Ada",
        nachname: "Test",
        rolle: "mitarbeiter",
        status: "aktiv",
        eintritt: "2026-01-01",
        wochenstunden: 0,
        stundenuebertrag: 0,
        zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }],
      }],
      abweichungen: { "p1|2026-11-01": "F" },
      erfassung: { "p1|2026-11-01": { start: "06:00", ende: "14:00", pause: 0, bestaetigt: true } },
      abwesenheiten: [],
      anfragen: [],
      lohnarten: { ...LOHNARTEN_STD },
      monatsabschluss: {},
    };
    expect(lohnausgabeText(mStd, "2026-11")).toContain("Mehrarbeit (Kontostand, vorläufig)");
    const mStdZuw = { ...mStd, lohnarten: { ...LOHNARTEN_STD, mehrarbeit: { ...LOHNARTEN_STD.mehrarbeit, form: "zuwachs" } } };
    lohnSchalterSetzen({ mehrarbeitWahl: true });
    try {
      expect(lohnausgabeText(mStdZuw, "2026-11")).toContain("Mehrarbeit (Zuwachs, vorläufig)");
    } finally {
      lohnSchalterSetzen({});
    }

    const mZuw = {
      id: "m-csv-zuw",
      name: "SYNTH Zuwachs",
      einstellungen: { bundesland: "BE", kontobeginn: "2026-12-01" },
      einheiten: [{ id: "e1", name: "Team" }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 0, faktor: 1, form: "regel" }],
      personen: [{
        id: "p1",
        personalnummer: "1001",
        vorname: "Ada",
        nachname: "Test",
        rolle: "mitarbeiter",
        status: "aktiv",
        eintritt: "2026-01-01",
        wochenstunden: 0,
        stundenuebertrag: 0,
        zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }],
      }],
      abweichungen: { "p1|2026-12-01": "F" },
      erfassung: { "p1|2026-12-01": { start: "06:00", ende: "14:00", pause: 0, bestaetigt: true } },
      abwesenheiten: [],
      anfragen: [],
      lohnarten: {
        ...LOHNARTEN_STD,
        mehrarbeit: { nr: "1200", text: "Mehrarbeit (Kontostand, vorläufig)", form: "zuwachs" },
      },
      monatsabschluss: {},
    };
    lohnSchalterSetzen({ mehrarbeitWahl: true });
    try {
      const csv = datevCSV(mZuw, "2026-12", { mitPlan: true });
      const zeile1200 = csv.replace(/^\uFEFF/, "").split("\r\n").find((z) => z.includes(";1200;"));
      expect(zeile1200).toBeTruthy();
      const spalten = zeile1200.split(";");
      expect(spalten).toHaveLength(8);
      expect(spalten[4]).toMatch(/^"(?:[^"]|"")*"$/);
      expect(spalten[4]).toContain("Mehrarbeit (Zuwachs, vorläufig)");
      expect(spalten[4]).not.toContain("Kontostand");
    } finally {
      lohnSchalterSetzen({});
    }
  });
});
