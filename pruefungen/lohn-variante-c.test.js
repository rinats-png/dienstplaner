/* Variante C (Betreiberentscheidung 01.01.2027, ID 08.04 Lohnfreigabe):
   Selbstverwaltung des Vier-Augen-Prinzips bei der Lohnabrechnung ohne Wartefristen,
   Regel-Festschreibung je Vorgang, Umgehungsschutz, Einzelschalter-Wechselwirkung,
   Protokoll, Bestandskunden-Kompatibilität und UI-/Vertragsprüfungen. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as S from "../server/lib/schalter.mjs";
import * as LSt from "../server/lib/lohn-standard.mjs";
import { abschliessen, wiederoeffnen, korrekturBeginnen, lohnexportFreigeben, lohnexportBestaetigen, exportZeilenFuer, datevZeilenAbdruck, VORMONAT_KATEGORIEN } from "../server/lib/monatsabschluss.mjs";
import { lohnfreigabeAusGespeichert } from "../server/lib/lohnfreigabe-person.mjs";
import { betriebSichtBetreiber } from "../server/lib/sicht.mjs";
import { Monatsabschluss } from "../src/ansichten/monatsabschluss.jsx";
import { Lohnausgabe } from "../src/ansichten/lohnausgabe.jsx";

const ENV_KEYS = [
  "CENTRIC_LOHN_ZWEITE_FREIGABE",
  "CENTRIC_LOHN_STORNO",
  "CENTRIC_LOHN_FOLGEMONATE",
  "CENTRIC_LOHN_FREIGABE_STANDARD_AB",
];
const envAlt = {};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(JETZT);
  for (const k of ENV_KEYS) {
    envAlt[k] = process.env[k];
    delete process.env[k];
  }
});
afterEach(() => {
  vi.useRealTimers();
  for (const k of ENV_KEYS) {
    if (envAlt[k] === undefined) delete process.env[k];
    else process.env[k] = envAlt[k];
  }
});

const HEUTE = "2027-01-15";
const JETZT = new Date("2027-01-15T10:00:00.000Z");

const basisBetrieb = (extra = {}) => ({
  id: "m-vc",
  name: "Pflegebetrieb Variante C",
  branche: "pflege",
  einheiten: [{ id: "e1", name: "Station 1" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, aktiv: true }],
  personen: [
    { id: "l1", vorname: "Anna", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv", eintritt: "2025-01-01", personalnummer: "1001" },
    { id: "l2", vorname: "Ben", nachname: "Zweit", rolle: "leitung", bereich: "ALLE", status: "aktiv", eintritt: "2025-01-01", personalnummer: "1002" },
    { id: "a1", vorname: "Clara", nachname: "Kraft", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", eintritt: "2025-01-01", personalnummer: "1003" },
  ],
  einstellungen: { ruhezeit: 11 },
  abweichungen: { "a1|2026-12-05": "F" },
  anfragen: [],
  nachrichten: [],
  abwesenheiten: [],
  ...extra,
});

describe("ID 08.04 Variante C — Selbstverwaltung ohne Wartefristen", () => {
  it("sofortige Aktivierung unabhängig von CENTRIC_LOHN_FREIGABE_STANDARD_AB; neue Betriebe starten deaktiviert", () => {
    const m0 = basisBetrieb();
    expect(S.lohnRegelJetzt(m0, JETZT)).toEqual({ aktiv: false, version: 0, seit: null });
    expect(S.lohnStandardFuer(m0, "2027-01", JETZT)).toBe(false);
    expect(S.lohnSchalterFuer("leitung", m0)).toMatchObject({ vierAugen: true });

    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2028-06";
    const r = LSt.vierAugenAendern(
      m0,
      { aktiv: true, wirksam: "sofort", begruendung: "Doppelprüfung erwünscht" },
      { personId: "l1", name: "Anna Leitung" },
      JETZT,
      HEUTE,
      { verfuegbar: 2 },
    );
    expect("status" in r).toBe(false);
    expect(r.ereignis).toMatchObject({ aktion: "wirksam", alt: false, neu: true, version: 1, wirksam: "sofort" });
    expect(S.lohnStandardFuer(r.mandant, "2027-01", JETZT)).toBe(true);
    expect(S.stornoFuer(r.mandant, "2027-01")).toBe(true);
    expect(S.folgemonateFuer(r.mandant, "2027-01")).toBe(true);
    expect(r.mandant.einstellungen.lohnFreigabeStandard.schema).toBe(2);
    expect(r.mandant.einstellungen.lohnFreigabeStandard.protokoll[0]).toMatchObject({
      alt: false,
      neu: true,
      version: 1,
      begruendung: "Doppelprüfung erwünscht",
      von: { personId: "l1", name: "Anna Leitung" },
    });
  });

  it("Aktivierung verweigert bei < 2 verfügbaren Personen (fail-closed, kein stilles Aktivieren)", () => {
    const m0 = basisBetrieb();
    const r = LSt.vierAugenAendern(
      m0,
      { aktiv: true, wirksam: "sofort" },
      { personId: "l1", name: "Anna Leitung" },
      JETZT,
      HEUTE,
      { verfuegbar: 1 },
    );
    expect(r).toMatchObject({ status: 409, code: "VIERAUGEN_VORAUSSETZUNG" });
    expect(m0.einstellungen.lohnFreigabeStandard).toBeUndefined();

    const ansicht = LSt.vierAugenAnsicht(m0, JETZT, HEUTE, {
      berechtigte: [
        { id: "l1", name: "Anna Leitung", rolle: "leitung", verfuegbar: true },
        { id: "l2", name: "Ben Zweit", rolle: "leitung", verfuegbar: false, grund: "Kein Zugang" },
      ],
      darfAendern: true,
    });
    expect(ansicht.voraussetzungen).toMatchObject({ erfuellt: false, verfuegbar: 1, benoetigt: 2 });
    expect(ansicht.voraussetzungen.fehlend[0]).toMatchObject({ code: "VIERAUGEN_ZU_WENIG", ziel: "berechtigungen" });
  });

  it("Vormerkung, Änderung und Rücknahme vor Wirksamwerden + vollständiges Protokoll", () => {
    const m0 = basisBetrieb();
    const v1 = LSt.vierAugenAendern(m0, { aktiv: true, wirksam: "naechsterMonat" }, { personId: "l1", name: "Anna Leitung" }, JETZT, HEUTE, { verfuegbar: 2 });
    expect(v1.ereignis).toMatchObject({ aktion: "vorgemerkt", ab: "2027-02", version: 1 });
    expect(S.lohnStandardFuer(v1.mandant, "2027-01", JETZT)).toBe(false);
    expect(S.lohnStandardFuer(v1.mandant, "2027-02", new Date("2027-02-01T00:00:00.000Z"))).toBe(true);

    // Unzulässige Monate
    for (const ab of ["2027-01", "2026-12", "2035-01"]) {
      expect(LSt.vierAugenAendern(v1.mandant, { aktiv: true, wirksam: "monat", ab }, { personId: "l1", name: "Anna Leitung" }, JETZT, HEUTE, { verfuegbar: 2 }))
        .toMatchObject({ status: 409, code: "VIERAUGEN_MONAT" });
    }

    // Ändern auf frei gewählten künftigen Monat
    const v2 = LSt.vierAugenAendern(v1.mandant, { aktiv: true, wirksam: "monat", ab: "2027-05", begruendung: "Verschoben" }, { personId: "l2", name: "Ben Zweit" }, new Date("2027-01-16T10:00:00.000Z"), "2027-01-16", { verfuegbar: 2 });
    expect(v2.ereignis).toMatchObject({ aktion: "geaendert", ab: "2027-05", version: 2 });
    expect(v2.mandant.einstellungen.lohnFreigabeStandard.regeln).toHaveLength(1);

    // Rücknahme
    const v3 = LSt.vierAugenAendern(v2.mandant, { zuruecknehmen: true }, { personId: "l1", name: "Anna Leitung" }, new Date("2027-01-17T10:00:00.000Z"), "2027-01-17", { verfuegbar: 2 });
    expect(v3.ereignis).toMatchObject({ aktion: "zurueckgenommen", version: 2 });
    expect(v3.mandant.einstellungen.lohnFreigabeStandard.regeln).toHaveLength(0);
    expect(v3.mandant.einstellungen.lohnFreigabeStandard.protokoll.map((p) => p.aktion)).toEqual(["vorgemerkt", "geaendert", "zurueckgenommen"]);
  });

  it("Umgehungsschutz: Regel-Festschreibung laufender Vorgänge, Wiederöffnen senkt nie, Rangschutz bleibt", () => {
    const m0 = basisBetrieb();
    const an = LSt.vierAugenAendern(m0, { aktiv: true, wirksam: "sofort" }, { personId: "l1", name: "Anna Leitung" }, JETZT, HEUTE, { verfuegbar: 2 }).mandant;
    const regel = S.regelFuerBeginn(an, "2026-12", JETZT);
    expect(regel).toMatchObject({ version: 1, zweiteFreigabe: true });

    const zu = abschliessen(an, { monat: "2026-12", trotzPrueffaellen: true }, { personId: "l1", rolle: "leitung" }, JETZT, "ab-1", HEUTE, {
      freigabeBerechtigte: ["l1", "l2"],
      regel,
    });
    expect("status" in zu).toBe(false);
    expect(zu.mandant.monatsabschluss["2026-12"].regel).toMatchObject({ version: 1, zweiteFreigabe: true });

    // Sofortige Deaktivierung für NEUE Vorgänge
    const aus = LSt.vierAugenAendern(zu.mandant, { aktiv: false, wirksam: "sofort" }, { personId: "l1", name: "Anna Leitung" }, new Date("2027-01-15T10:05:00.000Z"), HEUTE, { verfuegbar: 2 }).mandant;
    expect(S.lohnStandardFuer(aus, "2027-01", new Date("2027-01-15T10:06:00.000Z"))).toBe(false);
    // Laufender Vorgang 2026-12 behält zwingend die zweite Freigabe + Rangschutz bleibt an
    expect(S.zweiteFreigabeFuer(aus, "2026-12")).toBe(true);
    expect(S.zweiteFreigabeBeiAbschluss(aus, "2026-12", new Date("2027-01-15T10:06:00.000Z"))).toBe(true);
    expect(S.zweiteFreigabeLaeuft(aus)).toBe(true);
    expect(S.lohnStandardJetzt(aus)).toBe(true);
    expect(S.lohnSchalterFuer("leitung", aus)).toMatchObject({ zweiteFreigabe: true });

    // Export ohne zweite Freigabe bleibt gesperrt
    const zeilenAbd = datevZeilenAbdruck(exportZeilenFuer(aus, "2026-12").zeilen);
    const exp = lohnexportBestaetigen(aus, { monat: "2026-12", abdruck: zu.eintrag.abdruck, stand: zu.eintrag.stand, zeilen: zeilenAbd }, { personId: "l1", rolle: "leitung" }, new Date("2027-01-15T10:07:00.000Z"), "ex-1", { zweiteFreigabe: S.zweiteFreigabeFuer(aus, "2026-12") });
    expect([exp.status, exp.code]).toEqual([409, "ZWEITE_FREIGABE_FEHLT"]);

    // Wiederöffnen und erneutes Abschließen senkt die Regel nicht
    const offen = wiederoeffnen(aus, { monat: "2026-12", grund: "Testweise wieder geöffnet" }, { personId: "l1", rolle: "leitung" }, new Date("2027-01-15T10:08:00.000Z"), "wo-1");
    expect("status" in offen).toBe(false);
    expect(offen.mandant.monatsabschluss["2026-12"].regel.zweiteFreigabe).toBe(true);
    const regelNeu = S.regelFuerBeginn(offen.mandant, "2026-12", new Date("2027-01-15T10:09:00.000Z"));
    expect(regelNeu.zweiteFreigabe).toBe(true);
    const zu2 = abschliessen(offen.mandant, { monat: "2026-12", trotzPrueffaellen: true }, { personId: "l1", rolle: "leitung" }, new Date("2027-01-15T10:09:00.000Z"), "ab-2", HEUTE, {
      freigabeBerechtigte: ["l1", "l2"],
      regel: regelNeu,
    });
    expect(zu2.mandant.monatsabschluss["2026-12"].regel.zweiteFreigabe).toBe(true);

    // Korrekturbeginn hält ebenfalls die beim Beginn geltende Regel fest
    const zeilenAbd2 = datevZeilenAbdruck(exportZeilenFuer(zu2.mandant, "2026-12").zeilen);
    const fg = lohnexportFreigeben(zu2.mandant, { monat: "2026-12", abdruck: zu2.eintrag.abdruck, stand: zu2.eintrag.stand, zeilen: zeilenAbd2 }, { personId: "l2", rolle: "leitung" }, new Date("2027-01-15T10:09:30.000Z"), "fg-1");
    expect("status" in fg).toBe(false);
    const ex2 = lohnexportBestaetigen(
      fg.mandant,
      {
        monat: "2026-12",
        abdruck: zu2.eintrag.abdruck,
        stand: zu2.eintrag.stand,
        zeilen: zeilenAbd2,
        trotzVormonat: true,
        vormonatKategorie: Object.keys(VORMONAT_KATEGORIEN)[0],
        vormonatGrund: "Testlauf ohne abgeschlossene Vormonate",
      },
      { personId: "l1", rolle: "leitung" },
      new Date("2027-01-15T10:10:00.000Z"),
      "ex-2",
      { zweiteFreigabe: S.zweiteFreigabeFuer(fg.mandant, "2026-12") },
    );
    expect("status" in ex2).toBe(false);
    const kor = korrekturBeginnen(ex2.mandant, { monat: "2026-12", anlass: "fehler", grund: "Korrektur nach Export prüfen" }, { personId: "l1", rolle: "leitung" }, new Date("2027-01-15T10:11:00.000Z"), "k-1", { regel: { version: 2, zweiteFreigabe: false, am: "2027-01-15T10:11:00.000Z" } });
    expect("status" in kor).toBe(false);
    expect(kor.mandant.monatsabschluss["2026-12"].korrektur.regel).toMatchObject({ version: 2, zweiteFreigabe: false });
  });

  it("Globale Einzelschalter vs. explizite Kundenregel (Gruppe G + Variante C)", () => {
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    process.env.CENTRIC_LOHN_STORNO = "true";
    process.env.CENTRIC_LOHN_FOLGEMONATE = "true";

    // Bestandskunde OHNE explizite Variante-C-Regel: Einzelschalter wirken abwärtskompatibel weiter
    const mOhne = basisBetrieb();
    expect(S.zweiteFreigabeFuer(mOhne, "2027-01")).toBe(true);
    expect(S.zweiteFreigabeBeiAbschluss(mOhne, "2027-01", JETZT)).toBe(true);
    expect(S.stornoFuer(mOhne, "2027-01")).toBe(true);
    expect(S.folgemonateFuer(mOhne, "2027-01")).toBe(true);
    expect(S.lohnSchalterFuer("leitung", mOhne)).toMatchObject({ zweiteFreigabe: true, storno: true, vierAugen: true });
    expect(S.lohnRegelEffektiv(mOhne, JETZT)).toMatchObject({ aktiv: true, explizit: false });

    // Betrieb deaktiviert ausdrücklich per Variante C: Einzelschalter erzwingen KEINE Zwangssperre für neue Vorgänge
    const rAus = LSt.vierAugenAendern(mOhne, { aktiv: false, wirksam: "sofort" }, { personId: "l1", name: "Anna Leitung" }, JETZT, HEUTE, { verfuegbar: 2 });
    expect("status" in rAus).toBe(false);
    const mAus = rAus.mandant;
    expect(S.hatExpliziteWirksameLohnRegel(mAus, JETZT, "2027-01")).toBe(true);
    expect(S.zweiteFreigabeFuer(mAus, "2027-01")).toBe(false);
    expect(S.zweiteFreigabeBeiAbschluss(mAus, "2027-01", JETZT)).toBe(false);
    expect(S.stornoFuer(mAus, "2027-01")).toBe(false);
    expect(S.folgemonateFuer(mAus, "2027-01")).toBe(false);
    expect(S.lohnSchalterFuer("leitung", mAus)).toEqual({ vierAugen: true });

    // Laufender Vorgang mit festgeschriebener zweiter Freigabe bleibt trotzdem geschützt
    const mMitLaufend = {
      ...mAus,
      monatsabschluss: { "2026-12": { abgeschlossen: true, am: "2027-01-10T09:00:00.000Z", regel: { version: 0, zweiteFreigabe: true, am: "2027-01-10T09:00:00.000Z" } } },
    };
    expect(S.zweiteFreigabeFuer(mMitLaufend, "2026-12")).toBe(true);
    expect(S.lohnSchalterFuer("leitung", mMitLaufend)).toMatchObject({ zweiteFreigabe: true, vierAugen: true });
    // Ein explizit mit false festgeschriebener Vorgang wird auch bei globalem Schalter nicht nachträglich gesperrt
    const mMitAusVorgang = {
      ...mAus,
      monatsabschluss: { "2027-01": { abgeschlossen: true, am: JETZT.toISOString(), regel: { version: 1, zweiteFreigabe: false, am: JETZT.toISOString() } } },
    };
    expect(S.zweiteFreigabeFuer(mMitAusVorgang, "2027-01")).toBe(false);
  });

  it("Bestandskunden-Kompatibilität (Altformat) & Betreiber-Sicht rein lesend ohne Personenbezug", () => {
    const mAlt = basisBetrieb({ einstellungen: { lohnFreigabeStandard: { ab: "2027-02", eingefuehrtAm: "2026-12-01T09:00:00.000Z", von: "betreiber" } } });
    expect(S.lohnStandardFuer(mAlt, "2027-01", JETZT)).toBe(false);
    expect(S.lohnStandardFuer(mAlt, "2027-02", JETZT)).toBe(true);
    expect(lohnfreigabeAusGespeichert(mAlt, basisBetrieb()).einstellungen.lohnFreigabeStandard).toEqual(mAlt.einstellungen.lohnFreigabeStandard);

    const sicht = betriebSichtBetreiber(mAlt);
    expect(sicht.lohnFreigabeStandard).toHaveProperty("aktiv");
    expect(sicht.lohnFreigabeStandard).toHaveProperty("version");
    expect(sicht.lohnFreigabeStandard).toHaveProperty("seit");
    expect(sicht.lohnFreigabeStandard).toHaveProperty("vorgemerkt");
    expect(JSON.stringify(sicht.lohnFreigabeStandard)).not.toContain("Anna");
  });

  it("UI: Regel-Anzeige am Abschlussmonat/Lohnausgabe & Verträge in VierAugenKarte", () => {
    const m = basisBetrieb({
      monatsabschluss: {
        "2026-12": {
          abgeschlossen: true,
          am: "2027-01-15T10:00:00.000Z",
          wer: { personId: "l1", name: "Anna Leitung" },
          regel: { version: 3, zweiteFreigabe: true, am: "2027-01-15T09:55:00.000Z" },
        },
      },
    });
    const sitz = { rolle: "leitung", person: m.personen[0], mandant: m };
    const maHtml = renderToStaticMarkup(h(Monatsabschluss, { sitz, ym: "2026-12", akt: {} }));
    expect(maHtml).toContain("data-abschluss-regel");
    expect(maHtml).toContain("Regelversion 3");
    expect(maHtml).toContain("Aktiviert");

    const laHtml = renderToStaticMarkup(h(Lohnausgabe, { sitz, ym: "2026-12", akt: {} }));
    expect(laHtml).toContain("data-abschluss-regel");
    expect(laHtml).toContain("Regelversion 3");

    const src = readFileSync(new URL("../src/komponenten/vier-augen-karte.jsx", import.meta.url), "utf8");
    expect(src).toContain('ton={a.aktiv ? "ok" : "neutral"}');
    expect(src).toContain('ansichtOeffnen("personal")');
    expect(src).toContain("e.ansicht.voraussetzungen");
    expect(src).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});
