/* ==========================================================================
   W42 / F7A — Altplanimport & Dienstplananalyse: Genauigkeit, Klärungspflicht
   und BE-Bindungen (Datenschutzhinweis, Bestandsschutz, manuelle Klärung,
   betriebsspezifische Legende, Entwurf-/Veröffentlichungskonflikt,
   24-Monats-Abgrenzung historischer Pläne von Ist-Daten).

   Synthetische Daten, deterministisch, 0 € (kein Modellaufruf, kein Netz).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  altplanZeilenAusTabelle,
  legendeAusTabelle,
  mappingAufloesen,
  mappingBestaetigen,
  mappingSammlungErstellen,
  parsePauseMinuten,
  spalteMehrfachSchichten,
  analysiereSchichtSegment,
  tagMonatOhneJahrLesen,
} from "../server/lib/intelligence/funktionen/altplan-tabelle.mjs";
import { altplanTabelleMaskieren } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import {
  altplanVorschau,
  ABWESENHEIT_HINWEIS,
  grenzDatum24Monate,
  historischeAbgrenzung,
} from "../server/lib/intelligence/funktionen/altplan.mjs";
import {
  erkenneTabellenStruktur,
  zuordnenDienstplanEntwurf,
  pruefeAltplanPlausibilitaet,
  uebernehmeAltplanVorschau,
  verarbeiteAltplanDokumentLokal,
  ALTPLAN_DATENSCHUTZ_HINWEIS as LOKAL_DATENSCHUTZ_HINWEIS,
  LOKAL_CODES,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { baueAltplanAnalyse, ALTPLAN_DATENSCHUTZ_HINWEIS } from "../server/funktionen/altplan.mjs";
import { altplanGruppen } from "../src/komponenten/altplan-vorschau.jsx";
import { bestand, S } from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2027-01-15";

const P = (id, vn, nn, extra = {}) => ({
  id,
  vorname: vn,
  nachname: nn,
  rolle: "mitarbeiter",
  bereich: "e1",
  wochenstunden: 38,
  imSchichtdienst: false,
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const musterBetrieb = (extra = {}) => ({
  id: "m1",
  name: "Pflegeheim Beispiel",
  einheiten: [{ id: "e1", name: "Wohnbereich A" }],
  bundesland: "HB",
  einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 3 },
  dienstarten: [
    { id: "dF", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:30", pause: 30, nacht: false, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "dS", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:30", pause: 30, nacht: false, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "dOP", kurz: "OP", name: "OP-Dienst", start: "07:00", ende: "15:30", pause: 30, nacht: false, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  ],
  personen: [
    P("l1", "Lena", "Brandt", { rolle: "leitung", personalnummer: "1000" }),
    P("p1", "Anna", "Muster", { personalnummer: "1001" }),
    P("p2", "Ben", "Beispiel", { personalnummer: "1002" }),
    P("p3", "Sam", "Gleich", { personalnummer: "1003" }),
    P("p4", "Sam", "Gleich", { personalnummer: "1004" }),
  ],
  abweichungen: {},
  abwesenheiten: [],
  anfragen: [],
  einspruenge: [],
  qualifikationen: [],
  veroeffentlichung: {},
  freigaben: {},
  monatsabschluss: {},
  ...extra,
});

const vorschauAufruf = (betrieb, zeilen, extra = {}) =>
  altplanVorschau({
    sitzung: S.leitung,
    anfrage: { zeilen },
    heute: HEUTE,
    ladeBestand: async () => bestand(betrieb),
    schalter: AN,
    funktionenFreigegeben: ["F7A"],
    ...extra,
  });

describe("W42 / F7A — Gesundheits- und Krankheitskürzel (Art.-9-Schutz)", () => {
  it("lässt K, KK, BV, AU und Diagnose-Hinweise in altplanTabelleMaskieren nicht einmal als Form-Probe durch", () => {
    const b = musterBetrieb();
    const sperrliste = sperrlisteBilden(b, { raum: "r1" });
    const tabelle = [
      ["Personalnummer", "01.01.2027", "02.01.2027"],
      ["1001", "K", "KK"],
      ["1002", "BV", "AU (Grippe)"],
    ];
    const r = altplanTabelleMaskieren({ tabelle, sperrliste, proben: 3 });
    expect(r.ok).toBe(true);
    const sp1 = r.paket.spalten.find((s) => s.index === 1);
    const sp2 = r.paket.spalten.find((s) => s.index === 2);
    expect(sp1.proben).toEqual([]);
    expect(sp2.proben).toEqual([]);
    expect(JSON.stringify(r.paket)).not.toMatch(/\b(K|KK|BV|AU|Grippe)\b/);
  });

  it("maskiert Gesundheitskürzel in legendeAusTabelle auch ohne sprechende Bedeutung", () => {
    const tab = [
      ["Legende"],
      ["K", "Sonderfall 1"],
      ["KK", "Kindkrank"],
      ["BV", "Beschäftigungsverbot"],
      ["FD", "Frühdienst 06:00-14:30"],
    ];
    const leg = legendeAusTabelle(tab);
    expect(leg.eintraege).toHaveLength(4);
    for (let i = 0; i < 3; i += 1) {
      expect(leg.eintraege[i].rolle).toBe("abwesenheit");
      expect(leg.eintraege[i].kuerzel).toBeNull();
      expect(leg.eintraege[i].normCode).toBeNull();
      expect(leg.eintraege[i].bedeutung).toBe(ABWESENHEIT_HINWEIS);
    }
    expect(leg.eintraege[3]).toMatchObject({ kuerzel: "FD", rolle: "dienst", beginn: "06:00", ende: "14:30" });
  });

  it("erkennt K?, KK!, BV* und F/K in altplanVorschau als Abwesenheit ohne Klartext; konfigurierte Dienstart OP bleibt vorrangig", async () => {
    const b = musterBetrieb();
    const r = await vorschauAufruf(b, [
      { personalnummer: "1001", datum: "2027-01-10", kuerzel: "K?" },
      { personalnummer: "1001", datum: "2027-01-11", kuerzel: "KK!" },
      { personalnummer: "1001", datum: "2027-01-12", kuerzel: "BV*" },
      { personalnummer: "1001", datum: "2027-01-13", kuerzel: "F/K" },
      { personalnummer: "1001", datum: "2027-01-14", kuerzel: "OP" },
    ]);
    expect(r.zahlen.abwesenheit).toBe(4);
    expect(r.zahlen.unbekanntKuerzel).toBe(0);
    expect(r.zahlen.zugeordnet).toBe(1);
    expect(r.abwesenheit).toEqual({ hinweis: ABWESENHEIT_HINWEIS, anzahl: 4 });
    const dump = JSON.stringify(r);
    expect(dump).not.toMatch(/K\?|KK!|BV\*|F\/K/);
  });
});

describe("W42 / F7A — Parsing-Genauigkeit & Klärungspflicht bei unklaren/widersprüchlichen Eingaben", () => {
  it("parst Pausen, Tag/Monat ohne Jahr, balancierte Mehrfachschichten und weist Nachsätze/Widersprüche fail-closed ab", () => {
    expect(parsePauseMinuten("30 Min.")).toEqual({ wert: 30 });
    expect(parsePauseMinuten("0:45")).toEqual({ wert: 45 });
    expect(parsePauseMinuten("0,5 h")).toEqual({ wert: 30 });
    expect(parsePauseMinuten("keine")).toEqual({ wert: 0 });
    expect(parsePauseMinuten("400").ungueltig).toBe(true);

    expect(tagMonatOhneJahrLesen("01.11")).toEqual({ tag: 1, monat: 11 });
    expect(tagMonatOhneJahrLesen("15. März")).toEqual({ tag: 15, monat: 3 });

    expect(spalteMehrfachSchichten("F (06:00-14:30, 30 Min. Pause)")).toEqual(["F (06:00-14:30, 30 Min. Pause)"]);
    expect(spalteMehrfachSchichten("06:00-10:00 / 16:00-20:00")).toEqual(["06:00-10:00", "16:00-20:00"]);

    expect(analysiereSchichtSegment("F (06:00-14:30, 30 Min. Pause)")).toMatchObject({
      kuerzel: "F",
      beginn: "06:00",
      ende: "14:30",
      pauseMin: 30,
      verankert: true,
    });
    expect(analysiereSchichtSegment("00:00-00:00")).toMatchObject({ verankert: false, zeitUngueltig: true });
    expect(analysiereSchichtSegment("F (06:00-07:00, 90 Min. Pause)")).toMatchObject({ verankert: false, pauseWiderspruch: true });
    expect(analysiereSchichtSegment("F (06:00-14:30)?").verankert).toBe(false);
  });

  it("meldet DOPPELTE_PERSONENZEILE mit zeilen-Array in altplanZeilenAusTabelle und verhindert sichere Einstufung in altplanVorschau", async () => {
    const tab = [
      ["Personalnummer", "01.01.2027", "02.01.2027"],
      ["1001", "F", ""],
      ["1001", "", "S"],
    ];
    const parsed = altplanZeilenAusTabelle(tab);
    expect(parsed.status).toBe("ok");
    const hinweis = (parsed.hinweise || []).find((h) => h.code === "DOPPELTE_PERSONENZEILE");
    expect(hinweis).toBeDefined();
    expect(hinweis.zeilen).toEqual([2, 3]);

    const b = musterBetrieb();
    const doppeltePersonenZeilen = new Set([1, 2]);
    const v = await vorschauAufruf(b, parsed.zeilen, { doppeltePersonenZeilen });
    expect(v.einstufung.sicher).toEqual([]);
    expect(v.einstufung.bittePruefen).toEqual([1, 2]);
    expect(v.nichtZugeordnet.zeilenDoppeltePersonenzeile).toEqual([1, 2]);
    expect(v.klaerungspflicht.erforderlich).toBe(true);
    expect(v.klaerungspflicht.gruende).toContain("doppelte_personenzeile");
  });

  it("markiert Listen-Layout mit Pausen-/Zeitwiderspruch als spezifischen Klärungsgrund in pipeline.mjs", () => {
    const b = musterBetrieb();
    const csv = [
      "Vorname;Nachname;Datum;Schicht;Beginn;Ende;Pause",
      "Anna;Muster;2027-01-10;F;06:00;14:30;30",
      "Ben;Beispiel;2027-01-10;F;06:00;14:30;900",
    ].join("\n");
    const tab = erkenneTabellenStruktur(csv);
    const entwurf = zuordnenDienstplanEntwurf(tab, b, { monat: "2027-01" });
    expect(entwurf.zuordnungen).toHaveLength(2);
    expect(entwurf.zuordnungen[0]).toMatchObject({ personId: "p1", dienstId: "dF", pause: 30 });
    expect(entwurf.zuordnungen[1].dienstId).toBeNull();
    expect(entwurf.zuordnungen[1].pruefungErforderlich).toBe(true);
    expect(entwurf.zuordnungen[1].quellreferenz.zuordnungsgrund).toBe("pause_ungueltig");
    const plaus = pruefeAltplanPlausibilitaet(entwurf, b, { heute: HEUTE, legendeVorhanden: false });
    expect(plaus.plausibel).toBe(false);
    expect(plaus.warnungen).toContain("LEGENDE_FEHLT");
    expect(plaus.klaerungspflicht.erforderlich).toBe(true);
  });

  it("markiert fehlende Legende, Legendenkonflikte und mehrdeutige Namen explizit als Klärungspflicht", async () => {
    const b = musterBetrieb();
    const r = await vorschauAufruf(
      b,
      [
        { name: "Sam Gleich", datum: "2027-01-10", kuerzel: "F" },
        { personalnummer: "1001", datum: "2027-01-10", kuerzel: "UNBEK99" },
      ],
      { legendeStatus: { vorhanden: false, eintraegeAnzahl: 0, konflikteAnzahl: 1, legendeHash: null } },
    );
    expect(r.einstufung.sicher).toEqual([]);
    expect(r.klaerungspflicht.erforderlich).toBe(true);
    expect(r.klaerungspflicht.gruende).toEqual(
      expect.arrayContaining(["mehrdeutige_person", "unbekanntes_kuerzel", "legende_fehlt", "legende_konflikt"]),
    );
  });
});

describe("W42 / F7A — BE-Bindungen (Datenschutzhinweis, Bestandsschutz, Klärung, Legende, Entwurf, 24 Monate)", () => {
  it("BE-03: Datenschutzhinweis in baueAltplanAnalyse, verarbeiteAltplanDokumentLokal und altplan-vorschau.jsx ohne Übernehmen/Blocker", () => {
    for (const hinweis of [ALTPLAN_DATENSCHUTZ_HINWEIS, LOKAL_DATENSCHUTZ_HINWEIS]) {
      expect(hinweis).toMatch(/Art\. 9 DSGVO/);
      expect(hinweis).toContain("K/KK/BV/AU/MS");
      expect(hinweis).toContain("ausnahmslos von der Übermittlung ausgeschlossen");
      expect(hinweis).toContain("Klarnamen");
      expect(hinweis).toContain("Interactions-API-Speicherung aus");
      expect(hinweis).toContain("generateContent");
      expect(hinweis).toContain("kein store");
      expect(hinweis).toContain("55 Tage");
      expect(hinweis).toContain("7-Tage-Löschfrist");
      expect(hinweis).not.toMatch(/nur maskiert|pseudonymisiert/i);
    }

    const uiQuelltext = readFileSync(path.join(WURZEL, "src/komponenten/altplan-vorschau.jsx"), "utf8");
    expect(uiQuelltext).toContain("Datenschutzhinweis:");
    expect(uiQuelltext).toContain("Art. 9 DSGVO");
    expect(uiQuelltext).toContain("K/KK/BV/AU/MS");
    expect(uiQuelltext).toContain("Klarnamen");
    expect(uiQuelltext).toContain("Interactions-API-Speicherung aus");
    expect(uiQuelltext).toContain("generateContent");
    expect(uiQuelltext).toContain("kein store");
    expect(uiQuelltext).toContain("55 Tage");
    expect(uiQuelltext).toContain("7-Tage-Löschfrist");
    expect(uiQuelltext).not.toMatch(/nur maskiert|pseudonymisiert/i);
    expect(uiQuelltext).not.toContain("BE-03");
    expect(uiQuelltext).not.toContain("Übernehmen");

    const b = musterBetrieb();
    const lokal = verarbeiteAltplanDokumentLokal({
      mime: "text/csv",
      bytes: Buffer.from("Personalnummer;2027-01-10\n1001;F\n", "utf8"),
      mandant: b,
      monat: "2027-01",
    });
    expect(lokal.datenschutzHinweis).toBe(LOKAL_DATENSCHUTZ_HINWEIS);
  });

  it("BE-05 & BE-08: Bestandsschutz, Entwurf-Konflikte und Schutz vor Überschreibung genehmigter Tausche/Abwesenheiten", async () => {
    const b = musterBetrieb({
      veroeffentlichung: { "2027-01": { am: "2026-12-20" } },
      abweichungen: { "p1|2027-01-10": "dF", "p2|2027-01-11": "dS" },
      anfragen: [{ id: "t1", typ: "tausch", status: "genehmigt", von: "2027-01-10", bis: "2027-01-10", personId: "p1", partnerId: "p2" }],
      abwesenheiten: [{ id: "ab1", personId: "p2", von: "2027-01-12", bis: "2027-01-12", status: "genehmigt", art: "urlaub" }],
    });
    const v = await vorschauAufruf(b, [{ personalnummer: "1001", datum: "2027-01-10", kuerzel: "S" }]);
    const analyse = baueAltplanAnalyse({
      mandant: b,
      mandantSchutz: b,
      vorschau: v,
      uebersprungen: [],
      heute: HEUTE,
      legendeStatus: { vorhanden: false, eintraegeAnzahl: 0, konflikteAnzahl: 0, legendeHash: null, legendeFehltBeiUnbekannt: false },
    });
    expect(analyse.datenschutzHinweis).toBe(ALTPLAN_DATENSCHUTZ_HINWEIS);
    expect(analyse.bestandsschutz).toMatchObject({
      planStatus: "entwurf",
      veroeffentlichterPlanUnveraendert: true,
      gegenVeroeffentlicht: 1,
      geschuetzteAenderungen: 1,
    });
    expect(analyse.klaerungspflicht.erforderlich).toBe(true);
    expect(analyse.klaerungspflicht.gruende).toContain("schutz_bestand");

    const entwurf = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Personalnummer", "2027-01-10"], zeilen: [["1001", "S"]] },
      b,
      { monat: "2027-01" },
    );
    const ueber = uebernehmeAltplanVorschau(entwurf, { ...b, veroeffentlichung: {}, freigaben: {}, monatsabschluss: {} }, {
      rolle: "leitung",
      bestaetigt: true,
      vorschauHash: entwurf.vorschauHash,
    });
    expect(ueber.ok).toBe(false);
    expect(ueber.code).toBe(LOKAL_CODES.RUECKWIRKUNG);
  });

  it("BE-06 & BE-07: altplanGruppen benennt alle neuen Klärungsgründe und mappingAufloesen erzwingt Neubestätigung nach Legendenänderung", () => {
    const tabelle = [
      ["Personalnummer", "Datum", "Schicht"],
      ["1001", "10.01.2027", "F"],
      ["1001", "11.01.2027", "S"],
    ];
    const antwort = {
      status: "ok",
      herkunft: [{ zeile: 2 }, { zeile: 3 }],
      uebersprungen: [{ zeile: 4, grund: "zeit" }, { zeile: 5, grund: "pause" }],
      vorschau: {
        konflikteStatus: "ok",
        konflikte: [],
        unterschied: { zeilen: [] },
        einstufung: { sicher: [], bittePruefen: [1, 2], nichtErkannt: [] },
        nichtZugeordnet: {
          pausenAbweichung: [1],
          zeilenNurZeitfenster: [1],
          zeilenDoppeltePersonenzeile: [2],
          zeilenHistorisch: [2],
          zeilenEntwurfKonflikt: [2],
          neuBestaetigen: [{ eintragId: "m1", grund: "legende_geaendert", anzahl: 1, zeilen: [1] }],
        },
      },
    };
    const gruppen = altplanGruppen(antwort, tabelle);
    const z1 = gruppen.unklar.find((x) => x.nr === 1).gruende.join(" | ");
    const z2 = gruppen.unklar.find((x) => x.nr === 2).gruende.join(" | ");
    expect(z1).toContain("Pausenangabe");
    expect(z1).toContain("Zeitfenster");
    expect(z1).toContain("erneut bestätigt");
    expect(z2).toContain("mehreren Tabellenzeilen");
    expect(z2).toContain("> 24 Monate");
    expect(z2).toContain("Entwurf");
    expect(gruppen.unklar.some((x) => x.gruende.includes("Uhrzeit nicht lesbar oder widersprüchlich"))).toBe(true);
    expect(gruppen.unklar.some((x) => x.gruende.includes("Pausenangabe nicht lesbar oder widersprüchlich"))).toBe(true);

    const hashAlt = "a".repeat(64);
    const hashNeu = "b".repeat(64);
    const best = mappingBestaetigen(mappingSammlungErstellen(), {
      mandantId: "m1",
      standortId: "s1",
      vorlageId: "v1",
      typ: "kuerzel",
      rohCode: "FD",
      ziel: { rolle: "dienst", dienstId: "dF" },
      legendeHash: hashAlt,
      bestaetigtVon: "leitung-test",
      zeitpunkt: "2027-01-15T10:00:00Z",
    });
    expect(best.ok).toBe(true);
    const sammlung = best.sammlung;
    expect(mappingAufloesen(sammlung, {
      mandantId: "m1",
      standortId: "s1",
      vorlageId: "v1",
      typ: "kuerzel",
      rohCode: "FD",
      aktLegendeHash: hashNeu,
    })).toMatchObject({ status: "neu_bestaetigen", grund: "legende_geaendert" });
  });

  it("BE-10: grenzt historische Pläne (> 24 Monate, schaltjahrsicher) strikt von Ist-Daten ab und verhindert stille Übernahme", async () => {
    expect(grenzDatum24Monate("2027-01-15")).toBe("2025-01-15");
    expect(grenzDatum24Monate("2028-02-29")).toBe("2026-02-28");

    expect(historischeAbgrenzung("2024-12-01", "2024-12-31", HEUTE)).toMatchObject({
      status: "historisch",
      grenzeMonate: 24,
      grenzDatum: "2025-01-15",
      istDatenGetrennt: true,
    });
    expect(historischeAbgrenzung("2025-01-10", "2025-01-20", HEUTE).status).toBe("gemischt");
    expect(historischeAbgrenzung("2027-01-01", "2027-01-15", HEUTE).status).toBe("aktuell");

    const b = musterBetrieb();
    const v = await vorschauAufruf(b, [
      { personalnummer: "1001", datum: "2024-12-10", kuerzel: "F" },
      { personalnummer: "1001", datum: "2025-01-20", kuerzel: "S" },
    ]);
    expect(v.datenabgrenzung).toMatchObject({ status: "gemischt", historischTage: 1, istOderPlanTage: 1, istDatenGetrennt: true });
    expect(v.einstufung.sicher).toEqual([2]);
    expect(v.einstufung.bittePruefen).toEqual([1]);
    expect(v.nichtZugeordnet.zeilenHistorisch).toEqual([1]);
    expect(v.klaerungspflicht.gruende).toContain("historischer_plan_getrennt");

    const altEntwurf = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Personalnummer", "2024-12-10"], zeilen: [["1001", "F"]] },
      b,
      { monat: "2024-12" },
    );
    const blockiert = uebernehmeAltplanVorschau(altEntwurf, b, {
      rolle: "leitung",
      bestaetigt: true,
      vorschauHash: altEntwurf.vorschauHash,
      heute: HEUTE,
    });
    expect(blockiert.ok).toBe(false);
    expect(blockiert.code).toBe(LOKAL_CODES.RUECKWIRKUNG);

    const mitArchiv = uebernehmeAltplanVorschau(altEntwurf, b, {
      rolle: "leitung",
      bestaetigt: true,
      vorschauHash: altEntwurf.vorschauHash,
      heute: HEUTE,
      historischAlsArchivBestaetigt: true,
    });
    expect(mitArchiv.ok).toBe(true);
    expect(mitArchiv.datenabgrenzung.status).toBe("historisch");
  });
});
