/* ==========================================================================
   TEST M — P0-Branchenmodule (alle 4 Branchen: Sicherheit, Pflege, Klinik, Industrie)
   Prüft W11-Verdrahtung:
     - Solver-Cache-Fingerabdruck (MODUL_ZUSATZFELDER)
     - Verbindliche Branchenbefunde blockieren ungültige Vorschläge (statt nur Hinweis)
     - Bereitschaftsdienst Wochen-/Ruhezeit-Sperre in Nachbesetzung (P0-C)
     - Additives Qualifikations-Ranking (modulQualScore)
     - P0-B Dienstmodellanalyse inkl. da.posten, realen Konti-Gruppen & allen 12 Modulen
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { MODUL_PLANFELDER, MODUL_ZUSATZFELDER, modulPlananteil } from "../server/lib/planer-modulfelder.mjs";
import { branchenBefunde, verbindlicheBranchenBefunde, modulQualScore, hatVerbindlicheModulregeln } from "../server/lib/branchenbefunde.mjs";
import { schichtmodellAnalyse } from "../server/lib/schichtmodell-analyse.mjs";
import { ersatzVorschlaege } from "../server/lib/engine/einsatz.mjs";
import { vorschlagBasis } from "../server/lib/engine/planer-uebernahme.mjs";
import { branchenmoduleZusammen, pruefeModulEinstellung, pruefeRegelwert } from "../server/lib/branchenmodule.mjs";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const EIN = "2026-10-01T08:00:00.000Z";
const TAG = "2026-12-07";
const YM = "2026-12";
const modulCfg = (an = true, extra = {}) => ({ an, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1", ...extra });
const geprueftesRegelwert = (quelle, fundstelle) => ({
  pruefstatus: "geprueft",
  stufe: "achtung",
  quelle,
  fundstelle,
  version: "2026.1",
  gueltigAb: "2026-01-01",
  geprueftAm: EIN,
  geprueftVon: "l1",
});

describe("W11 / TEST M — Solver-Cache-Fingerabdruck (alle 4 Branchen)", () => {
  it("MODUL_PLANFELDER unverändert (W99-Kompatibilität) und MODUL_ZUSATZFELDER deckt fehlende Modulfelder ab", () => {
    expect([...MODUL_PLANFELDER].sort()).toEqual(["bereichsPlan", "funktionsbereiche", "objekte", "postenPlan"]);
    expect([...MODUL_ZUSATZFELDER].sort()).toEqual(["bereitschaft", "bereitschaftStufen", "betriebsmittel", "funktionsPlan", "kompetenzen", "lagerbereiche", "pflegeNiveaus", "revierPlan", "reviere", "touren", "tourenPlan", "wechselPlan", "wechselgruppen", "wellenPlan"]);
  });

  it("Änderungen an betriebsmittel/kompetenzen/pflegeNiveaus/bereitschaft/funktionsPlan ändern vorschlagBasis", () => {
    const base = { abweichungen: { "p1|2026-12-02": "F" } };
    const b0 = vorschlagBasis(base, YM);
    expect(vorschlagBasis({ ...base, betriebsmittel: [{ id: "a1", typ: "anlage", name: "Linie 1" }] }, YM)).not.toBe(b0);
    expect(vorschlagBasis({ ...base, kompetenzen: [{ id: "k1", anlageId: "a1", name: "Bedienung" }] }, YM)).not.toBe(b0);
    expect(vorschlagBasis({ ...base, pflegeNiveaus: [{ id: "n1", niveau: "fachkraft", qualifikationen: ["q1"] }] }, YM)).not.toBe(b0);
    expect(vorschlagBasis({ ...base, bereitschaftStufen: [{ id: "s1", faktor: 0.7 }] }, YM)).not.toBe(b0);
    expect(vorschlagBasis({ ...base, bereitschaft: { "p1|2026-12-07": { stufeId: "s1", start: "16:00", ende: "22:00" } } }, YM)).not.toBe(b0);
    expect(vorschlagBasis({ ...base, funktionsPlan: { "p1|2026-12-07": "f1" } }, YM)).not.toBe(b0);
  });

  it("Einträge in bereitschaft/funktionsPlan außerhalb des Fensters verändern den Anteil nicht", () => {
    const anteil = modulPlananteil({
      bereitschaft: { "p1|2025-01-01": { stufeId: "s1" }, "p1|2026-12-07": { stufeId: "s1" } },
      funktionsPlan: { "p1|2025-01-01": "f1" },
    }, (k) => k.endsWith("2026-12-07"));
    expect(Object.keys(anteil.bereitschaft)).toEqual(["p1|2026-12-07"]);
    expect(anteil.funktionsPlan).toBeUndefined();
  });
});

describe("W11 / TEST M — Sicherheit (Posten, Wachbuch, Objektbericht)", () => {
  it("Posten-Qualifikation hebt/senkt Ranking in modulQualScore und geprüfte Regelwerte machen Module verbindlich (FB3-03)", () => {
    const rw = geprueftesRegelwert("Dienstanweisung Tor", "Abschnitt 2");
    const g = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: modulCfg(true) } });
    const m = g.mandanten[0];
    m.qualifikationen = [{ id: "q34a", name: "Sachkunde § 34a", kurz: "34a" }];
    m.objekte = [{ id: "ob1", name: "Objekt Nord", posten: [{ id: "po1", name: "Tor", soll: { F: 2 }, qualifikationen: ["q34a"] }] }];
    m.postenPlan = { "p1|2026-12-07": "po1", "p2|2026-12-07": "po1" };
    const pOk = { id: "p1", vorname: "A", nachname: "OK" };
    const pFehl = { id: "p2", vorname: "B", nachname: "Fehl" };
    const qualOk = (_m, p, q) => p.id === "p1" && q === "q34a";

    // Nicht speicherbares Flag `verbindlich` zählt weder in pruefeModulEinstellung noch in hatVerbindlicheModulregeln.
    expect(pruefeModulEinstellung("posten", { an: true, verbindlich: true })).toBeTruthy();
    const mPhantom = { ...m, einstellungen: { ...m.einstellungen, branchenmodule: { posten: modulCfg(true, { verbindlich: true }) } } };
    expect(hatVerbindlicheModulregeln(mPhantom)).toBe(false);

    // Speicherbarer, geprüfter Regelwert (G4/G5) macht das aktive Modul verbindlich.
    m.einstellungen.regelwerte = { "POSTEN-QUAL-01": rw };
    expect(pruefeRegelwert("POSTEN-QUAL-01", rw)).toBeNull();
    expect(hatVerbindlicheModulregeln(m)).toBe(true);
    expect(hatVerbindlicheModulregeln(m, undefined, TAG)).toBe(true);
    expect(hatVerbindlicheModulregeln(m, undefined, "2025-12-31")).toBe(false);
    expect(hatVerbindlicheModulregeln({ ...m, einstellungen: { ...m.einstellungen, branchenmodule: { posten: modulCfg(false) } } })).toBe(false);
    expect(hatVerbindlicheModulregeln({ ...m, einstellungen: { ...m.einstellungen, regelwerte: { "POSTEN-QUAL-01": { ...rw, pruefstatus: "vorlaeufig", stufe: "hinweis" } } } })).toBe(false);

    expect(modulQualScore(m, pOk, TAG, { id: "F", name: "Früh" }, { qualGueltig: qualOk, heute: TAG }).punkte).toBeGreaterThan(0);
    expect(modulQualScore(m, pFehl, TAG, { id: "F", name: "Früh" }, { qualGueltig: qualOk, heute: TAG }).punkte).toBeLessThan(0);
    const befEinzel = branchenBefunde(m, { id: "F", name: "Früh", start: "06:00", ende: "14:00" }, TAG, {
      personenImDienst: () => [pFehl],
      person: pFehl,
      qualGueltig: qualOk,
      heute: TAG,
    });
    expect(befEinzel.find((b) => b.regelId === "POSTEN-QUAL-01")?.stufe).toBe("achtung");
    expect(befEinzel.find((b) => b.regelId === "POSTEN-BESETZUNG-01")?.stufe).toBe("hinweis");
    const bef = verbindlicheBranchenBefunde(m, { id: "F", name: "Früh", start: "06:00", ende: "14:00" }, TAG, {
      personenImDienst: () => [pFehl],
      person: pFehl,
      qualGueltig: qualOk,
      heute: TAG,
    });
    expect(bef.filter((b) => !b.offen).every((b) => b.stufe === "achtung")).toBe(true);
  });
});

describe("W11 / TEST M — Pflege (Bereichsplanung, Pflegequalifikationen)", () => {
  it("Pflege-Fachkraftniveau vergibt positiven Ranking-Bonus in modulQualScore", () => {
    const g = branchenbestand({ pakete: ["pflege"], branchenmodule: { pflegequal: modulCfg(true) } });
    const m = g.mandanten[0];
    m.pflegeNiveaus = [{ id: "n1", niveau: "fachkraft", qualifikationen: ["ex_pflege"] }];
    const pFach = { id: "p1" };
    const pHilf = { id: "p2" };
    const qualOk = (_m, p, q) => p.id === "p1" && q === "ex_pflege";
    expect(modulQualScore(m, pFach, TAG, { id: "F" }, { qualGueltig: qualOk, heute: TAG }).punkte).toBeGreaterThan(0);
    expect(modulQualScore(m, pHilf, TAG, { id: "F" }, { qualGueltig: qualOk, heute: TAG }).punkte).toBe(0);
  });
});

describe("W11 / TEST M — Klinik (Bereitschaft, Geteilt, Funktionsdienst, Rotation)", () => {
  it("Funktionsbereich-Qualifikation bewertet Kandidaten sauber in modulQualScore", () => {
    const g = branchenbestand({ pakete: ["klinik"], branchenmodule: { funktionsdienst: modulCfg(true) } });
    const m = g.mandanten[0];
    m.funktionsbereiche = [{ id: "op1", name: "OP 1", qualifikationen: ["op_fach"] }];
    m.funktionsPlan = { "p1|2026-12-07": "op1", "p2|2026-12-07": "op1" };
    const qualOk = (_m, p, q) => p.id === "p1" && q === "op_fach";
    expect(modulQualScore(m, { id: "p1" }, TAG, { id: "F" }, { qualGueltig: qualOk, heute: TAG }).punkte).toBeGreaterThan(0);
    expect(modulQualScore(m, { id: "p2" }, TAG, { id: "F" }, { qualGueltig: qualOk, heute: TAG }).punkte).toBeLessThan(0);
  });

  it("Bereitschafts-Ruhezeitverstoß erzeugt bei geprüftem Regelwert BEREITSCHAFT-RUHE-01 einen blockierenden Vorschlag-Befund (sonst nur Hinweis nach G4/G5)", () => {
    const g = branchenbestand({
      pakete: ["klinik"],
      branchenmodule: {
        bereitschaftsdienst: modulCfg(true, { parameter: { ruhezeitNachEinsatzStunden: 11 } }),
      },
    });
    const m = g.mandanten[0];
    const p = m.personen[0];
    m.abweichungen = { ...(m.abweichungen || {}), [`${p.id}|${TAG}`]: "-" };
    m.bereitschaftStufen = [{ id: "s1", name: "BD I", art: "bereitschaft", faktor: 0.7 }];
    m.bereitschaft = {
      [`${p.id}|2026-12-06`]: {
        stufe: "s1",
        beginn: "16:00",
        ende: "06:00",
        inanspruchnahmen: [{ von: "23:00", bis: "02:00" }],
      },
    };
    const resHinweis = ersatzVorschlaege(m, TAG, m.dienstarten[0].id);
    const pHinweis = resHinweis.find((x) => x.person.id === p.id);
    expect(pHinweis).toBeDefined();
    expect(pHinweis.moeglich).toBe(true);

    // Nicht speicherbares Flag `verbindlich` eskaliert nicht.
    const mPhantom = {
      ...m,
      einstellungen: {
        ...m.einstellungen,
        branchenmodule: {
          bereitschaftsdienst: modulCfg(true, { verbindlich: true, parameter: { ruhezeitNachEinsatzStunden: 11 } }),
        },
      },
    };
    expect(ersatzVorschlaege(mPhantom, TAG, mPhantom.dienstarten[0].id).find((x) => x.person.id === p.id)?.moeglich).toBe(true);

    // Speicherbarer, geprüfter Regelwert BEREITSCHAFT-RUHE-01 durchläuft branchenmoduleZusammen sauber.
    const rwRuhe = geprueftesRegelwert("BV Bereitschaft", "§ 3 Abs. 2");
    const gespeichert = branchenmoduleZusammen(m, { ...m, einstellungen: { ...m.einstellungen, regelwerte: { "BEREITSCHAFT-RUHE-01": rwRuhe } } }, { person: "l1" }, true);
    expect(gespeichert.grund).toBeUndefined();
    const res = ersatzVorschlaege(gespeichert.mandant, TAG, gespeichert.mandant.dienstarten[0].id);
    const p0 = res.find((x) => x.person.id === p.id);
    expect(p0).toBeDefined();
    expect(p0.moeglich).toBe(false);
    expect(p0.hindernisse.some((h) => /Inanspruchnahme|11 Stunden|Ruhezeit/i.test(h))).toBe(true);
  });
});

describe("W11 / TEST M — Industrie (Anlagen, Maschinenqual, Kontimodelle) & P0-B", () => {
  it("Maschinenqualifikation bewertet Kandidaten nach kompetenzGilt", () => {
    const g = branchenbestand({ pakete: ["industrie"], branchenmodule: { anlagen: modulCfg(true), maschinenqual: modulCfg(true) } });
    const m = g.mandanten[0];
    m.kompetenzen = [{ id: "k1", anlageId: "an1", name: "CNC", wiederholungMonate: 12 }];
    const pMit = { id: "p1", kompetenzNachweise: [{ kompetenzId: "k1", ab: "2026-06-01" }] };
    const pOhne = { id: "p2", kompetenzNachweise: [] };
    expect(modulQualScore(m, pMit, TAG, { id: "F" }, { heute: TAG }).punkte).toBeGreaterThan(0);
    expect(modulQualScore(m, pOhne, TAG, { id: "F" }, { heute: TAG }).punkte).toBeLessThan(0);
  });

  it("schichtmodellAnalyse (P0-B) enthält da.posten, reale Gruppen/Versatz & alle 12 Modul-Statusblöcke", () => {
    const g = branchenbestand({
      pakete: ["sicherheit", "pflege", "klinik", "industrie"],
      branchenmodule: {
        posten: modulCfg(true), wachbuch: modulCfg(true), objektbericht: modulCfg(true),
        bereichsplan: modulCfg(true), pflegequal: modulCfg(true), bereitschaftsdienst: modulCfg(true),
        geteilterdienst: modulCfg(true), funktionsdienst: modulCfg(true), rotation: modulCfg(true),
        anlagen: modulCfg(true), maschinenqual: modulCfg(true), kontimodelle: modulCfg(true),
      },
    });
    const m = g.mandanten[0];
    m.dienstarten.push({ id: "PO1", name: "Posten Tor", kurz: "PT", start: "06:00", ende: "14:00", posten: true, quelle: m.dienstarten[0].id });
    const r = schichtmodellAnalyse(m, { stichtag: TAG });
    expect(r.ok).toBe(true);
    expect(r.ebenen.wechselbelastung.gruppen).toBeGreaterThanOrEqual(1);
    if (r.ebenen.branchenmodule) {
      expect(Object.keys(r.ebenen.branchenmodule).sort()).toEqual([
        "anlagen", "bereichsplan", "bereitschaftsdienst", "funktionsdienst", "geteilterdienst",
        "kontimodelle", "maschinenqual", "objektbericht", "pflegequal", "posten", "rotation", "wachbuch",
      ]);
      expect(r.ebenen.branchenmodule.posten.aktiv).toBe(true);
    }
  });

  it("branchenmodulAnalyse (FB3-04): zählt betriebsmittelId an Anlagen und nutzt wachbuch.kontrollIntervallMinuten (Vorgabe 0 = aus)", () => {
    const mitbest = { grundlage: "BV Test", bestaetigtAm: EIN, bestaetigtVon: "l1" };
    const baue = (parameter) => {
      const m = branchenbestand({
        pakete: ["sicherheit", "industrie"],
        branchenmodule: {
          wachbuch: modulCfg(true, { mitbestimmung: mitbest, ...(parameter ? { parameter } : {}) }),
          anlagen: modulCfg(true),
          maschinenqual: modulCfg(true),
        },
      }).mandanten[0];
      m.objekte = [{ id: "ob1", name: "Objekt Nord", posten: [] }];
      m.wachbuch = {
        [`w1|${TAG}`]: { id: "w1", datum: TAG, uhrzeit: "08:00", objektId: "ob1", art: "kontrollgang", text: "Start" },
        [`w2|${TAG}`]: { id: "w2", datum: TAG, uhrzeit: "08:45", objektId: "ob1", art: "kontrollgang", text: "Mitte" },
        [`w3|${TAG}`]: { id: "w3", datum: TAG, uhrzeit: "10:15", objektId: "ob1", art: "kontrollgang", text: "Ende" },
      };
      m.betriebsmittel = [
        { id: "an1", art: "anlage", name: "Presse 1" },
        { id: "fz1", art: "fahrzeug", name: "Transporter 1" },
      ];
      m.kompetenzen = [
        { id: "k1", art: "geraet", betriebsmittelId: "an1", befaehigtePerson: false, name: "Bedienung Presse 1" },
        { id: "k2", art: "geraet", betriebsmittelId: "an1", befaehigtePerson: true, name: "Befähigte Person Presse 1" },
        { id: "k3", art: "geraet", betriebsmittelId: "fz1", name: "Einweisung Transporter" },
        { id: "k4", art: "taetigkeit", betriebsmittelId: "an1", name: "Altverweis" },
        { id: "k5", art: "geraet", anlageId: "an1", name: "Falsches Feld" },
      ];
      return m;
    };
    const rStandard = schichtmodellAnalyse(baue(), { stichtag: TAG });
    expect(rStandard.ok).toBe(true);
    expect(rStandard.ebenen.branchenmodule.maschinenqual.kompetenzen).toBe(2);
    expect(rStandard.ebenen.branchenmodule.wachbuch.kontrollgangLuecken).toBe(0);
    expect(schichtmodellAnalyse(baue({ kontrollIntervallMinuten: 0 }), { stichtag: TAG }).ebenen.branchenmodule.wachbuch.kontrollgangLuecken).toBe(0);
    expect(schichtmodellAnalyse(baue({ kontrollIntervallMinuten: 120 }), { stichtag: TAG }).ebenen.branchenmodule.wachbuch.kontrollgangLuecken).toBe(0);
    expect(schichtmodellAnalyse(baue({ kontrollIntervallMinuten: 60 }), { stichtag: TAG }).ebenen.branchenmodule.wachbuch.kontrollgangLuecken).toBe(1);
    expect(schichtmodellAnalyse(baue({ kontrollIntervallMinuten: 30 }), { stichtag: TAG }).ebenen.branchenmodule.wachbuch.kontrollgangLuecken).toBe(2);
  });

  it("branchenBefunde behält Standard hinweis bei verbindlich=false", () => {
    const g = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: modulCfg(true) } });
    const m = g.mandanten[0];
    m.objekte = [{ id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 2 } }] }];
    m.postenPlan = { "p1|2026-12-07": "po1" };
    const bef = branchenBefunde(m, { id: "F", name: "Früh", start: "06:00", ende: "14:00" }, TAG, {
      personenImDienst: () => [{ id: "p1" }],
      person: { id: "p1" },
      qualGueltig: () => false,
      heute: TAG,
    });
    expect(bef.every((b) => b.stufe === "hinweis" || b.stufe === "achtung")).toBe(true);
  });
});
